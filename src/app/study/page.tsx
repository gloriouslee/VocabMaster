'use client';
import { useMessage } from '@/components/Appearance';
import { grammarEnabled } from '@/lib/grammar/api';
import { Tabs } from '@/components/grammar/Navigation';

import React, { useState, useEffect, useRef, Suspense, useCallback, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell } from '@/components/layout/Shell';
import { ScopeSelector, StudyOptions } from '@/components/study/ScopeSelector';
import { LearnSession } from '@/components/study/LearnSession';
import { HISTORY_LIMIT, profilesFor } from '@/lib/adaptive';
import { beginLearning, resumeLearning, type LearningSession } from '@/lib/learning';
import { readLearning, writeLearning } from '@/lib/learningDraft';
import { HAN_SCRIPT } from '@/lib/speech';
import { FlashcardDeck, StudySummaryStats } from '@/components/study/FlashcardDeck';
import { StorageService } from '@/lib/storage';
import { useReconnect } from '@/components/common/Connection';
import { recoverReviews } from '@/lib/pendingReviews';
import { Folder, StudyWord, Vocabulary } from '@/types';
import { Rating } from '@/lib/spacedRepetition';
import { buildStudyQueue } from '@/lib/studyQueue';
import { DEFAULT_DAILY_PREFS, DEFAULT_LEECH_THRESHOLD, DailyPrefs, TimeBudget, TodayActivity, ReviewChange, spreadPlan, cardsForMinutes, learningBudget, dueForecast, loadDailyPrefs, loadLeechThreshold, parseTimeBudget, remainingNewToday, saveDailyPrefs } from '@/lib/dailyPlan';
import { CardMode, StudyMode } from '@/lib/cards';
import { ExamGoal, examPhase, finalWeekPriority, finalWeekQueueOptions, loadExamGoal } from '@/lib/examGoal';
import { getFolderScopeIds } from '@/lib/folderScope';
import { SETTINGS_UPDATED_EVENT, persistSetting } from '@/lib/settings';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { STUDY_ACTIVITY_EVENT } from '@/lib/events';

const PREFS_KEY = 'vocabmaster.studyPrefs';
const STUDY_MODES: StudyMode[] = ['mixed', 'classic', 'reverse', 'cloze', 'collocationCloze', 'typing'];

/** Paused (leech) cards stay out of every queue and count until the learner resumes them. */
const isActive = (word: StudyWord) => !word.suspendedAt;

/** What the learner picked last time, so one tap from the dashboard can repeat it. */
interface StudyPrefs {
  mode: StudyMode;
  folderIds: string[];
  minutes: TimeBudget | null;
}

const DEFAULT_STUDY_PREFS: StudyPrefs = { mode: 'mixed', folderIds: [], minutes: null };

function readStudyPrefs(): StudyPrefs {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_STUDY_PREFS;
    return {
      mode: STUDY_MODES.includes(saved.mode) ? saved.mode : DEFAULT_STUDY_PREFS.mode,
      folderIds: Array.isArray(saved.folderIds) ? saved.folderIds.filter((id: unknown): id is string => typeof id === 'string') : [],
      minutes: parseTimeBudget(saved.minutes),
    };
  } catch {
    // Ignore unreadable preferences and keep the defaults.
    return DEFAULT_STUDY_PREFS;
  }
}

/** Reads ?start=1 (the dashboard's one-tap CTA) and ?folder=<id> (the topic links) and reports them to the page. */
function StartParamBridge({ onChange }: { onChange: (params: { start: boolean; folder: string | null }) => void }) {
  const params = useSearchParams();
  const start = params.get('start') === '1';
  const folder = params.get('folder');
  useEffect(() => onChange({ start, folder }), [start, folder, onChange]);
  return null;
}

