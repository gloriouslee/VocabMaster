'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Eye, Award, Pause, Undo2, AlertTriangle, Check, X, HelpCircle } from 'lucide-react';
import { Vocabulary } from '@/types';
import {
  RATING_HELP,
  RATING_HELP_CARDS,
  RATING_HELP_KEY,
  RELEARN_GAP,
  Rating,
  ratingHelpCount as parseRatingHelpCount,
  ratingLabels,
} from '@/lib/spacedRepetition';
import { StudySession } from '@/lib/storage';
import { SETTINGS_UPDATED_EVENT, persistSetting } from '@/lib/settings';
import { ACCENT_KEY, AUTO_SPEAK_KEY, HAN_SCRIPT, SLOW_RATE, SpokenText, autoSpeakEnabled, isRepeatTap, loadVoices, speak } from '@/lib/speech';
import {
  CARD_MODE_DIRECTION,
  CardMode,
  StudyMode,
  TypedOutcome,
  isCorrectAnswer,
  lockedRatings,
  maskExample,
  pickCardMode,
  suggestedRating,
} from '@/lib/cards';
import { ExampleText } from '@/components/common/ExampleText';
import { ChineseWritingPractice } from './ChineseWritingPractice';

type RatingCounts = StudySession['ratingCounts'];
type DeckItem = { vocab: Vocabulary; relearn: boolean };
type Accent = 'en-US' | 'en-GB';
type Snapshot = { items: DeckItem[]; index: number; stats: RatingCounts };
type Pending = { vocabId: string; rating: Rating; snapshot: Snapshot };

interface FlashcardDeckProps {
  vocabularies: Vocabulary[];
  session: StudySession;
  mode: StudyMode;
  lapseCounts: Map<string, number>;
  onRecordRating: (vocabId: string, rating: Rating, expectedIndex: number) => Promise<StudySession>;
  onFinishSession: (destination: 'dashboard' | 'more') => Promise<void>;
  onPauseSession: () => void;
}

const UNDO_WINDOW_MS = 5000;
const LEECH_LAPSES = 3;

const RATING_STYLES: Record<Rating, { label: string; className: string; subClass: string; dotClass: string }> = {
  forgot: { label: 'Forgot', className: 'bg-rose-500 hover:bg-rose-600', subClass: 'text-rose-100', dotClass: 'bg-rose-500' },
  hard: { label: 'Hard', className: 'bg-amber-500 hover:bg-amber-600', subClass: 'text-amber-100', dotClass: 'bg-amber-500' },
  good: { label: 'Good', className: 'bg-blue-600 hover:bg-blue-700', subClass: 'text-blue-100', dotClass: 'bg-blue-600' },
  easy: { label: 'Easy', className: 'bg-emerald-600 hover:bg-emerald-700', subClass: 'text-emerald-100', dotClass: 'bg-emerald-600' },
};
const RATING_KEYS: Rating[] = ['forgot', 'hard', 'good', 'easy'];
/** Icon-only buttons: `tap-target` (globals.css) gives the 44px hit area and removes the 300ms tap delay. */
const ICON_TAP = 'tap-target inline-flex items-center justify-center';

const sumCounts = (counts: RatingCounts) => counts.forgot + counts.hard + counts.good + counts.easy;

const readRatingHelpCount = () => parseRatingHelpCount(window.localStorage.getItem(RATING_HELP_KEY));

