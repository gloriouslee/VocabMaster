'use client';

import { useMessage } from '@/components/Appearance';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Volume2, VolumeX, Eye, Award, Pause, Undo2, AlertTriangle, Check, X, HelpCircle, MoreVertical, Flag, Flame, CalendarClock, Target, ArrowRight, PencilLine, PauseCircle } from 'lucide-react';
import { Vocabulary } from '@/types';
import {
  RATING_HELP,
  RATING_HELP_CARDS,
  RATING_HELP_KEY,
  RELEARN_GAP,
  Rating,
  ratingHelpCount as parseRatingHelpCount,
  ratingLabels,
  sessionRequeueGap,
} from '@/lib/spacedRepetition';
import { StudySession } from '@/lib/storage';
import { stageReview, removeReview, waitForConnection } from '@/lib/pendingReviews';
import { SETTINGS_UPDATED_EVENT, persistSetting } from '@/lib/settings';
import { ACCENT_KEY, AUTO_SPEAK_KEY, HAN_SCRIPT, SLOW_RATE, SpokenText, autoSpeakEnabled, isRepeatTap, loadVoices, speak } from '@/lib/speech';
import {
  ActiveClock,
  CARD_MODE_DIRECTION,
  CardMode,
  QueuedCard,
  SendQueue,
  StudyMode,
  TypedOutcome,
  activeMs,
  applyRatingLocally,
  collocationCues,
  createSendQueue,
  isCorrectAnswer,
  lockedRatings,
  maskExample,
  pauseClock,
  pickCardMode,
  quizLink,
  reachesLeechThreshold,
  resumeClock,
  splitByWord,
  startClock,
  suggestedRating,
  wordsToRevisit,
} from '@/lib/cards';
import { ExampleText } from '@/components/common/ExampleText';
import { ChineseWritingPractice } from './ChineseWritingPractice';
import { LearningRewards } from '@/components/common/LearningRewards';

type RatingCounts = StudySession['ratingCounts'];
type DeckItem = QueuedCard;
type Accent = 'en-US' | 'en-GB';
type Snapshot = { items: DeckItem[]; index: number; stats: RatingCounts };
type Pending = {
  vocabId: string;
  rating: Rating;
  cardMode: CardMode;
  snapshot: Snapshot;
  /** The Forgot pushed the card to the leech threshold: pause it once the rating is saved. */
  pauseAs: { word: string; lapses: number } | null;
};
type LeechNotice = { vocabId: string; word: string; lapses: number; busy: boolean };

/** Figures the summary can only show once every rating of the session has reached the server. */
export interface StudySummaryStats {
  currentStreak: number;
  reviewsToday: number;
  /** Cards that will be due by the end of tomorrow, including anything still overdue. */
  dueTomorrow: number;
}

interface FlashcardDeckProps {
  vocabularies: Vocabulary[];
  session: StudySession;
  mode: StudyMode;
  /** Cards reviewed today before this deck mounted (a resumed session's earlier ratings included). */
  reviewsToday: number;
  dailyGoal: number;
  /** Lapses after which a Forgot pauses the card, or null when pausing is off. */
  leechThreshold: number | null;
  onRecordRating: (vocabId: string, rating: Rating, expectedIndex: number, cardMode: CardMode) => Promise<StudySession>;
  onFinishSession: (destination: 'dashboard' | 'more') => Promise<void>;
  onPauseSession: () => void;
  /** Called after the last rating is saved; the result fills in the streak and tomorrow's pile. */
  onLoadSummary: () => Promise<StudySummaryStats>;
  /** Saves the learner's note or own sentence for a word. */
  onSaveNote: (vocabId: string, notes: string) => Promise<void>;
  /** Pauses (or resumes) a leech so it leaves (or re-enters) every queue. */
  onSuspendWord: (vocabId: string, suspended: boolean) => Promise<void>;
}

const UNDO_WINDOW_MS = 5000;
/** Lapses from which a card is called tricky and gets the note prompt, even when pausing is off. */
const LEECH_LAPSES = 3;
/** Words shown by name in the summary's revisit list; the quiz link always carries all of them. */
const REVISIT_PREVIEW = 8;

const RATING_STYLES: Record<Rating, { label: string; className: string; subClass: string; dotClass: string }> = {
  forgot: { label: 'Forgot', className: 'bg-rose-700 hover:bg-rose-800', subClass: 'text-rose-100', dotClass: 'bg-rose-500' },
  hard: { label: 'Hard', className: 'bg-amber-700 hover:bg-amber-800', subClass: 'text-amber-100', dotClass: 'bg-amber-500' },
  good: { label: 'Good', className: 'bg-blue-600 hover:bg-blue-700', subClass: 'text-blue-100', dotClass: 'bg-blue-600' },
  easy: { label: 'Easy', className: 'bg-emerald-700 hover:bg-emerald-800', subClass: 'text-emerald-100', dotClass: 'bg-emerald-600' },
};
const RATING_KEYS: Rating[] = ['forgot', 'hard', 'good', 'easy'];
/** Icon-only buttons: `tap-target` (globals.css) gives the 44px hit area and removes the 300ms tap delay. */
const ICON_TAP = 'tap-target inline-flex items-center justify-center';
const MENU_ITEM = 'flex w-full min-h-[44px] touch-manipulation items-center gap-2 px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50';
const CHIP = 'inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700';

const sumCounts = (counts: RatingCounts) => counts.forgot + counts.hard + counts.good + counts.easy;

const readRatingHelpCount = () => parseRatingHelpCount(window.localStorage.getItem(RATING_HELP_KEY));

/** A short text (collocation) with the target word highlighted in place. */
function HighlightedText({ text, word }: { text: string; word: string }) {
  return (
    <>
      {splitByWord(text, word).map((part, position) =>
        part.isWord
          ? <mark key={position} className="rounded bg-amber-100 px-0.5 font-semibold not-italic text-slate-900">{part.text}</mark>
          : <React.Fragment key={position}>{part.text}</React.Fragment>,
      )}
    </>
  );
}