export default function StudyPage() {
  const ui = useMessage();
  const router = useRouter();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [vocabularies, setVocabularies] = useState<StudyWord[]>([]);
  const [learning, setLearning] = useState<LearningSession | null>(null);
  const [sessionQueue, setSessionQueue] = useState<Vocabulary[] | null>(null);
  const [studySession, setStudySession] = useState<Awaited<ReturnType<typeof StorageService.getActiveStudySession>>>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [reload, setReload] = useState(0);
  useReconnect(() => {
    if (loadError && !isLoading && !learning) {
      setLoadError(null);
      setIsLoading(true);
      setReload(n => n+1);
    }
  });
  const [isStarting, setIsStarting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<StudyPrefs>(DEFAULT_STUDY_PREFS);
  const [dailyPrefs, setDailyPrefs] = useState<DailyPrefs>(DEFAULT_DAILY_PREFS);
  const [leechThreshold, setLeechThreshold] = useState<number | null>(DEFAULT_LEECH_THRESHOLD);
  const [activity, setActivity] = useState<TodayActivity>({ reviewsToday: 0, newToday: 0 });
  const [prefsReady, setPrefsReady] = useState(false);
  const [practiceAhead, setPracticeAhead] = useState(false);
  const [spread, setSpread] = useState<ReturnType<typeof spreadPlan> | null>(null);
  const [undoSpread, setUndoSpread] = useState<ReviewChange[] | null>(null);
  const launch = useRef<{ minutes: TimeBudget | null; ids: Set<string> | null; practice: boolean }>({ minutes: null, ids: null, practice: false });
  const [autoStart, setAutoStart] = useState(false);
  const [paramFolder, setParamFolder] = useState<string | null>(null);
  const [examGoal, setExamGoal] = useState<ExamGoal | null>(null);
  const libraryOwner = useRef<string>();
  const autoStartHandledRef = useRef(false);

  useEffect(() => {
    const readPrefs = () => {
      // Keep the same object when nothing changed so the form does not reset a selection in progress.
      setPrefs((current) => {
        const next = readStudyPrefs();
        return JSON.stringify(next) === JSON.stringify(current) ? current : next;
      });
      setDailyPrefs(loadDailyPrefs());
      setLeechThreshold(loadLeechThreshold());
      setExamGoal(loadExamGoal());
    };
    readPrefs();
    setPrefsReady(true);
    // The account sync finishes after this screen mounts and may replace the local copy.
    window.addEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
  }, []);

  useEffect(() => {
    void Promise.all([
      StorageService.getFolders(),
      StorageService.getStudyWords(),
      StorageService.getActiveStudySession(),
      StorageService.currentUserId(),
      StorageService.getTodayActivity().catch(() => ({ reviewsToday: 0, newToday: 0 })),
    ])
      .then(async ([nextFolders, words, savedSession, owner, todayActivity]) => {
        if (savedSession) {
          const sessionId = savedSession.id;
          const recovered = await recoverReviews(savedSession,
            job => StorageService.recordStudySessionReview(sessionId, job.vocabId, job.rating, job.index, job.cardMode),
            id => StorageService.setVocabularySuspended(id, true));
          if (recovered !== savedSession) {
            savedSession = recovered;
            [words, todayActivity] = await Promise.all([StorageService.getStudyWords(), StorageService.getTodayActivity()]);
          }
        }
        libraryOwner.current = owner;
        setFolders(nextFolders);
        setActivity(todayActivity);
        setVocabularies(words);
        const resumeDraft = () => {
          const draft = readLearning(owner);
          if (!draft) return;
          const activeIds = new Set(words.filter(isActive).map(w => w.id));
          const next = resumeLearning(draft, activeIds);
          setLearning(next === draft ? draft : writeLearning(next, draft));
        };
        if (!savedSession) {
          resumeDraft();
          return;
        }

        const details = await StorageService.getWordDetails(savedSession.vocabularyIds);
        const wordById = new Map(details.filter(isActive).map((word) => [word.id, word]));
        const sessionWords = savedSession.vocabularyIds.map((id) => wordById.get(id));
        const remainingWords = sessionWords
          .slice(savedSession.currentIndex)
          .filter((word): word is Vocabulary => Boolean(word));

        if (remainingWords.length === 0) {
          await StorageService.deleteStudySession(savedSession.id);
          resumeDraft();
          return;
        }

        const hasRemovedWords = sessionWords.some((word) => !word);
        const remainingFlags = (flags: boolean[]) => flags.slice(savedSession.currentIndex)
          .filter((_, index) => Boolean(sessionWords[savedSession.currentIndex + index]));
        const resumedSession = hasRemovedWords
          ? await StorageService.resumeStudySession(savedSession.id, remainingWords.map((word) => word.id),
              remainingFlags(savedSession.relearnFlags), savedSession.learningFlags && remainingFlags(savedSession.learningFlags))
          : savedSession;

        const resumedQueue = hasRemovedWords ? remainingWords : sessionWords as Vocabulary[];
        setStudySession(resumedSession);
        setSessionQueue(resumedQueue);
      })
      .catch((error) => setLoadError(error instanceof Error ? ui(error.message) : ui("Unable to load study data.")))
      .finally(() => setIsLoading(false));
  }, [ui,reload]);

  // The exam's final week locks new words and puts weak cards first; the day before is a light review.
  const finalWeek = finalWeekQueueOptions(examPhase(examGoal));

  const saveAndStart = (queue: StudyWord[], practiceOnly: boolean, path: StudyOptions['path'], audio = false) => {
    setIsStarting(true);
    const ids = queue.map((word) => word.id);
    StorageService.getWordDetails(ids)
      .then(async details => {
        if (details.length !== ids.length || details.some(word => word.suspendedAt)) {
          throw new Error(ui("Your library changed. Reload to start with the latest words."));
        }
        const writing = window.localStorage.getItem('vocabmaster.chineseWritingEnabled') === 'true'
          && details.some(v => HAN_SCRIPT.test(v.word));
        if (path !== 'manual' && !writing) {
          const owner = libraryOwner.current;
          const history = path === 'learn' ? await StorageService.getQuizResults(HISTORY_LIMIT).catch(() => null) : [];
          if (!owner || await StorageService.currentUserId() !== owner) throw Error(ui("Account changed. Reload to study."));
          setLearning(writeLearning(beginLearning(owner, details, practiceOnly, path === 'learn' ? {
            profiles: profilesFor(history ?? []), audio, historyUnavailable: !history,
          } : undefined)));
          return;
        }
        const session = await StorageService.startStudySession(ids, practiceOnly);
        setStudySession(session);
        setSessionQueue(details);
      })
      .catch((error) => setMessage(error instanceof Error ? ui(error.message) : ui("Unable to save study session.")))
      .finally(() => setIsStarting(false));
  };

  const handleStartStudy = (options: StudyOptions, remember = true) => {
    if (loadError || isStarting || learning || studySession) return;
    setMessage(null);
    if (remember) {
      const nextPrefs: StudyPrefs = { mode: options.mode, folderIds: options.selectedFolderIds, minutes: options.minutes };
      try {
        persistSetting(PREFS_KEY, JSON.stringify(nextPrefs));
      } catch {
        setMessage(ui("Device storage is unavailable. Free some space or enable storage to save your session."));
        return;
      }
      setPrefs(nextPrefs);
    }

    const folderSet = options.folderIds ? new Set(options.folderIds) : null;
    let pool = vocabularies.filter((word) => isActive(word) && (!folderSet || (word.folderId && folderSet.has(word.folderId))));
    if (!remember && launch.current.ids) {
      const ids = launch.current.ids;
      pool = pool.filter(w => ids.has(w.id));
      if (pool.length && options.includeNotDue) {
        saveAndStart(pool, true, 'learn');
        return;
      }
    }
    if (options.path === 'quick') pool = pool.filter(word => word.status !== 'new');
    if (pool.length === 0) {
      setMessage(ui("No vocabulary words found in the selected topics."));
      return;
    }
    if (!options.includeNotDue) {
      const now = Date.now();
      pool = pool.filter((word) => word.status === 'new' || new Date(word.nextReviewAt).getTime() <= now);
      if (pool.length === 0) {
        setMessage(ui("Nothing is due in this scope. Turn on practice ahead to review other words."));
        return;
      }
    }
    const { queue } = buildStudyQueue(
      pool,
      // The final week before the exam starts no new words.
      finalWeek.lockNewWords ? 0 : remainingNewToday(dailyPrefs, activity),
      options.includeNotDue ? 0 : dailyPrefs.maxReviews,
    );
    if (queue.length === 0) {
      setMessage(finalWeek.lockNewWords
        ? ui("Nothing is due, and new words are paused until your exam. Turn on practice ahead to review other words.")
        : ui("You have reached today's new-word limit and nothing else is due. Raise the limit or turn on practice ahead."));
      return;
    }
    let ordered = queue;
    if (finalWeek.prioritiseWeakAndRecent) {
      // Stable sort: equal priorities keep the risk order from buildStudyQueue; word.lapses is the column, so no log lookup is needed.
      ordered = queue
        .map((word, index) => ({ word, index, priority: finalWeekPriority(word, word.lapses) }))
        .sort((a, b) => b.priority - a.priority || a.index - b.index)
        .map((entry) => entry.word);
    }
    // The day before the exam is a light review only.
    if (finalWeek.maxCards !== null) ordered = ordered.slice(0, finalWeek.maxCards);
    // The queue is already ordered by risk, so trimming it to the time budget keeps the cards that matter most.
    let budgeted = ordered;
    if (options.path === 'quick') budgeted = ordered.slice(0, 10);
    else if (options.minutes !== null) {
      if (options.path === 'manual') budgeted = ordered.slice(0, cardsForMinutes(options.minutes));
      else {
        const fresh = ordered.filter(w => w.status === 'new').length;
        const reviews = ordered.length - fresh;
        const { count } = learningBudget(reviews, fresh, options.minutes);
        const newIds = new Set(ordered.filter(w => w.status === 'new').slice(0, Math.max(0, count - reviews)).map(w => w.id));
        budgeted = ordered.filter(w => w.status !== 'new' || newIds.has(w.id)).slice(0, count);
      }
    }
    saveAndStart(budgeted, options.includeNotDue, options.path, options.audio);
  };
  const startRef = useRef(handleStartStudy);
  startRef.current = handleStartStudy;

  const handleAutoStartParam = useCallback(({ start, folder }: { start: boolean; folder: string | null }) => {
    if (start) {
      const query = new URLSearchParams(window.location.search);
      launch.current = {
        minutes: parseTimeBudget(Number(query.get('minutes'))),
        ids: query.has('ids') ? new Set(query.get('ids')!.split(',').filter(Boolean).slice(0, 40)) : null,
        practice: query.get('practice') === '1',
      };
    }
    setAutoStart(start);
    if (folder) setParamFolder(folder);
  }, []);

  // A topic link (?folder=) preselects that folder; otherwise the form opens on the saved scope.
  const initialFolderIds = useMemo(
    () => (paramFolder && folders.some((folder) => folder.id === paramFolder) ? [paramFolder] : prefs.folderIds),
    [paramFolder, folders, prefs.folderIds],
  );

  // The dashboard plans across all topics. Leave the custom session preferences intact.
  useEffect(() => {
    if (!autoStart || isLoading || !prefsReady || autoStartHandledRef.current) return;
    autoStartHandledRef.current = true;
    // Drop the flag from the address so a refresh or "back" shows the form instead of starting again.
    router.replace('/study');
    if (learning || sessionQueue || studySession || loadError) return;
    const known = new Set(folders.map((folder) => folder.id));
    const selected = (paramFolder ? [paramFolder] : []).filter((id) => known.has(id));
    const scope = new Set<string>();
    for (const id of selected) getFolderScopeIds(folders, id).forEach((scopeId) => scope.add(scopeId));
    if (paramFolder && !selected.length) {
      setMessage(ui("This topic is no longer available. Choose a topic to continue."));
      return;
    }
    startRef.current({
      path: 'learn',
      folderIds: scope.size > 0 ? [...scope] : null,
      selectedFolderIds: selected,
      includeNotDue: launch.current.practice,
      mode: prefs.mode,
      minutes: launch.current.minutes,
    }, false);
  }, [autoStart, isLoading, prefsReady, learning, sessionQueue, studySession, loadError, folders, prefs, paramFolder, router, ui]);

  const handleChangePrefs = (next: DailyPrefs) => {
    setDailyPrefs(next);
    saveDailyPrefs(next);
  };

  /** Overdue reviews beyond today's cap, most overdue first; paused cards are not part of the backlog. */
  const backlogToSpread = () => {
    const now = Date.now();
    const overdue = vocabularies
      .filter((word) => isActive(word) && word.status !== 'new' && new Date(word.nextReviewAt).getTime() <= now);
    const keep = dailyPrefs.maxReviews > 0 ? dailyPrefs.maxReviews : 50;
    return buildStudyQueue(overdue, 0, 0, now).queue.slice(keep);
  };

  const handleSpreadBacklog = () => {
    const plan = spreadPlan(backlogToSpread());
    if (plan.changes.length) setSpread(plan);
  };

  const applySpread = async (changes: ReviewChange[], undo = false) => {
    setSpread(null);
    setIsStarting(true);
    try {
      await StorageService.rescheduleReviews(changes);
      const dates = new Map(changes.map(({ id, target }) => [id, target]));
      setVocabularies((words) => words.map((word) =>
        dates.has(word.id) ? { ...word, nextReviewAt: dates.get(word.id)! } : word));
      setUndoSpread(undo ? null : changes.map(({ id, expected, target }) => ({ id, expected: target, target: expected })));
      setMessage(null);
    } catch (error) {
      setMessage(error instanceof Error ? ui(error.message) : ui("Unable to reschedule your backlog."));
    } finally {
      setIsStarting(false);
    }
  };

  const handleRecordRating = async (vocabId: string, rating: Rating, expectedIndex: number, cardMode: CardMode) => {
    if (!studySession) throw new Error(ui("Your saved study session is unavailable. Please reload the page."));
    // The card side goes along so productive answers count towards mastery and the review log says what was shown.
    const updatedSession = await StorageService.recordStudySessionReview(studySession.id, vocabId, rating, expectedIndex, cardMode);
    setStudySession(updatedSession);
    return updatedSession;
  };

  /** Patches one word in the local library so "Study more" and the summary see the change without a refetch. */
  const patchVocabulary = (updated: Vocabulary | null) => {
    if (updated) setVocabularies((words) => words.map((word) => (word.id === updated.id ? updated : word)));
  };

  const handleSaveNote = async (vocabId: string, notes: string) => {
    patchVocabulary(await StorageService.updateVocabulary(vocabId, { notes }));
  };

  const handleSuspendWord = async (vocabId: string, suspended: boolean) => {
    patchVocabulary(await StorageService.setVocabularySuspended(vocabId, suspended));
  };

  const handleFinishSession = async (destination: 'dashboard' | 'more') => {
    if (studySession) await StorageService.deleteStudySession(studySession.id);
    setStudySession(null);
    setSessionQueue(null);
    // The sidebar and header show today's counts and the streak; tell them this session changed them.
    window.dispatchEvent(new Event(STUDY_ACTIVITY_EVENT));
    if (destination === 'dashboard') {
      router.push('/');
      return;
    }
    // Reload so statuses and due dates reflect the session that just finished.
    const [words, todayActivity] = await Promise.all([
      StorageService.getStudyWords(),
      StorageService.getTodayActivity().catch(() => activity),
    ]);
    setVocabularies(words);
    setActivity(todayActivity);
    setPracticeAhead(false);
    setMessage(null);
  };

  const handlePauseSession = () => router.push('/');

  /** Read after the deck's last rating is saved, so the streak and tomorrow's pile include this session. */
  const handleLoadSummary = async (): Promise<StudySummaryStats> => {
    const [stats, words] = await Promise.all([StorageService.getUserStats(), StorageService.getStudyWords()]);
    // The refreshed statuses also serve "Study more" without another fetch.
    setVocabularies(words);
    // Everything due by the end of tomorrow: today's leftovers plus the cards this session scheduled.
    const dueTomorrow = dueForecast(words, 1).reduce((sum, day) => sum + day.count, 0);
    return { currentStreak: stats.currentStreak, reviewsToday: stats.reviewsCompletedToday, dueTomorrow };
  };

  const inSession = Boolean(learning || (sessionQueue && studySession));

  return (
    <Shell hideMobileNav={inSession}>
      <Suspense fallback={null}>
        <StartParamBridge onChange={handleAutoStartParam} />
      </Suspense>
      <div className="space-y-6">
        {loadError && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{ui(loadError)} <button className="min-h-11 font-bold underline" onClick={() => window.location.reload()}>{ui("Retry")}</button></p>}
        {studySession && <h1 className="sr-only">{ui("Flashcard study")}</h1>}

        {learning ? <LearnSession initial={learning} onPause={handlePauseSession} /> : !sessionQueue || !studySession ? (
          <>
          {grammarEnabled && <Tabs area="quiz" active="vocabulary" />}
          {finalWeek.note && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">{ui(finalWeek.note)}</p>}
          {undoSpread && (
            <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-sm text-emerald-900">
              <span>{ui("Moved")} {undoSpread.length} {ui("reviews to the next 7 days.")}</span>
              <button className="min-h-11 px-2 font-bold underline" disabled={isStarting} onClick={() => void applySpread(undoSpread, true)}>{ui("Undo")}</button>
            </div>
          )}
          <ScopeSelector
            // Remounts the form when a topic link's folder lands after mount.
            key={paramFolder ?? 'saved'}
            folders={folders}
            vocabularies={vocabularies}
            isLoading={isLoading || isStarting || !!loadError}
            message={message}
            initialMode={prefs.mode}
            initialFolderIds={initialFolderIds}
            initialMinutes={prefs.minutes}
            examPhase={examPhase(examGoal)}
            dailyPrefs={dailyPrefs}
            activity={activity}
            onChangePrefs={handleChangePrefs}
            onSpreadBacklog={handleSpreadBacklog}
            initialPracticeAhead={practiceAhead}
            onStartStudy={handleStartStudy}
          />
          </>
        ) : (
          <FlashcardDeck
            vocabularies={sessionQueue}
            session={studySession}
            mode={prefs.mode}
            reviewsToday={activity.reviewsToday}
            dailyGoal={dailyPrefs.dailyGoal}
            leechThreshold={leechThreshold}
            onRecordRating={handleRecordRating}
            onFinishSession={handleFinishSession}
            onPauseSession={handlePauseSession}
            onLoadSummary={handleLoadSummary}
            onSaveNote={handleSaveNote}
            onSuspendWord={handleSuspendWord}
          />
        )}
        {spread && (
          <ConfirmDialog
            title={ui("Spread overdue cards?")}
            message={ui("Keep the {0} highest-risk reviews for today and move {1} others? {2}", dailyPrefs.maxReviews || 50, spread.changes.length, spread.preview.replace(/[A-Za-z]+/g, day => ui(day)))}
            confirmLabel={ui("Spread backlog")}
            busy={isStarting}
            onConfirm={() => void applySpread(spread.changes)}
            onCancel={() => setSpread(null)}
          />
        )}
      </div>
    </Shell>
  );
}