export function FlashcardDeck({
  vocabularies,
  session,
  mode,
  lapseCounts,
  onRecordRating,
  onFinishSession,
  onPauseSession,
}: FlashcardDeckProps) {
  const [items, setItems] = useState<DeckItem[]>(() => vocabularies.map((vocab, position) => ({ vocab, relearn: session.relearnFlags[position] || false })));
  const [index, setIndex] = useState(session.currentIndex);
  const [stats, setStats] = useState<RatingCounts>(session.ratingCounts);
  const [showAnswer, setShowAnswer] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedResult, setTypedResult] = useState<TypedOutcome | null>(null);
  const [undoable, setUndoable] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accent, setAccent] = useState<Accent>('en-US');
  const [writingEnabled, setWritingEnabled] = useState<boolean | null>(null);
  const [autoSpeak, setAutoSpeak] = useState<boolean | null>(null);
  const [ratingHelpCount, setRatingHelpCount] = useState<number | null>(null);

  const ratingBarRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<Pending | null>(null);
  const savingRef = useRef<Promise<boolean> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSnapshotRef = useRef<Snapshot | null>(null);
  const lastSpokenRef = useRef<SpokenText | null>(null);
  const startedAtRef = useRef(Date.now());
  const onRecordRef = useRef(onRecordRating);
  onRecordRef.current = onRecordRating;

  const current = items[index];
  const isFinished = index >= items.length;
  const cardMode: CardMode | null = current ? pickCardMode(current.vocab, mode, { relearn: current.relearn }) : null;
  const writingPromptActive = Boolean(writingEnabled && current && HAN_SCRIPT.test(current.vocab.word));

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

  const clearTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  /** Sends the held-back rating to the server. On failure the deck rewinds to that card. */
  const flushPending = useCallback(async (): Promise<boolean> => {
    if (savingRef.current) return savingRef.current;
    clearTimer();
    const pending = pendingRef.current;
    if (!pending) return true;
    pendingRef.current = null;
    const saving = (async () => {
      try {
        await onRecordRef.current(pending.vocabId, pending.rating, pending.snapshot.index);
        setUndoable((value) => (lastSnapshotRef.current === pending.snapshot ? false : value));
        return true;
      } catch (flushError) {
        setItems(pending.snapshot.items);
        setIndex(pending.snapshot.index);
        setStats(pending.snapshot.stats);
        setShowAnswer(false);
        setUndoable(false);
        setError(`${flushError instanceof Error ? flushError.message : 'Unable to save review.'} Your last card was restored — try rating it again.`);
        return false;
      }
    })();
    savingRef.current = saving;
    const result = await saving;
    savingRef.current = null;
    return result;
  }, []);

  useEffect(() => () => {
    // Do not lose a rating that is still inside its undo window when leaving the page.
    if (timerRef.current) clearTimeout(timerRef.current);
    const pending = pendingRef.current;
    if (pending) void onRecordRef.current(pending.vocabId, pending.rating, pending.snapshot.index).catch(() => undefined);
  }, []);

  const resetCardState = () => {
    setShowAnswer(false);
    setTyped('');
    setTypedResult(null);
  };

  const handleRating = async (rating: Rating) => {
    if (!current || isBusy || lockedRatings(typedResult).has(rating)) return;
    setIsBusy(true);
    setError(null);
    if (!(await flushPending())) {
      setIsBusy(false);
      return;
    }

    const snapshot: Snapshot = { items, index, stats };
    const nextItems = [...items];
    const gap = RELEARN_GAP[rating];
    if (gap !== undefined) {
      nextItems.splice(Math.min(nextItems.length, index + 1 + gap), 0, { vocab: current.vocab, relearn: true });
    }

    if (!current.relearn) setStats({ ...stats, [rating]: stats[rating] + 1 });
    pendingRef.current = { vocabId: current.vocab.id, rating, snapshot };
    timerRef.current = setTimeout(() => void flushPending(), UNDO_WINDOW_MS);
    lastSnapshotRef.current = snapshot;
    setUndoable(true);
    setItems(nextItems);
    setIndex(index + 1);
    resetCardState();
    setIsBusy(false);

    if (ratingHelpCount !== null && ratingHelpCount < RATING_HELP_CARDS) {
      const next = ratingHelpCount + 1;
      setRatingHelpCount(next);
      window.localStorage.setItem(RATING_HELP_KEY, String(next));
    }

    if (index + 1 >= nextItems.length && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Loaded only for the one session that ends here, not on every study page visit.
      void import('canvas-confetti').then(({ default: confetti }) => confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } })).catch(() => undefined);
    }
  };

  const handleUndo = () => {
    const snapshot = lastSnapshotRef.current;
    if (!snapshot || !undoable || isBusy || savingRef.current) return;
    // Only possible while the rating is still held back.
    if (!pendingRef.current) return;
    clearTimer();
    pendingRef.current = null;
    lastSnapshotRef.current = null;
    setItems(snapshot.items);
    setIndex(snapshot.index);
    setStats(snapshot.stats);
    setUndoable(false);
    resetCardState();
  };

  const finishWith = async (destination: 'dashboard' | 'more') => {
    setIsFinishing(true);
    setError(null);
    if (!(await flushPending())) {
      setIsFinishing(false);
      return;
    }
    try {
      await onFinishSession(destination);
    } catch (finishError) {
      setError(finishError instanceof Error ? finishError.message : 'Unable to close the saved study session.');
      setIsFinishing(false);
    }
  };

  const handlePause = async () => {
    setIsBusy(true);
    if (await flushPending()) onPauseSession();
    else setIsBusy(false);
  };

  const reveal = () => setShowAnswer(true);

  /**
   * A tap anywhere on the card face flips it on phones. Typing cards keep their own input and
   * "I don't know" button, and controls on the face (pronounce, Show answer) handle their own taps.
   */
  const handleFaceClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (showAnswer || writingPromptActive || cardMode === 'typing') return;
    if ((event.target as HTMLElement).closest('button, input, a, form')) return;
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
        void state.handleRating(RATING_KEYS[Number(event.key) - 1]);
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
  if (writingEnabled === null || autoSpeak === null) return <p role="status" className="text-sm text-slate-500">Loading study preferences…</p>;

  if (isFinished || items.length === 0 || !current || cardMode === null) {
    const total = sumCounts(stats);
    const accuracy = total > 0 ? Math.round(((stats.good + stats.easy) / total) * 100) : 0;
    const minutes = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 60000));
    return (
      <div className="mx-auto max-w-lg space-y-6 rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-600 shadow-inner">
          <Award className="h-8 w-8" />
        </div>
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Study session complete!</h2>
          <p className="mt-1 text-sm text-slate-500">You reviewed {total} {total === 1 ? 'card' : 'cards'} · {accuracy}% recalled · about {minutes} min</p>
        </div>

        <div className="grid grid-cols-4 gap-2 pt-2">
          {RATING_KEYS.map((key) => (
            <div key={key} className={`rounded-2xl border p-3 ${key === 'forgot' ? 'border-rose-100 bg-rose-50' : key === 'hard' ? 'border-amber-100 bg-amber-50' : key === 'good' ? 'border-blue-100 bg-blue-50' : 'border-emerald-100 bg-emerald-50'}`}>
              <span className="block text-[10px] font-bold uppercase text-slate-600">{RATING_STYLES[key].label}</span>
              <span className="text-lg font-extrabold text-slate-900">{stats[key]}</span>
            </div>
          ))}
        </div>

        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {undoable && (
          <button type="button" onClick={handleUndo} className="inline-flex min-h-[44px] items-center gap-1.5 touch-manipulation text-xs font-semibold text-slate-500 hover:text-slate-800">
            <Undo2 className="h-3.5 w-3.5" /> Undo last rating
          </button>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" onClick={() => void finishWith('more')} disabled={isFinishing} className="touch-manipulation rounded-2xl border border-slate-200 py-3.5 text-sm font-bold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60">
            Study more
          </button>
          <button type="button" onClick={() => void finishWith('dashboard')} disabled={isFinishing} className="touch-manipulation rounded-2xl bg-slate-900 py-3.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-slate-800 disabled:opacity-60">
            {isFinishing ? 'Saving…' : 'Return to dashboard'}
          </button>
        </div>
      </div>
    );
  }

  const { vocab, relearn } = current;
  const masked = cardMode === 'cloze' ? maskExample(vocab) : null;
  const lapses = lapseCounts.get(vocab.id) || 0;
  const labels = ratingLabels(vocab, { relearn, practiceOnly: Boolean(session.practiceOnly) });
  const locked = lockedRatings(typedResult);
  const suggested = suggestedRating(typedResult);
  const remaining = items.slice(index);
  const remainingNew = remaining.filter((item) => !item.relearn && item.vocab.status === 'new').length;
  const remainingRelearn = remaining.filter((item) => item.relearn).length;
  const remainingReview = remaining.length - remainingNew - remainingRelearn;
  const progressPercent = Math.round((index / items.length) * 100);
  const showRatingHelp = ratingHelpCount !== null && ratingHelpCount < RATING_HELP_CARDS;
  const direction = writingPromptActive ? 'Recall: meaning → characters' : CARD_MODE_DIRECTION[cardMode];
  const faceTappable = !showAnswer && !writingPromptActive && cardMode !== 'typing';

  const wordBlock = (
    <div className="flex items-center justify-center gap-2">
      <h2 className="text-4xl font-extrabold tracking-tight text-slate-900">{vocab.word}</h2>
      <button type="button" onClick={() => handleSpeak(vocab.word)} className={`${ICON_TAP} rounded-full text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600`} title="Pronounce (P) · tap again or Shift+P for slow" aria-label={`Pronounce ${vocab.word}. Tap again within two seconds to hear it slowly.`}>
        <Volume2 className="h-5 w-5" />
      </button>
    </div>
  );

  return (
    <div className="mx-auto max-w-xl space-y-4">
      {session.practiceOnly && <p className="text-sm text-slate-600">Extra practice · your review schedule will not change.</p>}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Card {index + 1} of {items.length}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleAutoSpeak}
            aria-pressed={autoSpeak}
            className={`inline-flex min-h-[44px] touch-manipulation items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold hover:bg-slate-100 ${autoSpeak ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'}`}
            title={autoSpeak ? 'Words are read aloud automatically. Click to mute.' : 'Words are not read aloud automatically. Click to turn on.'}
          >
            {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />} Auto
          </button>
          <button type="button" onClick={toggleAccent} className="min-h-[44px] touch-manipulation rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800" title="Switch pronunciation accent">
            {accent === 'en-US' ? 'US' : 'UK'}
          </button>
          <button type="button" onClick={() => void handlePause()} disabled={isBusy} className="inline-flex min-h-[44px] touch-manipulation items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50" title="Your progress is saved after every rating">
            <Pause className="h-3.5 w-3.5" /> Pause &amp; exit
          </button>
        </div>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-2 rounded-full bg-blue-600 transition-all duration-300" style={{ width: `${progressPercent}%` }} />
      </div>
      <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-700">New {remainingNew}</span>
        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">Review {remainingReview}</span>
        {remainingRelearn > 0 && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">Relearn {remainingRelearn}</span>}
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="text-rose-500 hover:text-rose-800"><X className="h-4 w-4" /></button>
        </p>
      )}

      {/* Screen readers hear the answer as soon as it is revealed, even though focus moves to the rating bar. */}
      <p aria-live="polite" className="sr-only">
        {showAnswer ? `Answer revealed: ${vocab.word}, ${vocab.meaning}.` : ''}
      </p>

      {/* Shorter on phones so the prompt, the answer and the rating bar fit one screen; the rating bar is fixed there. */}
      <div className="relative flex min-h-[320px] flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-xl sm:min-h-[420px]">
        {/* select-none: a tap on the face must never start a text selection on phones. */}
        <div
          onClick={handleFaceClick}
          className={`flex flex-1 select-none flex-col items-center justify-center space-y-4 p-6 text-center sm:p-8 ${faceTappable ? 'cursor-pointer' : ''}`}
        >
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-600">
              {vocab.wordType}{vocab.level ? ` • ${vocab.level}` : ''}
            </span>
            {relearn && <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">Relearn</span>}
            {lapses >= LEECH_LAPSES && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800" title="You have forgotten this word several times. Try making your own example sentence.">
                <AlertTriangle className="h-3 w-3" /> Tricky word · forgotten {lapses}×
              </span>
            )}
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{direction}</p>

          {/* Prompt side */}
          {writingPromptActive ? (
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Write the Chinese characters for</p>
              <p className="text-2xl font-bold leading-snug text-slate-900">{vocab.meaning}</p>
              {vocab.phonetic && <p className="font-mono text-sm text-slate-600">Pinyin: {vocab.phonetic}</p>}
            </div>
          ) : cardMode === 'classic' && (
            <div className="space-y-2">
              {wordBlock}
              {vocab.phonetic && <p className="font-mono text-base text-slate-600">{vocab.phonetic}</p>}
            </div>
          )}
          {!writingPromptActive && (cardMode === 'reverse' || cardMode === 'typing') && (
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{cardMode === 'typing' ? 'Type the English word for' : 'What is the English word for'}</p>
              <p className="text-2xl font-bold leading-snug text-slate-900">{vocab.meaning}</p>
            </div>
          )}
          {writingPromptActive && !showAnswer && (
            <ChineseWritingPractice key={vocab.id} word={vocab.word} onRevealAnswer={reveal} />
          )}
          {!writingPromptActive && cardMode === 'cloze' && masked && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Fill in the blank</p>
              {/* After the reveal the blank is filled in and the word is highlighted. */}
              <p className="text-lg italic leading-relaxed text-slate-900">“{showAnswer ? <ExampleText vocab={vocab} /> : masked}”</p>
              <p className="text-sm text-slate-600">Hint: {vocab.meaning}</p>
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
                aria-label="Type the English word"
                placeholder="Type your answer…"
                className="min-h-[44px] min-w-0 flex-1 select-text rounded-xl border border-slate-300 px-3 py-2.5 text-center text-base outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50"
              />
              <button type="submit" disabled={!typed.trim()} className="min-h-[44px] touch-manipulation rounded-xl bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">Check</button>
            </form>
          )}

          {!showAnswer && !writingPromptActive ? (
            <button type="button" onClick={cardMode === 'typing' ? giveUpTyping : reveal} className="inline-flex min-h-[44px] touch-manipulation items-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-sm font-bold text-white shadow-md shadow-blue-500/20 transition-all hover:-translate-y-0.5 hover:bg-blue-700">
              <Eye className="h-4 w-4" /> {cardMode === 'typing' ? 'I don’t know' : 'Show answer'} <kbd className="hide-on-touch ml-1 rounded bg-white/20 px-1.5 text-[10px]">Space</kbd>
            </button>
          ) : showAnswer ? (
            <div className="animate-fade-in w-full space-y-3 border-t border-slate-100 pt-5">
              {typedResult && (
                <p className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold ${typedResult === 'correct' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                  {typedResult === 'correct' ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                  {typedResult === 'correct' ? 'Correct!' : typedResult === 'wrong' ? `You typed “${typed}”` : 'Marked as forgotten'}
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
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">Vietnamese meaning</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{vocab.meaning}</p>
                </div>
              )}
              {vocab.example && cardMode !== 'cloze' && (
                <div className="rounded-2xl border border-slate-200/60 bg-slate-50 p-4 text-left">
                  <p className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Example sentence
                    <button type="button" onClick={() => handleSpeak(vocab.example || '')} aria-label="Read the example sentence aloud" className={`${ICON_TAP} rounded-full normal-case text-slate-500 hover:bg-slate-200 hover:text-blue-600`}>
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </p>
                  <p className="mt-1 text-base italic leading-relaxed text-slate-800">“<ExampleText vocab={vocab} />”</p>
                </div>
              )}
              {cardMode === 'cloze' && vocab.example && (
                <button type="button" onClick={() => handleSpeak(vocab.example || '')} className="inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-blue-600">
                  <Volume2 className="h-4 w-4" /> Read the sentence aloud
                </button>
              )}
              {typedResult === 'wrong' && <p className="text-xs text-slate-500">You typed it wrong, so Good and Easy are locked for this card.</p>}
              {typedResult === 'skipped' && <p className="text-xs text-slate-500">“I don’t know” counts as Forgot: the word comes back in {RELEARN_GAP.forgot} cards.</p>}
            </div>
          ) : null}
        </div>

        {/* Below md the bar is pinned to the bottom of the screen (MobileNav is hidden during a session, and <main> keeps pb-24 for it). */}
        <div
          ref={ratingBarRef}
          tabIndex={-1}
          role="group"
          aria-label="Rate this card"
          className={`fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 gap-2 border-t border-slate-200 bg-slate-50 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] outline-none transition-opacity md:static md:inset-auto md:z-auto md:border-slate-100 md:pb-3 ${showAnswer ? 'opacity-100' : 'pointer-events-none opacity-40'}`}
        >
          {RATING_KEYS.map((rating, position) => (
            <button
              key={rating}
              type="button"
              onClick={() => void handleRating(rating)}
              disabled={!showAnswer || isBusy || locked.has(rating)}
              aria-disabled={locked.has(rating) || undefined}
              title={locked.has(rating) ? 'Locked by your typed answer' : undefined}
              className={`flex min-h-[56px] touch-manipulation flex-col items-center justify-center rounded-2xl p-2 text-xs font-bold text-white shadow-sm transition-all active:scale-95 disabled:cursor-not-allowed ${RATING_STYLES[rating].className} ${suggested === rating ? 'ring-4 ring-offset-2 ring-blue-300' : ''} ${showAnswer && locked.has(rating) ? 'opacity-35 saturate-50' : ''}`}
            >
              <span>{RATING_STYLES[rating].label} <kbd className="hide-on-touch ml-0.5 rounded bg-black/15 px-1 text-[10px] font-normal">{position + 1}</kbd></span>
              <span className={`mt-0.5 text-[10px] font-normal leading-tight ${RATING_STYLES[rating].subClass}`}>{labels[rating]}</span>
            </button>
          ))}
        </div>
      </div>

      {showRatingHelp && (
        <section aria-labelledby="rating-help-title" className="space-y-2 rounded-2xl border border-blue-100 bg-blue-50/60 p-4 text-sm text-slate-700">
          <div className="flex items-start justify-between gap-2">
            <h3 id="rating-help-title" className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-800">
              <HelpCircle className="h-4 w-4" /> How to rate a card
            </h3>
            <button type="button" onClick={dismissRatingHelp} className="min-h-[44px] touch-manipulation rounded-lg px-2 text-xs font-semibold text-blue-700 hover:bg-blue-100">Got it</button>
          </div>
          <ul className="space-y-1.5">
            {RATING_HELP.map((entry) => (
              <li key={entry.rating} className="flex items-start gap-2">
                <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${RATING_STYLES[entry.rating].dotClass}`} aria-hidden="true" />
                <span><strong className="font-semibold text-slate-900">{entry.title}</strong> — {entry.text}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">The text under each button says exactly when the card comes back. This guide hides after {RATING_HELP_CARDS} cards.</p>
        </section>
      )}

      <div className="flex min-h-[28px] items-center justify-between text-xs text-slate-500">
        <span className="hide-on-touch">Shortcuts: <kbd className="rounded bg-slate-100 px-1">Space</kbd> reveal · <kbd className="rounded bg-slate-100 px-1">1–4</kbd> rate · <kbd className="rounded bg-slate-100 px-1">P</kbd> pronounce · <kbd className="rounded bg-slate-100 px-1">Shift+P</kbd> slow</span>
        {undoable && (
          <button type="button" onClick={handleUndo} className="inline-flex min-h-[44px] touch-manipulation items-center gap-1 rounded-lg px-2 py-1 font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900" title="Undo last rating (U)">
            <Undo2 className="h-3.5 w-3.5" /> Undo
          </button>
        )}
      </div>
    </div>
  );
}
