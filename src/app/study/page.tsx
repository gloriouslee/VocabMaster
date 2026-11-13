'use client';

import React, { useState, useEffect, useRef, Suspense, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell } from '@/components/layout/Shell';
import { ScopeSelector, StudyOptions } from '@/components/study/ScopeSelector';
import { FlashcardDeck } from '@/components/study/FlashcardDeck';
import { StorageService } from '@/lib/storage';
import { Folder, Vocabulary } from '@/types';
import { Rating } from '@/lib/spacedRepetition';
import { buildStudyQueue } from '@/lib/studyQueue';
import { DEFAULT_DAILY_PREFS, DailyPrefs, TimeBudget, TodayActivity, cardsForMinutes, loadDailyPrefs, parseTimeBudget, remainingNewToday, saveDailyPrefs } from '@/lib/dailyPlan';
import { StudyMode } from '@/lib/cards';
import { getFolderScopeIds } from '@/lib/folderScope';
import { SETTINGS_UPDATED_EVENT, persistSetting } from '@/lib/settings';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { STUDY_ACTIVITY_EVENT } from '@/lib/events';

const PREFS_KEY = 'vocabmaster.studyPrefs';
const STUDY_MODES: StudyMode[] = ['mixed', 'classic', 'reverse', 'cloze', 'typing'];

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

/** Reads ?start=1 (the dashboard's one-tap CTA) and reports it to the page. */
function StartParamBridge({ onChange }: { onChange: (wanted: boolean) => void }) {
  const params = useSearchParams();
  const wanted = params.get('start') === '1';
  useEffect(() => onChange(wanted), [wanted, onChange]);
  return null;
}