export function FlashcardDeck({
  vocabularies,
  session,
  mode,
  reviewsToday,
  dailyGoal,
  leechThreshold,
  onRecordRating,
  onFinishSession,
  onPauseSession,
  onLoadSummary,
  onSaveNote,
  onSuspendWord,
}: FlashcardDeckProps) {
  const ui = useMessage();
  const [items, setItems] = useState<DeckItem[]>(() => vocabularies.map((vocab, position) => ({
    vocab,
    relearn: session.relearnFlags[position] || false,
    learningStep: session.learningFlags?.[position] ?? false,
  })));
  const [index, setIndex] = useState(session.currentIndex);
  const [stats, setStats] = useState<RatingCounts>(session.ratingCounts);
  const [showAnswer, setShowAnswer] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedResult, setTypedResult] = useState<TypedOutcome | null>(null);
  const [offline, setOffline] = useState(false);
  const [savingCount, setSavingCount] = useState(0);
  const [localUnavailable, setLocalUnavailable] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const [undoable, setUndoable] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [endedEarly, setEndedEarly] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [summary, setSummary] = useState<StudySummaryStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accent, setAccent] = useState<Accent>('en-US');
  const [writingEnabled, setWritingEnabled] = useState<boolean | null>(null);
  const [autoSpeak, setAutoSpeak] = useState<boolean | null>(null);
  const [ratingHelpCount, setRatingHelpCount] = useState<number | null>(null);
  // The note row on the answer side; the draft is saved when the box loses focus.
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteStatus, setNoteStatus] = useState<'saving' | 'saved' | 'error' | null>(null);
  // Notes saved during this session, kept apart from the queue so an undo never reverts them.
  const [savedNotes, setSavedNotes] = useState<Map<string, string>>(new Map());
  const [tackled, setTackled] = useState<Set<string>>(new Set());
  const [leechNotice, setLeechNotice] = useState<LeechNotice | null>(null);

  const ratingBarRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const pendingRef = useRef<Pending | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSnapshotRef = useRef<Snapshot | null>(null);
  const lastSpokenRef = useRef<SpokenText | null>(null);
  const clockRef = useRef<ActiveClock>(startClock(Date.now()));
  const onRecordRef = useRef(onRecordRating);
  onRecordRef.current = onRecordRating;
  const onSuspendRef = useRef(onSuspendWord);
  onSuspendRef.current = onSuspendWord;
  const onLoadSummaryRef = useRef(onLoadSummary);
  onLoadSummaryRef.current = onLoadSummary;
  const queueRef = useRef<SendQueue<Pending> | null>(null);
  // Ratings that carry the same card count at mount were made before this deck appeared.
  const ratedBeforeMount = useRef(sumCounts(session.ratingCounts));

  const current = items[index];
  const isFinished = index >= items.length;
  const cardMode: CardMode | null = current ? pickCardMode(current.vocab, mode, { relearn: current.relearn }) : null;
  const writingPromptActive = Boolean(writingEnabled && current && HAN_SCRIPT.test(current.vocab.word));
  const practiceOnly = Boolean(session.practiceOnly);
  const noteFor = (vocab: Vocabulary) => savedNotes.get(vocab.id) ?? vocab.notes ?? '';
  /** A leech opens the note row by itself: writing a sentence is its way out. */
  const isLeech = (vocab: Vocabulary) => vocab.lapses >= (leechThreshold ?? LEECH_LAPSES);

  useEffect(() => {
    const readPrefs = () => {
      const saved = window.localStorage.getItem(ACCENT_KEY);
      setAccent(saved === 'en-GB' ? 'en-GB' : 'en-US');
      setWritingEnabled(window.localStorage.getItem('vocabmaster.chineseWritingEnabled') === 'true');
      setAutoSpeak(autoSpeakEnabled(window.localStorage.getItem(AUTO_SPEAK_KEY)));
    };
    readPrefs();
    setRatingHelpCount(readRatingHelpCount());
    // Chrome loads voices lazily; warming them here keeps the first pronunciation from being silent.
    void loadVoices();
    // The account sync finishes after the deck mounts and may replace the local copy of these preferences.
    window.addEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
  }, []);

  // Once the answer is on screen the next action is a rating, so keyboard and screen-reader
  // users land on the rating bar instead of wherever the reveal control used to be.
  useEffect(() => {
    if (showAnswer) ratingBarRef.current?.focus();
  }, [showAnswer, index]);

  // A tricky card opens the note row as soon as its answer shows (without stealing focus from the rating bar).
  const currentId = current?.vocab.id ?? null;
  const currentIsLeech = current ? isLeech(current.vocab) : false;
  useEffect(() => {
    if (!showAnswer || currentId === null || !currentIsLeech) return;
    setNoteOpen(true);
    // `index` is listed so the same word reopens it when it comes back later in the session.
  }, [showAnswer, currentId, index, currentIsLeech]);
  useEffect(() => {
    if (noteOpen && current) setNoteDraft(noteFor(current.vocab));
    // Seed the draft only when the row opens, not while the learner types.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteOpen, currentId, index]);

  /** A second tap on the same word within two seconds (or Shift+P) reads it slowly. */
  const handleSpeak = useCallback((text: string, slow = false) => {
    const now = Date.now();
    const repeat = slow || isRepeatTap(lastSpokenRef.current, text, now);
    lastSpokenRef.current = { text, at: now };
    void speak(text, { rate: repeat ? SLOW_RATE : undefined });
  }, []);

  // Auto-pronounce: when a classic card appears, or when a production card is revealed.
  // `index` is a dependency so a relearn of the same word is read again.
  const currentWord = current?.vocab.word ?? null;
  useEffect(() => {
    if (!autoSpeak || currentWord === null || cardMode === null || writingEnabled === null || writingPromptActive) return;
    const shouldSpeak = cardMode === 'classic' ? !showAnswer : showAnswer;
    if (!shouldSpeak) return;
    lastSpokenRef.current = { text: currentWord, at: Date.now() };
    void speak(currentWord);
  }, [autoSpeak, currentWord, index, cardMode, showAnswer, writingEnabled, writingPromptActive]);

  const toggleAccent = () => {
    const next: Accent = accent === 'en-US' ? 'en-GB' : 'en-US';
    setAccent(next);
    persistSetting(ACCENT_KEY, next);
  };

  const toggleAutoSpeak = () => {
    const next = !autoSpeak;
    setAutoSpeak(next);
    persistSetting(AUTO_SPEAK_KEY, String(next));
  };

  const dismissRatingHelp = () => {
    setRatingHelpCount(RATING_HELP_CARDS);
    window.localStorage.setItem(RATING_HELP_KEY, String(RATING_HELP_CARDS));
  };

  const resetCardState = () => {
    setShowAnswer(false);
    setTyped('');
    setTypedResult(null);
    setNoteOpen(false);
    setNoteStatus(null);
  };

  const clearUndoTimer = () => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = null;
  };

  /**
   * The server refused a rating (usually "out of date": another tab moved the session on).
   * Everything rated after it was built on that card, so the deck rewinds to the card itself.
   */
  const rewindTo = useCallback((failed: Pending, cause: unknown) => {
    clearUndoTimer();
    pendingRef.current = null;
    lastSnapshotRef.current = null;
    setSavingCount(0);
    setSyncFailed(true);
    setItems(failed.snapshot.items);
    setIndex(failed.snapshot.index);
    setStats(failed.snapshot.stats);
    setShowAnswer(false);
    setTyped('');
    setTypedResult(null);
    setNoteOpen(false);
    setNoteStatus(null);
    setUndoable(false);
    setEndedEarly(false);
    setSummary(null);
    setError((cause instanceof Error ? ui(cause.message) : ui("The session could not sync.")) + " " + ui("Reload to check the saved position before continuing."));
  }, [ui]);

  // One queue for the life of the deck: ratings go out in order while the learner keeps going.
  if (!queueRef.current) {
    queueRef.current = createSendQueue<Pending>(
      async (job) => {
        await waitForConnection();
        const saved = await onRecordRef.current(job.vocabId, job.rating, job.snapshot.index, job.cardMode);
        if (job.pauseAs) {
          // The rating is saved either way; a failed pause can still be done from Weak words.
          try {
            await onSuspendRef.current(job.vocabId, true);
            setLeechNotice({ vocabId: job.vocabId, word: job.pauseAs.word, lapses: job.pauseAs.lapses, busy: false });
          } catch {
            // Nothing to roll back: the server never auto-pauses, so the card simply stays in rotation.
          }
        }
        removeReview(session.id, job.snapshot.index);
        setSavingCount(count => Math.max(0, count - 1));
        return saved;
      },
      (job, cause) => rewindTo(job, cause),
    );
  }
  const queue = queueRef.current;

  /** Closes the undo window: the held-back rating joins the send queue. Safe to call when nothing is held. */
  const commitPending = useCallback(() => {
    clearUndoTimer();
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    setSavingCount(count => count + 1);
    queue.push(pending);
    setUndoable(false);
  }, [queue]);

  /** Everything rated so far is on its way; resolves false if a send failed (the deck has rewound). */
  const settle = useCallback(() => {
    commitPending();
    return queue.settle();
  }, [commitPending, queue]);

  useEffect(() => () => {
    // Do not lose a rating that is still inside its undo window when leaving the page; the queue outlives the deck.
    commitPending();
  }, [commitPending]);

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener('offline', update);
    window.addEventListener('online', update);
    window.addEventListener('pagehide', commitPending);
    return () => {
      window.removeEventListener('offline', update);
      window.removeEventListener('online', update);
      window.removeEventListener('pagehide', commitPending);
    };
  }, [commitPending]);

  // The timer only counts time with the tab in front; a finished summary freezes it.
  useEffect(() => {
    clockRef.current = startClock(Date.now(), !document.hidden);
    const onVisibility = () => {
      const now = Date.now();
      if (document.hidden) clockRef.current = pauseClock(clockRef.current, now);
      else if (!latest.current.isFinished) clockRef.current = resumeClock(clockRef.current, now);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => {
    const now = Date.now();
    if (isFinished) clockRef.current = pauseClock(clockRef.current, now);
    else if (!document.hidden) clockRef.current = resumeClock(clockRef.current, now);
  }, [isFinished]);

  // Streak and tomorrow's pile are read once the undo window has closed and every rating is saved.
  useEffect(() => {
    if (!isFinished || undoable) return;
    let cancelled = false;
    void (async () => {
      if (!(await settle()) || cancelled) return;
      try {
        const stats = await onLoadSummaryRef.current();
        if (!cancelled) setSummary(stats);
      } catch {
        // The summary still shows the local counts; the streak line simply stays hidden.
      }
    })();
    return () => { cancelled = true; };
  }, [isFinished, undoable, settle]);

  // Confetti belongs to the summary only, and only when something was actually studied.
  useEffect(() => {
    if (!isFinished || sumCounts(stats) === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let cancelled = false;
    // Loaded only for the one session that ends here, not on every study page visit.
    void import('canvas-confetti')
      .then(({ default: confetti }) => { if (!cancelled) confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } }); })
      .catch(() => undefined);
    return () => { cancelled = true; };
    // Only arriving at the summary should fire it, not later count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFinished]);

  // The session menu closes on an outside tap or Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (event: MouseEvent | TouchEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleRating = (rating: Rating) => {
    if (!current || isBusy || syncFailed || cardMode === null || lockedRatings(typedResult).has(rating)) return;
    setError(null);
    // The previous card's rating is sent now; this one gets the undo window. Nothing waits for the server.
    commitPending();

    const snapshot: Snapshot = { items, index, stats };
    const { vocab, relearn } = current;
    // Mirror the server: Forgot comes back in 4 cards, a learning step in 10, Hard on a scheduled card never.
    const gap = sessionRequeueGap(vocab, rating, { relearn, practiceOnly });
    const updated = practiceOnly ? vocab : applyRatingLocally(vocab, rating, { relearn, cardMode });
    // Later copies of this word in the queue show the schedule the server now holds (and the new lapse count).
    const nextItems = items.map((item, position) => (position > index && item.vocab.id === vocab.id ? { ...item, vocab: updated } : item));
    if (gap !== undefined) {
      nextItems.splice(Math.min(nextItems.length, index + 1 + gap), 0, { vocab: updated, relearn: true, learningStep: rating !== 'forgot' });
    }
    const pauseAs = rating === 'forgot' && reachesLeechThreshold(vocab, updated, leechThreshold)
      ? { word: vocab.word, lapses: updated.lapses }
      : null;

    if (!relearn) setStats({ ...stats, [rating]: stats[rating] + 1 });
    const stored = stageReview(session.id, { index, vocabId: vocab.id, rating, cardMode, pause: Boolean(pauseAs) });
    setLocalUnavailable(!stored);
    pendingRef.current = { vocabId: vocab.id, rating, cardMode, snapshot, pauseAs };
    undoTimerRef.current = setTimeout(commitPending, UNDO_WINDOW_MS);
    lastSnapshotRef.current = snapshot;
    setUndoable(true);
    setItems(nextItems);
    setIndex(index + 1);
    resetCardState();

    if (ratingHelpCount !== null && ratingHelpCount < RATING_HELP_CARDS) {
      const next = ratingHelpCount + 1;
      setRatingHelpCount(next);
      window.localStorage.setItem(RATING_HELP_KEY, String(next));
    }
  };

  const handleUndo = () => {
    const snapshot = lastSnapshotRef.current;
    // Only possible while the rating is still held back.
    if (!snapshot || !undoable || isBusy || !pendingRef.current) return;
    clearUndoTimer();
    pendingRef.current = null;
    lastSnapshotRef.current = null;
    removeReview(session.id, snapshot.index);
    setItems(snapshot.items);
    setIndex(snapshot.index);
    setStats(snapshot.stats);
    setUndoable(false);
    resetCardState();
  };

  /** Resumes the card the last Forgot paused; it is back in tomorrow's queue as usual. */
  const undoPause = async () => {
    if (!leechNotice || leechNotice.busy) return;
    setLeechNotice({ ...leechNotice, busy: true });
    try {
      await onSuspendRef.current(leechNotice.vocabId, false);
      setLeechNotice(null);
    } catch (cause) {
      setLeechNotice({ ...leechNotice, busy: false });
      setError(cause instanceof Error ? ui(cause.message) : ui("Unable to resume the word."));
    }
  };

  const finishWith = async (destination: 'dashboard' | 'more') => {
    setIsFinishing(true);
    setError(null);
    if (!(await settle())) {
      setIsFinishing(false);
      return;
    }
    try {
      await onFinishSession(destination);
    } catch (finishError) {
      setError(finishError instanceof Error ? ui(finishError.message) : ui("Unable to close the saved study session."));
      setIsFinishing(false);
    }
  };

  const handlePause = async () => {
    setMenuOpen(false);
    setIsBusy(true);
    if (syncFailed || await settle()) onPauseSession();
    else setIsBusy(false);
  };

  /** Jumps to the summary; the cards left over simply stay due. The held-back rating is sent, not dropped. */
  const handleEndEarly = () => {
    setMenuOpen(false);
    commitPending();
    setEndedEarly(true);
    setIndex(items.length);
    resetCardState();
  };

  const reveal = () => setShowAnswer(true);

  /**
   * A tap anywhere on the card face flips it on phones. Typing cards keep their own input and
   * "I don't know" button, and controls on the face (pronounce, Show answer) handle their own taps.
   */
  const handleFaceClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (showAnswer || writingPromptActive || cardMode === 'typing') return;
    if ((event.target as HTMLElement).closest('button, input, a, form, textarea, label')) return;
    reveal();
  };

  /** "I don't know" on a typing card is an honest Forgot: reveal, but keep the other ratings locked. */
  const giveUpTyping = () => {
    if (!current || showAnswer) return;
    setTypedResult('skipped');
    reveal();
  };

  const submitTyped = (event: React.FormEvent) => {
    event.preventDefault();
    if (!current || showAnswer) return;
    setTypedResult(isCorrectAnswer(typed, current.vocab) ? 'correct' : 'wrong');
    reveal();
  };

  const openNote = () => {
    setNoteOpen(true);
    // Opened by hand: the learner wants to type, so the box takes focus once it is rendered.
    window.setTimeout(() => noteRef.current?.focus(), 0);
  };

  /** Saves the note when the box loses focus; a tricky word with a fresh note counts as tackled. */
  const saveNote = async () => {
    if (!current) return;
    const { vocab } = current;
    const notes = noteDraft.trim();
    if (notes === noteFor(vocab).trim()) return;
    setNoteStatus('saving');
    // The learner may rate the card while the save is in flight; the status then belongs to a card no longer shown.
    const stillShown = () => latest.current.current === current;
    try {
      await onSaveNote(vocab.id, notes);
      setSavedNotes((saved) => new Map(saved).set(vocab.id, notes));
      if (stillShown()) setNoteStatus('saved');
      if (notes && vocab.lapses >= LEECH_LAPSES) setTackled((set) => new Set(set).add(vocab.id));
    } catch {
      if (stillShown()) setNoteStatus('error');
    }
  };

  const latest = useRef({ handleRating, handleUndo, reveal, giveUpTyping, handleSpeak, showAnswer, current, cardMode, isFinished });
  latest.current = { handleRating, handleUndo, reveal, giveUpTyping, handleSpeak, showAnswer, current, cardMode, isFinished };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const state = latest.current;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        state.handleUndo();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || state.isFinished) return;
      if (event.key === ' ' || event.key === 'Enter') {
        if (!state.showAnswer && target?.tagName !== 'BUTTON') {
          event.preventDefault();
          if (state.cardMode === 'typing') state.giveUpTyping();
          else state.reveal();
        }
      } else if (['1', '2', '3', '4'].includes(event.key) && state.showAnswer) {
        state.handleRating(RATING_KEYS[Number(event.key) - 1]);
      } else if (event.key.toLowerCase() === 'p' && state.current) {
        state.handleSpeak(state.current.vocab.word, event.shiftKey);
      } else if (event.key.toLowerCase() === 'u') {
        state.handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Wait for the saved preferences before showing any word prompt (and before auto-speaking it).
  if (writingEnabled === null || autoSpeak === null) return <p role="status" className="text-sm text-slate-500">{ui("Loading study preferences…")}</p>;

  const leechBanner = leechNotice && (
    <p role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-sm text-amber-900">
      <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="flex-1">
        {ui("Paused")} <strong>{leechNotice.word}</strong> {ui("after")} {leechNotice.lapses} {ui("lapses. It leaves your queue until you resume it from Weak words.")}
      </span>
      <button type="button" onClick={() => void undoPause()} disabled={leechNotice.busy} className="min-h-[44px] touch-manipulation rounded-lg px-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-60">
        {leechNotice.busy ? ui("Resuming…") : ui("Undo")}
      </button>
    </p>
  );

  const syncStatus = (
    <p role="status" className={`text-xs font-medium ${offline || localUnavailable || syncFailed ? 'text-amber-800' : 'text-slate-600'}`}>
      {syncFailed ? ui("Sync interrupted") : localUnavailable ? ui("Local backup unavailable. Keep this tab open until saved.")
        : offline ? ui("Offline · keep studying here. Ratings sync when you reconnect.")
        : savingCount > 0 || undoable ? ui("Saving your ratings…") : ui("Progress saved")}
    </p>
  );

  if (isFinished || items.length === 0 || !current || cardMode === null) {
    const total = sumCounts(stats);
    const accuracy = total > 0 ? Math.round(((stats.good + stats.easy) / total) * 100) : 0;
    const minutes = Math.max(1, Math.round(activeMs(clockRef.current, Date.now()) / 60000));
    const leftover = Math.max(0, items.length - index);
    // Practice sessions write no review log, so they do not move the daily goal.
    const addedToday = practiceOnly ? 0 : Math.max(0, total - ratedBeforeMount.current);
    const goalAfter = summary?.reviewsToday ?? reviewsToday + addedToday;
    const goalPercent = Math.min(100, Math.round((goalAfter / Math.max(1, dailyGoal)) * 100));
    const goalMet = goalAfter >= dailyGoal;
    const revisit = wordsToRevisit(items);
    const saving = undoable || queue.size() > 0;
    return (
      <div className="mx-auto max-w-lg space-y-6 rounded-2xl border border-blue-100 bg-white p-5 text-center shadow-sm sm:p-8">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-600 shadow-inner">
          <Award className="h-8 w-8" />
        </div>
        <div>
          {syncStatus}
          <h2 className="text-2xl font-extrabold text-slate-900">{endedEarly ? ui("Session ended") : ui("Study session complete!")}</h2>
          <p className="mt-1 text-sm text-slate-500">{ui("You reviewed")} {total} {total === 1 ? ui("card") : ui("cards")} · {accuracy}{ui("% recalled · about")} {minutes} {ui("min")}</p>
          {endedEarly && leftover > 0 && (
            <p className="mt-1 text-xs text-slate-500">{leftover} {leftover === 1 ? ui("card") : ui("cards")} {ui("you did not reach stay due for your next session.")}</p>
          )}
        </div>

        {/* Today's goal, before and after this session. */}
        <section aria-label={ui("Today's goal")} className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-800"><Target className="h-4 w-4 text-blue-600" /> {ui("Today’s goal")}</span>
            <span className="font-semibold text-slate-700">
              {addedToday > 0 && <><span className="text-slate-400">{reviewsToday}</span> <ArrowRight className="inline h-3 w-3 text-slate-400" aria-hidden="true" /><span className="sr-only">{ui("to")}</span> </>}
              {goalAfter} / {dailyGoal}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={goalPercent} aria-valuemin={0} aria-valuemax={100}>
            <div className={`h-2 rounded-full transition-all duration-500 ${goalMet ? 'bg-emerald-500' : 'bg-blue-600'}`} style={{ width: `${goalPercent}%` }} />
          </div>
          <p className="text-xs text-slate-500">
            {goalMet ? ui("Daily goal reached.") : ui("{0} more {1} to reach today's goal.", dailyGoal - goalAfter, dailyGoal - goalAfter === 1 ? 'card' : 'cards')}
            {practiceOnly && " " + ui("Extra practice does not change your goal or XP.")}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs font-semibold text-slate-600" aria-live="polite">
            {summary ? (
              <>
                <span className="inline-flex items-center gap-1"><Flame className="h-3.5 w-3.5 text-orange-500" /> {summary.currentStreak}{ui("-day streak")}</span>
                <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5 text-slate-500" /> {ui("Tomorrow:")} {summary.dueTomorrow} {summary.dueTomorrow === 1 ? ui("card") : ui("cards")} {ui("due")}</span>
              </>
            ) : (
              <span className="text-slate-400">{saving ? ui("Saving your ratings…") : ui("Loading streak…")}</span>
            )}
            {tackled.size > 0 && (
              <span className="inline-flex items-center gap-1"><PencilLine className="h-3.5 w-3.5 text-amber-600" /> {ui("{0} tricky {1} tackled", tackled.size, tackled.size === 1 ? "word" : "words")}</span>
            )}
          </div>
        </section>

        {summary && !practiceOnly && <LearningRewards />}
        <div className="grid grid-cols-4 gap-2">
          {RATING_KEYS.map((key) => (
            <div key={key} className={`rounded-2xl border p-3 ${key === 'forgot' ? 'border-rose-100 bg-rose-50' : key === 'hard' ? 'border-amber-100 bg-amber-50' : key === 'good' ? 'border-blue-100 bg-blue-50' : 'border-emerald-100 bg-emerald-50'}`}>
              <span className="block text-[10px] font-bold uppercase text-slate-600">{ui(RATING_STYLES[key].label)}</span>
              <span className="text-lg font-extrabold text-slate-900">{stats[key]}</span>
            </div>
          ))}
        </div>

        {leechBanner}

        {revisit.length > 0 && (
          <section aria-labelledby="revisit-title" className="space-y-2 rounded-2xl border border-amber-100 bg-amber-50/60 p-4 text-left">
            <h3 id="revisit-title" className="text-xs font-bold uppercase tracking-wider text-amber-800">{ui("Words to revisit")}</h3>
            <p className="text-sm text-slate-700">
              {revisit.slice(0, REVISIT_PREVIEW).map((word, position) => (
                <React.Fragment key={word.id}>
                  {position > 0 && <span className="text-slate-400"> · </span>}
                  <span className="font-semibold text-slate-900" title={word.meaning}>{word.word}</span>
                </React.Fragment>
              ))}
              {revisit.length > REVISIT_PREVIEW && <span className="text-slate-500"> {ui("and")} {revisit.length - REVISIT_PREVIEW} {ui("more")}</span>}
            </p>
            <Link href={quizLink(revisit.map((word) => word.id))} className="inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 text-sm font-bold text-amber-800 hover:underline">
              {ui("Quiz")} {revisit.length === 1 ? ui("this word") : ui("these {0} words", revisit.length)} <ArrowRight className="h-4 w-4" />
            </Link>
          </section>
        )}

        {error && <p role="alert" className="text-sm text-rose-700">{ui(error)}</p>}
        {undoable && (
          <button type="button" onClick={handleUndo} className="inline-flex min-h-[44px] items-center gap-1.5 touch-manipulation text-xs font-semibold text-slate-500 hover:text-slate-800">
            <Undo2 className="h-3.5 w-3.5" /> {ui("Undo last rating")}
          </button>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" onClick={() => void finishWith('more')} disabled={isFinishing} className="touch-manipulation rounded-2xl border border-slate-200 py-3.5 text-sm font-bold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60">
            {ui("Study more")}
          </button>
          <button type="button" onClick={() => void finishWith('dashboard')} disabled={isFinishing} className="touch-manipulation rounded-2xl bg-slate-900 py-3.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-slate-800 disabled:opacity-60">
            {isFinishing ? ui("Saving…") : ui("Return to dashboard")}
          </button>
        </div>
      </div>
    );
  }

  const { vocab, relearn, learningStep } = current;
  const masked = cardMode === 'cloze' ? maskExample(vocab) : null;
  const cues = cardMode === 'collocationCloze' ? collocationCues(vocab) : [];
  const lapses = vocab.lapses || 0;
  const note = noteFor(vocab);
  const labels = ratingLabels(vocab, { relearn, practiceOnly });
  const locked = lockedRatings(typedResult);
  const suggested = suggestedRating(typedResult);
  const remaining = items.slice(index);
  const remainingNew = remaining.filter((item) => !item.relearn && item.vocab.status === 'new').length;
  const remainingLearning = remaining.filter((item) => item.relearn && item.learningStep).length;
  const remainingRelearn = remaining.filter((item) => item.relearn && !item.learningStep).length;
  const remainingReview = remaining.length - remainingNew - remainingRelearn - remainingLearning;
  const progressPercent = Math.round((index / items.length) * 100);
  const showRatingHelp = ratingHelpCount !== null && ratingHelpCount < RATING_HELP_CARDS;
  const direction = writingPromptActive ? ui("Recall: meaning → characters") : CARD_MODE_DIRECTION[cardMode];
  const faceTappable = !showAnswer && !writingPromptActive && cardMode !== 'typing';
  const collocations = vocab.collocations || [];
  const wordFamily = vocab.wordFamily || [];

  const wordBlock = (
    <div className="flex items-center justify-center gap-2">
      <h2 className="min-w-0 text-3xl font-bold tracking-tight text-slate-900 [overflow-wrap:anywhere] sm:text-4xl">{vocab.word}</h2>
      <button type="button" onClick={() => handleSpeak(vocab.word)} className={`${ICON_TAP} rounded-full text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600`} title={ui("Pronounce (P) · tap again or Shift+P for slow")} aria-label={ui("Pronounce {0}. Tap again within two seconds to hear it slowly.", vocab.word)}>
        <Volume2 className="h-5 w-5" />
      </button>
    </div>
  );

  // Collocations and the word family sit under the meaning; a collocation card has already shown its cues filled in.
  const showCollocations = collocations.length > 0 && cardMode !== 'collocationCloze';
  const contentBlock = (showCollocations || wordFamily.length > 0) && (
    <div className="space-y-1.5 text-left">
      {showCollocations && (
        <p className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{ui("Collocations")}</span>
          {collocations.map((entry) => <span key={entry} className={CHIP}><HighlightedText text={entry} word={vocab.word} /></span>)}
        </p>
      )}
      {wordFamily.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{ui("Word family")}</span>
          {wordFamily.map((entry) => <span key={entry} className={CHIP}>{entry}</span>)}
        </p>
      )}
    </div>
  );

  return (
    <div className={`mx-auto max-w-2xl space-y-3 [overflow-wrap:anywhere] md:space-y-4 md:pb-0 ${showAnswer ? 'pb-[calc(8rem+env(safe-area-inset-bottom))]' : 'pb-10'}`}>
      {syncStatus}
      {practiceOnly && <p className="text-sm text-slate-600">{ui("Extra practice · your review schedule will not change.")}</p>}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{ui("Card {0} of {1}", index + 1, items.length)}</span>
        <div className="flex items-center gap-1">
          {undoable && (
            <button type="button" onClick={handleUndo} aria-label={ui("Undo last rating")} title={ui("Undo last rating (U)")} className="tap-target inline-flex items-center justify-center gap-1 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50">
              <Undo2 className="h-4 w-4" /><span className="hidden sm:inline">{ui("Undo")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleAutoSpeak}
            aria-pressed={autoSpeak}
            className={`inline-flex min-h-[44px] touch-manipulation items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold hover:bg-slate-100 ${autoSpeak ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'}`}
            title={autoSpeak ? ui("Words are read aloud automatically. Click to mute.") : ui("Words are not read aloud automatically. Click to turn on.")}
          >
            {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />} {ui("Auto")}
          </button>
          <button type="button" onClick={toggleAccent} className="min-h-[44px] touch-manipulation rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800" title={ui("Switch pronunciation accent")}>
            {accent === 'en-US' ? ui("US") : ui("UK")}
          </button>
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              disabled={isBusy}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={ui("Session options")}
              className={`${ICON_TAP} rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50`}
              title={ui("Pause or end the session. Your progress is saved after every rating.")}
            >
              <MoreVertical className="h-4 w-4" />
            </button>
            {menuOpen && (
              <div role="menu" aria-label={ui("Session options")} className="absolute right-0 z-40 mt-1 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                <button type="button" role="menuitem" onClick={() => void handlePause()} className={MENU_ITEM}>
                  <Pause className="h-4 w-4 text-slate-500" /> {ui("Pause & exit")}
                </button>
                <button type="button" role="menuitem" onClick={handleEndEarly} className={MENU_ITEM}>
                  <Flag className="h-4 w-4 text-slate-500" /> {ui("End session now")}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80" role="progressbar" aria-label={ui("Study progress")} aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-2 rounded-full bg-blue-600 transition-all duration-300" style={{ width: `${progressPercent}%` }} />
      </div>
      <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-700">{ui("New")} {remainingNew}</span>
        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">{ui("Review")} {remainingReview}</span>
        {remainingLearning > 0 && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700" title={ui("New cards coming back once more to earn their first day")}>{ui("Learning")} {remainingLearning}</span>}
        {remainingRelearn > 0 && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">{ui("Relearn")} {remainingRelearn}</span>}
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span className="flex-1">{ui(error)}</span>
          {syncFailed ? <button type="button" className="min-h-11 font-bold underline" onClick={() => window.location.reload()}>{ui("Reload")}</button> :
          <button type="button" onClick={() => setError(null)} aria-label={ui("Dismiss")} className="text-rose-500 hover:text-rose-800"><X className="h-4 w-4" /></button>}
        </p>
      )}
      {leechBanner}

      {/* Screen readers hear the answer as soon as it is revealed, even though focus moves to the rating bar. */}
      <p aria-live="polite" className="sr-only">
        {showAnswer ? ui("Answer revealed: {0}, {1}.", vocab.word, vocab.meaning) : ''}
      </p>

      {/* Shorter on phones so the prompt, the answer and the rating bar fit one screen; the rating bar is fixed there. */}
      <div className="relative flex min-h-[275px] flex-col overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm sm:min-h-[380px]">
        {/* select-none: a tap on the face must never start a text selection on phones. */}
        <div
          onClick={handleFaceClick}
          className={`flex flex-1 select-none flex-col items-center justify-center space-y-3 p-4 text-center sm:space-y-4 sm:p-8 ${faceTappable ? 'cursor-pointer' : ''}`}
        >
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-600">
              {ui(vocab.wordType)}{vocab.level ? ` • ${vocab.level}` : ''}
            </span>
            {relearn && (learningStep
              ? <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700" title={ui("Recall it once more and it earns its first day")}>{ui("Learning")}</span>
              : <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">{ui("Relearn")}</span>)}
            {lapses >= LEECH_LAPSES && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800" title={ui("You have forgotten this word several times. Try making your own example sentence.")}>
                <AlertTriangle className="h-3 w-3" /> {ui("Tricky word · forgotten")} {lapses}×
              </span>
            )}
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{ui(direction)}</p>

          {/* Prompt side */}
          {writingPromptActive ? (
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{ui("Write the Chinese characters for")}</p>
              <p className="text-2xl font-bold leading-snug text-slate-900">{vocab.meaning}</p>
              {vocab.phonetic && <p className="font-mono text-sm text-slate-600">{ui("Pinyin:")} {vocab.phonetic}</p>}
            </div>
          ) : cardMode === 'classic' && (
            <div className="space-y-2">
              {wordBlock}
              {vocab.phonetic && <p className="font-mono text-base text-slate-600">{vocab.phonetic}</p>}
            </div>
          )}
          {!writingPromptActive && (cardMode === 'reverse' || cardMode === 'typing') && (
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{cardMode === 'typing' ? ui("Type the English word for") : ui("What is the English word for")}</p>
              <p className="text-2xl font-bold leading-snug text-slate-900">{vocab.meaning}</p>
            </div>
          )}
          {writingPromptActive && !showAnswer && (
            <ChineseWritingPractice key={vocab.id} word={vocab.word} onRevealAnswer={reveal} />
          )}
          {!writingPromptActive && cardMode === 'cloze' && masked && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{ui("Fill in the blank")}</p>
              {/* After the reveal the blank is filled in and the word is highlighted. */}
              <p className="text-lg italic leading-relaxed text-slate-900">“{showAnswer ? <ExampleText vocab={vocab} /> : masked}”</p>
              <p className="text-sm text-slate-600">{ui("Hint:")} {vocab.meaning}</p>
            </div>
          )}
          {!writingPromptActive && cardMode === 'collocationCloze' && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{ui("Complete the")} {cues.length === 1 ? ui("collocation") : ui("collocations")}</p>
              <ul className="space-y-1 text-lg italic leading-relaxed text-slate-900">
                {/* The blanks are filled in after the reveal, with the word highlighted. */}
                {cues.map((cue) => (
                  <li key={cue.full}>{showAnswer ? <HighlightedText text={cue.full} word={vocab.word} /> : cue.masked}</li>
                ))}
              </ul>
              <p className="text-sm text-slate-600">{ui("Hint:")} {vocab.meaning}</p>
            </div>
          )}

          {cardMode === 'typing' && !writingPromptActive && !showAnswer && (
            <form onSubmit={submitTyped} className="flex w-full max-w-sm gap-2">
              <input
                type="text"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                autoFocus
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-label={ui("Type the English word")}
                placeholder={ui("Type your answer…")}
                className="min-h-[44px] min-w-0 flex-1 select-text rounded-xl border border-slate-300 px-3 py-2.5 text-center text-base outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50"
              />
              <button type="submit" disabled={!typed.trim()} className="min-h-[44px] touch-manipulation rounded-xl bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">{ui("Check")}</button>
            </form>
          )}

          {!showAnswer && !writingPromptActive ? (
            <button type="button" onClick={cardMode === 'typing' ? giveUpTyping : reveal} className="inline-flex min-h-[44px] touch-manipulation items-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-sm font-bold text-white shadow-md shadow-blue-500/20 transition-all hover:-translate-y-0.5 hover:bg-blue-700">
              <Eye className="h-4 w-4" /> {cardMode === 'typing' ? ui("I don’t know") : ui("Show answer")} <kbd className="hide-on-touch ml-1 rounded bg-white/20 px-1.5 text-[10px]">{ui("Space")}</kbd>
            </button>
          ) : showAnswer ? (
            <div className="animate-fade-in w-full space-y-3 border-t border-slate-100 pt-5">
              {typedResult && (
                <p className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold ${typedResult === 'correct' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                  {typedResult === 'correct' ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                  {typedResult === 'correct' ? ui("Correct!") : typedResult === 'wrong' ? ui("You typed “{0}”", typed) : ui("Marked as forgotten")}
                </p>
              )}
              {(cardMode !== 'classic' || writingPromptActive) && (
                <div className="space-y-1">
                  {wordBlock}
                  {vocab.phonetic && <p className="font-mono text-base text-slate-600">{vocab.phonetic}</p>}
                </div>
              )}
              {cardMode === 'classic' && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">{ui("Vietnamese meaning")}</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{vocab.meaning}</p>
                </div>
              )}
              {contentBlock}
              {vocab.example && cardMode !== 'cloze' && (
                <div className="rounded-2xl border border-slate-200/60 bg-slate-50 p-4 text-left">
                  <p className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {ui("Example sentence")}
                    <button type="button" onClick={() => handleSpeak(vocab.example || '')} aria-label={ui("Read the example sentence aloud")} className={`${ICON_TAP} rounded-full normal-case text-slate-500 hover:bg-slate-200 hover:text-blue-600`}>
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </p>
                  <p className="mt-1 text-base italic leading-relaxed text-slate-800">“<ExampleText vocab={vocab} />”</p>
                </div>
              )}
              {cardMode === 'cloze' && vocab.example && (
                <button type="button" onClick={() => handleSpeak(vocab.example || '')} className="inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-blue-600">
                  <Volume2 className="h-4 w-4" /> {ui("Read the sentence aloud")}
                </button>
              )}

              {/* The learner's own note or sentence; a tricky card opens this by itself. */}
              <div className="text-left">
                {noteOpen ? (
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{ui("Your note or sentence")}</span>
                    <textarea
                      ref={noteRef}
                      value={noteDraft}
                      onChange={(event) => setNoteDraft(event.target.value)}
                      onBlur={() => void saveNote()}
                      onKeyDown={(event) => { if (event.key === 'Escape') (event.target as HTMLTextAreaElement).blur(); }}
                      rows={2}
                      maxLength={1000}
                      placeholder={ui("A sentence from your own life, a memory hook, or a note to yourself…")}
                      className="w-full select-text rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50"
                    />
                    <span className="block text-[11px] text-slate-500" aria-live="polite">
                      {noteStatus === 'saving' ? ui("Saving…") : noteStatus === 'saved' ? ui("Saved.") : noteStatus === 'error' ? ui("Could not save the note. Try again.") : ui("Saved when you leave the box.")}
                    </span>
                  </label>
                ) : note ? (
                  <button type="button" onClick={openNote} className="flex w-full items-start gap-2 rounded-xl border border-amber-100 bg-amber-50/60 p-3 text-left text-sm text-slate-800 hover:bg-amber-50" title={ui("Edit your note")}>
                    <PencilLine className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span className="min-w-0 flex-1 whitespace-pre-wrap">{note}</span>
                  </button>
                ) : (
                  <button type="button" onClick={openNote} className="inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-blue-600">
                    <PencilLine className="h-4 w-4" /> {ui("Add a note or your own sentence")}
                  </button>
                )}
              </div>

              {typedResult === 'wrong' && <p className="text-xs text-slate-500">{ui("You typed it wrong, so Good and Easy are locked for this card.")}</p>}
              {typedResult === 'skipped' && <p className="text-xs text-slate-500">{ui("“I don’t know” counts as Forgot: the word comes back in")} {RELEARN_GAP.forgot} {ui("cards.")}</p>}
            </div>
          ) : null}
        </div>

        {/* On phones the rating bar only occupies the screen after reveal. */}
        <div
          ref={ratingBarRef}
          tabIndex={-1}
          role="group"
          aria-label={ui("Rate this card")}
          className={`fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 gap-1.5 border-t border-slate-200 bg-slate-50 p-2 md:gap-2 md:p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] outline-none transition-opacity md:static md:inset-auto md:z-auto md:border-slate-100 md:pb-3 ${showAnswer ? 'opacity-100' : 'invisible pointer-events-none md:visible md:opacity-40'}`}
        >
          {RATING_KEYS.map((rating, position) => (
            <button
              key={rating}
              type="button"
              onClick={() => handleRating(rating)}
              disabled={!showAnswer || isBusy || syncFailed || locked.has(rating)}
              aria-disabled={locked.has(rating) || undefined}
              title={locked.has(rating) ? ui("Locked by your typed answer") : undefined}
              className={`flex min-h-[56px] touch-manipulation flex-col items-center justify-center rounded-xl px-1 py-2 text-xs font-bold text-white shadow-sm transition-all active:scale-95 disabled:cursor-not-allowed ${RATING_STYLES[rating].className} ${suggested === rating ? 'ring-4 ring-offset-2 ring-blue-300' : ''} ${showAnswer && locked.has(rating) ? 'opacity-35 saturate-50' : ''}`}
            >
              <span>{ui(RATING_STYLES[rating].label)} <kbd className="hide-on-touch ml-0.5 rounded bg-black/15 px-1 text-[10px] font-normal">{position + 1}</kbd></span>
              <span className={`mt-0.5 text-[11px] font-medium leading-tight ${RATING_STYLES[rating].subClass}`}>{ui(labels[rating])}</span>
            </button>
          ))}
        </div>
      </div>

      {showRatingHelp && (
        <section aria-labelledby="rating-help-title" className="space-y-2 rounded-2xl border border-blue-100 bg-blue-50/60 p-4 text-sm text-slate-700">
          <div className="flex items-start justify-between gap-2">
            <h3 id="rating-help-title" className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-800">
              <HelpCircle className="h-4 w-4" /> {ui("How to rate a card")}
            </h3>
            <button type="button" onClick={dismissRatingHelp} className="min-h-[44px] touch-manipulation rounded-lg px-2 text-xs font-semibold text-blue-700 hover:bg-blue-100">{ui("Got it")}</button>
          </div>
          <ul className="space-y-1.5">
            {RATING_HELP.map((entry) => (
              <li key={entry.rating} className="flex items-start gap-2">
                <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${RATING_STYLES[entry.rating].dotClass}`} aria-hidden="true" />
                <span><strong className="font-semibold text-slate-900">{ui(entry.title)}</strong> — {ui(entry.text)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">{ui("The text under each button says exactly when the card comes back. This guide hides after")} {RATING_HELP_CARDS} {ui("cards.")}</p>
        </section>
      )}

      <div className="flex min-h-[28px] flex-wrap items-center justify-between text-xs text-slate-500">
        <span className="hide-on-touch">{ui("Shortcuts:")} <kbd className="rounded bg-slate-100 px-1">{ui("Space")}</kbd> {ui("reveal ·")} <kbd className="rounded bg-slate-100 px-1">1–4</kbd> {ui("rate ·")} <kbd className="rounded bg-slate-100 px-1">P</kbd> {ui("pronounce ·")} <kbd className="rounded bg-slate-100 px-1">Shift+P</kbd> {ui("slow")}</span>
      </div>
    </div>
  );
}