export default function StudyPage() {
  const router = useRouter();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [vocabularies, setVocabularies] = useState<Vocabulary[]>([]);
  const [sessionQueue, setSessionQueue] = useState<Vocabulary[] | null>(null);
  const [studySession, setStudySession] = useState<Awaited<ReturnType<typeof StorageService.getActiveStudySession>>>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isStarting, setIsStarting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [lapseCounts, setLapseCounts] = useState<Map<string, number>>(new Map());
  const [prefs, setPrefs] = useState<StudyPrefs>(DEFAULT_STUDY_PREFS);
  const [dailyPrefs, setDailyPrefs] = useState<DailyPrefs>(DEFAULT_DAILY_PREFS);
  const [activity, setActivity] = useState<TodayActivity>({ reviewsToday: 0, newToday: 0 });
  const [prefsReady, setPrefsReady] = useState(false);
  const [practiceAhead, setPracticeAhead] = useState(false);
  const [showSpreadConfirm, setShowSpreadConfirm] = useState(false);
  const [spreadCount, setSpreadCount] = useState(0);
  const [autoStart, setAutoStart] = useState(false);
  const autoStartHandledRef = useRef(false);
  // Each lookup is numbered so a slow reply for an earlier session never overwrites the current one.
  const lapseRequestRef = useRef(0);

  useEffect(() => {
    const readPrefs = () => {
      // Keep the same object when nothing changed so the form does not reset a selection in progress.
      setPrefs((current) => {
        const next = readStudyPrefs();
        return JSON.stringify(next) === JSON.stringify(current) ? current : next;
      });
      setDailyPrefs(loadDailyPrefs());
    };
    readPrefs();
    setPrefsReady(true);
    // The account sync finishes after this screen mounts and may replace the local copy.
    window.addEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
  }, []);

  const loadLapseCounts = (ids: string[]) => {
    const request = ++lapseRequestRef.current;
    setLapseCounts(new Map());
    return StorageService.getLapseCounts(ids)
      .then((counts) => { if (request === lapseRequestRef.current) setLapseCounts(counts); })
      .catch(() => undefined);
  };

  useEffect(() => {
    void Promise.all([
      StorageService.getFolders(),
      StorageService.getVocabularies(),
      StorageService.getActiveStudySession(),
      StorageService.getTodayActivity().catch(() => ({ reviewsToday: 0, newToday: 0 })),
    ])
      .then(async ([nextFolders, words, savedSession, todayActivity]) => {
        setFolders(nextFolders);
        setActivity(todayActivity);
        setVocabularies(words);
        if (!savedSession) return;

        const wordById = new Map(words.map((word) => [word.id, word]));
        const sessionWords = savedSession.vocabularyIds.map((id) => wordById.get(id));
        const remainingWords = sessionWords
          .slice(savedSession.currentIndex)
          .filter((word): word is Vocabulary => Boolean(word));

        if (remainingWords.length === 0) {
          await StorageService.deleteStudySession(savedSession.id);
          return;
        }

        const hasRemovedWords = sessionWords.some((word) => !word);
        const resumedSession = hasRemovedWords
          ? await StorageService.resumeStudySession(savedSession.id, remainingWords.map((word) => word.id),
              savedSession.relearnFlags.slice(savedSession.currentIndex).filter((_, index) => Boolean(sessionWords[savedSession.currentIndex + index])))
          : savedSession;

        const resumedQueue = hasRemovedWords ? remainingWords : sessionWords as Vocabulary[];
        setStudySession(resumedSession);
        setSessionQueue(resumedQueue);
        // The first card shows right away; lapse badges fill in when the log lookup returns.
        void loadLapseCounts(resumedQueue.map((word) => word.id));
      })
      .catch((error) => setLoadError(error instanceof Error ? error.message : 'Unable to load study data.'))
      .finally(() => setIsLoading(false));
  }, []);

  const saveAndStart = (queue: Vocabulary[], practiceOnly: boolean) => {
    setIsStarting(true);
    const ids = queue.map((word) => word.id);
    StorageService.startStudySession(ids, practiceOnly)
      .then((session) => {
        setStudySession(session);
        setSessionQueue(queue);
        void loadLapseCounts(ids);
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : 'Unable to save study session.'))
      .finally(() => setIsStarting(false));
  };

  const handleStartStudy = (options: StudyOptions) => {
    setMessage(null);
    const nextPrefs: StudyPrefs = { mode: options.mode, folderIds: options.selectedFolderIds, minutes: options.minutes };
    persistSetting(PREFS_KEY, JSON.stringify(nextPrefs));
    setPrefs(nextPrefs);

    const folderSet = options.folderIds ? new Set(options.folderIds) : null;
    let pool = vocabularies.filter((word) => !folderSet || (word.folderId && folderSet.has(word.folderId)));
    if (pool.length === 0) {
      setMessage('No vocabulary words found in the selected topics.');
      return;
    }
    if (!options.includeNotDue) {
      const now = Date.now();
      pool = pool.filter((word) => word.status === 'new' || new Date(word.nextReviewAt).getTime() <= now);
      if (pool.length === 0) {
        setMessage('Nothing is due in this scope. Turn on practice ahead to review other words.');
        return;
      }
    }
    const { queue } = buildStudyQueue(
      pool,
      remainingNewToday(dailyPrefs, activity),
      options.includeNotDue ? 0 : dailyPrefs.maxReviews,
    );
    if (queue.length === 0) {
      setMessage("You have reached today's new-word limit and nothing else is due. Raise the limit or turn on practice ahead.");
      return;
    }
    // The queue is already ordered by risk, so trimming it to the time budget keeps the cards that matter most.
    const budgeted = options.minutes === null ? queue : queue.slice(0, cardsForMinutes(options.minutes));
    saveAndStart(budgeted, options.includeNotDue);
  };
  const startRef = useRef(handleStartStudy);
  startRef.current = handleStartStudy;

  const handleAutoStartParam = useCallback((wanted: boolean) => setAutoStart(wanted), []);

  // One tap from the dashboard: once the library is in, repeat the last scope without showing the form.
  useEffect(() => {
    if (!autoStart || isLoading || !prefsReady || autoStartHandledRef.current) return;
    autoStartHandledRef.current = true;
    // Drop the flag from the address so a refresh or "back" shows the form instead of starting again.
    router.replace('/study');
    if (sessionQueue || studySession || loadError) return;
    const known = new Set(folders.map((folder) => folder.id));
    const selected = prefs.folderIds.filter((id) => known.has(id));
    const scope = new Set<string>();
    for (const id of selected) getFolderScopeIds(folders, id).forEach((scopeId) => scope.add(scopeId));
    startRef.current({
      folderIds: scope.size > 0 ? [...scope] : null,
      selectedFolderIds: selected,
      includeNotDue: false,
      mode: prefs.mode,
      minutes: prefs.minutes,
    });
  }, [autoStart, isLoading, prefsReady, sessionQueue, studySession, loadError, folders, prefs, router]);

  const handleChangePrefs = (next: DailyPrefs) => {
    setDailyPrefs(next);
    saveDailyPrefs(next);
  };

  const handleSpreadBacklog = async () => {
    const now = Date.now();
    const overdue = vocabularies
      .filter((word) => word.status !== 'new' && new Date(word.nextReviewAt).getTime() <= now)
      .sort((a, b) => new Date(a.nextReviewAt).getTime() - new Date(b.nextReviewAt).getTime());
    const keep = dailyPrefs.maxReviews > 0 ? dailyPrefs.maxReviews : 50;
    const toSpread = overdue.slice(keep);
    if (toSpread.length === 0) return;
    setSpreadCount(toSpread.length);
    setShowSpreadConfirm(true);
  };

  const confirmSpreadBacklog = async () => {
    const now = Date.now();
    const overdue = vocabularies
      .filter((word) => word.status !== 'new' && new Date(word.nextReviewAt).getTime() <= now)
      .sort((a, b) => new Date(a.nextReviewAt).getTime() - new Date(b.nextReviewAt).getTime());
    const keep = dailyPrefs.maxReviews > 0 ? dailyPrefs.maxReviews : 50;
    const toSpread = overdue.slice(keep);
    setShowSpreadConfirm(false);
    if (toSpread.length === 0) return;
    setIsStarting(true);
    try {
      await StorageService.spreadOverdue(toSpread.map((word) => word.id), 7);
      setVocabularies(await StorageService.getVocabularies());
      setMessage(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to reschedule your backlog.');
    } finally {
      setIsStarting(false);
    }
  };

  const handleRecordRating = async (vocabId: string, rating: Rating, expectedIndex: number) => {
    if (!studySession) throw new Error('Your saved study session is unavailable. Please reload the page.');
    const updatedSession = await StorageService.recordStudySessionReview(studySession.id, vocabId, rating, expectedIndex);
    setStudySession(updatedSession);
    return updatedSession;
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
      StorageService.getVocabularies(),
      StorageService.getTodayActivity().catch(() => activity),
    ]);
    setVocabularies(words);
    setActivity(todayActivity);
    setPracticeAhead(false);
    setMessage(null);
  };

  const handlePauseSession = () => router.push('/');

  const inSession = Boolean(sessionQueue && studySession);

  return (
    <Shell hideMobileNav={inSession}>
      <Suspense fallback={null}>
        <StartParamBridge onChange={handleAutoStartParam} />
      </Suspense>
      <div className="space-y-6">
        {loadError && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{loadError}</p>}
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
            Flashcard Spaced Repetition Study
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Active recall practice for IELTS retention. Ratings schedule next review automatically.
          </p>
        </div>

        {!sessionQueue || !studySession ? (
          <ScopeSelector
            folders={folders}
            vocabularies={vocabularies}
            isLoading={isLoading || isStarting}
            message={message}
            initialMode={prefs.mode}
            initialFolderIds={prefs.folderIds}
            initialMinutes={prefs.minutes}
            dailyPrefs={dailyPrefs}
            activity={activity}
            onChangePrefs={handleChangePrefs}
            onSpreadBacklog={() => void handleSpreadBacklog()}
            initialPracticeAhead={practiceAhead}
            onStartStudy={handleStartStudy}
          />
        ) : (
          <FlashcardDeck
            vocabularies={sessionQueue}
            session={studySession}
            mode={prefs.mode}
            lapseCounts={lapseCounts}
            onRecordRating={handleRecordRating}
            onFinishSession={handleFinishSession}
            onPauseSession={handlePauseSession}
          />
        )}
        {showSpreadConfirm && <ConfirmDialog title="Spread overdue cards?" message={`Keep the ${dailyPrefs.maxReviews > 0 ? dailyPrefs.maxReviews : 50} most overdue cards for today and distribute ${spreadCount} others over the next 7 days?`} confirmLabel="Spread backlog" busy={isStarting} onConfirm={() => void confirmSpreadBacklog()} onCancel={() => setShowSpreadConfirm(false)} />}
      </div>
    </Shell>
  );
}
