'use client';

import { useMessage } from '@/components/Appearance';
import { useText } from '@/components/Appearance';
import { grammarEnabled } from '@/lib/grammar/api';
import { Subject, Tabs } from '@/components/grammar/Navigation';

import Link from 'next/link';
import { HelpCircle } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell } from '@/components/layout/Shell';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QuizConfig, QuizOptions, QuizPrefs } from '@/components/quiz/QuizConfig';
import { QuizSession } from '@/components/quiz/QuizSession';
import { QuizSummary } from '@/components/quiz/QuizSummary';
import { StorageService } from '@/lib/storage';
import { Folder, QuizResult, DashboardWord, WeakWordStats } from '@/types';
import {
  NO_WEAKNESS_INFO,
  QuizAnswer,
  QuizFormat,
  QuizQuestion,
  QuizSource,
  WeaknessInfo,
  buildQuiz,
  buildRetryQuestions,
  dedupeWords,
  minimumWords,
  quizReviewOutcomes,
} from '@/lib/quizBuilder';
import { getFolderScopeIds } from '@/lib/folderScope';
import { SETTINGS_UPDATED_EVENT, persistSetting } from '@/lib/settings';
import { pilotActive } from '@/lib/reliability';
import { STUDY_ACTIVITY_EVENT } from '@/lib/events';

const SESSION_KEY = 'vocabmaster.quizSession';
const PREFS_KEY = 'vocabmaster.quizPrefs';
// Quizzes update the schedule unless the learner turned that off: a quiz is a review too.
const DEFAULT_PREFS: QuizPrefs = { count: 10, source: 'random', format: 'mixed', applyToSchedule: true };
const SOURCES: QuizSource[] = ['random', 'weak', 'due', 'mastered'];
const FORMATS: QuizFormat[] = ['mixed', 'mcq', 'reverse', 'cloze', 'typing', 'listening', 'dictation', 'clozeTyping'];

type QuizSettings = Pick<QuizPrefs, 'source' | 'format' | 'applyToSchedule'>;

interface QuizSnapshot {
  attemptId: string;
  hintFor?: string;
  questions: QuizQuestion[];
  answers: Array<{ questionId: string; selectedAnswer: string; isCorrect: boolean; hinted?: boolean; flagged?: boolean }>;
  folderIds: string[];
  startedAt: number;
  /** Time already spent answering when the quiz was last saved, so breaks are not counted. */
  elapsedMs?: number;
  source?: QuizSource;
  format?: QuizFormat;
  applyToSchedule?: boolean;
}

/** Deep-link parameters: `?ids=` quizzes exactly those words; `?folder=` and `?source=` prefill the form. */
interface QuizParams {
  ids: string[];
  folder: string | null;
  source: QuizSource | null;
  format: QuizFormat | null;
}

/** Saved quiz preferences, or the defaults when nothing valid is stored. */
function readQuizPrefs(): QuizPrefs {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) || 'null');
    if (saved && SOURCES.includes(saved.source) && FORMATS.includes(saved.format) && typeof saved.count === 'number') {
      // A saved "off" is kept; only learners who never chose get the new default.
      return { count: saved.count, source: saved.source, format: saved.format, applyToSchedule: typeof saved.applyToSchedule === 'boolean' ? saved.applyToSchedule : DEFAULT_PREFS.applyToSchedule };
    }
  } catch {
    // Keep defaults when saved preferences cannot be read.
  }
  return DEFAULT_PREFS;
}

const toSnapshotAnswers = (answers: QuizAnswer[]) =>
  answers.map((answer) => ({ questionId: answer.question.id, selectedAnswer: answer.selectedAnswer, isCorrect: answer.isCorrect, hinted: answer.hinted, flagged: answer.flagged }));

function readSnapshot(words: DashboardWord[], key: string): QuizSnapshot | null {
  try {
    // Adopt an old unscoped snapshot only when all targets belong to this account.
    const local = window.localStorage.getItem(key);
    const saved = JSON.parse(local || window.localStorage.getItem(SESSION_KEY) || 'null') as QuizSnapshot | null;
    if (!saved || !Array.isArray(saved.questions) || !Array.isArray(saved.answers)) return null;
    // Do not resume questions about deleted or paused words.
    const existing = new Set(words.filter((word) => !word.suspendedAt).map((word) => word.id));
    if (!local) {
      if (saved.questions.some(q => !existing.has(q.vocab.id))) return null;
      saved.attemptId ||= crypto.randomUUID();
      window.localStorage.setItem(key, JSON.stringify(saved));
      window.localStorage.removeItem(SESSION_KEY);
    }
    const questions = saved.questions.filter((question) => existing.has(question.vocab.id));
    const keptIds = new Set(questions.map((question) => question.id));
    const answers = saved.answers.filter((answer) => keptIds.has(answer.questionId));
    // A quiz whose last question was answered is kept so its results can still be viewed.
    if (questions.length === 0 || answers.length > questions.length) return null;
    return { ...saved, attemptId: saved.attemptId || crypto.randomUUID(), questions, answers };
  } catch {
    return null;
  }
}

/** Reads the deep-link parameters (from the study summary, the dashboard topics and the Weak Words page). */
function QuizParamBridge({ onChange }: { onChange: (params: QuizParams) => void }) {
  const params = useSearchParams();
  const ids = params.get('ids') || '';
  const folder = params.get('folder') || '';
  const source = params.get('source') || '';
  const format = params.get('format') as QuizFormat;
  useEffect(() => {
    onChange({
      ids: ids.split(',').map((id) => id.trim()).filter(Boolean),
      folder: folder || null,
      format: FORMATS.includes(format) ? format : null,
      source: SOURCES.includes(source as QuizSource) ? (source as QuizSource) : null,
    });
  }, [ids, folder, source, format, onChange]);
  return null;
}

export default function Page() {
  return <Subject area="quiz"><VocabularyPage /></Subject>;
}

function VocabularyPage() {
  const ui = useMessage();
  const t = useText();
  const router = useRouter();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [vocabularies, setVocabularies] = useState<DashboardWord[]>([]);
  const [history, setHistory] = useState<QuizResult[]>([]);
  const sessionKey = useRef('');
  const lastSnapshot = useRef<string | null | undefined>(undefined);
  const snapshotChanged = () => {
    if (lastSnapshot.current === undefined) return false;
    try { return localStorage.getItem(sessionKey.current) !== lastSnapshot.current; }
    catch { return false; }
  };
  const attemptId = useRef('');
  const [storageWarning, setStorageWarning] = useState(false);
  const [weakStats, setWeakStats] = useState<Map<string, WeakWordStats>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [prefs, setPrefs] = useState<QuizPrefs>(DEFAULT_PREFS);
  const [prefsReady, setPrefsReady] = useState(false);
  const [params, setParams] = useState<QuizParams | null>(null);
  const paramsHandledRef = useRef(false);

  const [step, setStep] = useState<'config' | 'session' | 'summary'>('config');
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [initialAnswers, setInitialAnswers] = useState<QuizAnswer[]>([]);
  const [folderIds, setFolderIds] = useState<string[]>([]);
  // Words in the quiz's scope, so a retry round can draw fresh distractors from the same topics.
  const [scopePool, setScopePool] = useState<DashboardWord[]>([]);
  const [quizSettings, setQuizSettings] = useState<QuizSettings>(DEFAULT_PREFS);
  const [isPractice, setIsPractice] = useState(false);
  const [startedAt, setStartedAt] = useState(Date.now());
  // Time counted before this sitting (from a resumed snapshot) and when this sitting began.
  const [priorElapsedMs, setPriorElapsedMs] = useState(0);
  const [sittingStartedAt, setSittingStartedAt] = useState(Date.now());
  const [snapshot, setSnapshot] = useState<QuizSnapshot | null>(null);
  const [summaryPractice, setSummaryPractice] = useState(false);
  const [replacement, setReplacement] = useState<QuizOptions | null>(null);

  const [finalAnswers, setFinalAnswers] = useState<QuizAnswer[]>([]);
  const [previousScore, setPreviousScore] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [scheduleNote, setScheduleNote] = useState<string | null>(null);

  const weaknessInfo: WeaknessInfo = weakStats;

  useEffect(() => {
    const readPrefs = () => {
      // Keep the same object when nothing changed so the config form does not reset a choice in progress.
      setPrefs((current) => {
        const next = readQuizPrefs();
        return JSON.stringify(next) === JSON.stringify(current) ? current : next;
      });
    };
    readPrefs();
    setPrefsReady(true);
    // The account sync finishes after this screen mounts and may replace the local copy.
    window.addEventListener(SETTINGS_UPDATED_EVENT, readPrefs);

    void Promise.all([
      StorageService.getFolders(),
      StorageService.getDashboardWords(),
      StorageService.getQuizResults(50).catch(() => [] as QuizResult[]),
      StorageService.currentUserId(),
      StorageService.getWeakWordStats().catch(() => new Map<string, WeakWordStats>()),
    ])
      .then(([nextFolders, words, results, ownerId, stats]) => {
        setFolders(nextFolders);
        setVocabularies(words);
        setHistory(results);
        sessionKey.current = SESSION_KEY + '.' + ownerId;
        setWeakStats(stats);
        try { lastSnapshot.current = localStorage.getItem(sessionKey.current); }
        catch { lastSnapshot.current = undefined; }
        setSnapshot(readSnapshot(words, sessionKey.current));
      })
      .catch((error) => setLoadError(error instanceof Error ? ui(error.message) : ui("Unable to load quiz data.")))
      .finally(() => setIsLoading(false));
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
  }, [ui]);

  const persistSnapshot = (next: QuizSnapshot | null) => {
    if (snapshotChanged()) { setStorageWarning(true); return; }
    setSnapshot(next);
    try {
      const raw = next ? JSON.stringify(next) : null;
      if (raw) window.localStorage.setItem(sessionKey.current, raw);
      else window.localStorage.removeItem(sessionKey.current);
      lastSnapshot.current = raw;
      setStorageWarning(false);
    } catch {
      setStorageWarning(true);
    }
  };

  /** Time spent answering so far: earlier sittings of a resumed quiz plus this one. */
  const activeElapsed = () => priorElapsedMs + (Date.now() - sittingStartedAt);

  /** Unique words inside the ticked folders and their subfolders; the whole library when none is ticked. */
  const scopeWords = (ids: string[]) => {
    const scopeSet = ids.length > 0 ? new Set(ids.flatMap((id) => Array.from(getFolderScopeIds(folders, id)))) : null;
    return dedupeWords(vocabularies.filter((word) => !scopeSet || (word.folderId !== null && scopeSet.has(word.folderId))));
  };

  const beginSession = (nextQuestions: QuizQuestion[], answers: QuizAnswer[], practice: boolean, ids: string[], started: number, settings: QuizSettings, elapsedBefore = 0) => {
    setQuestions(nextQuestions);
    setInitialAnswers(answers);
    setIsPractice(practice);
    setFolderIds(ids);
    setStartedAt(started);
    setPriorElapsedMs(elapsedBefore);
    setSittingStartedAt(Date.now());
    setQuizSettings(settings);
    setStep('session');
  };

  const handleStartQuiz = (options: QuizOptions, replace = false) => {
    if (snapshot && !replace) {
      setReplacement(options);
      return;
    }
    setReplacement(null);
    setMessage(null);
    // A deep-linked quiz on fixed words is a one-off; it does not become the learner's saved setup.
    if (!options.onlyIds) {
      persistSetting('vocabmaster.quizPrefs', JSON.stringify({ count: options.count, source: options.source, format: options.format, applyToSchedule: options.applyToSchedule }));
      setPrefs({ count: options.count, source: options.source, format: options.format, applyToSchedule: options.applyToSchedule });
    }
    const settings = { source: options.source, format: options.format, applyToSchedule: options.applyToSchedule };

    const scopeSet = options.scopeFolderIds ? new Set(options.scopeFolderIds) : null;
    const scope = vocabularies.filter((word) => !scopeSet || (word.folderId !== null && scopeSet.has(word.folderId)));
    const poolSize = dedupeWords(scope).length;
    if (poolSize < minimumWords(options.format)) {
      setMessage(poolSize ? ui("You need at least 4 unique words to retry this choice format. Choose typing for a smaller deck.")
        : ui("No active words in this selection. Add or resume a word to start."));
      return;
    }

    const info = options.source === 'weak' ? weaknessInfo : NO_WEAKNESS_INFO;

    const generated = buildQuiz(scope, { count: options.count, source: options.source, format: options.format, onlyIds: options.onlyIds }, info);
    if (generated.length === 0) {
      setMessage(
        options.onlyIds
          ? ui("These words are paused or no longer in your library.")
          : options.source === 'weak'
            ? ui("No weak words found in this scope. Great job! Try random words or check mastered words.")
            : ui("No words match this quiz setup. Try another word source."),
      );
      return;
    }

    const started = Date.now();
    attemptId.current = crypto.randomUUID();
    persistSnapshot({ attemptId: attemptId.current, questions: generated, answers: [], folderIds: options.folderIds, startedAt: started, elapsedMs: 0, ...settings });
    setScopePool(scope);
    beginSession(generated, [], false, options.folderIds, started, settings);
  };
  const startRef = useRef(handleStartQuiz);
  startRef.current = handleStartQuiz;

  const handleParams = useCallback((next: QuizParams) => {
    if (next.ids.length === 0 && !next.folder && !next.source) return;
    paramsHandledRef.current = false;
    setParams(next);
  }, []);

  // A link such as /quiz?ids=a,b (the study summary's "Words to revisit") starts a quiz on
  // exactly those words as soon as the library is in; the rest of the library supplies the options.
  useEffect(() => {
    if (!params || isLoading || !prefsReady || paramsHandledRef.current) return;
    paramsHandledRef.current = true;
    // Drop the parameters from the address so a refresh or "back" shows the form instead of starting again.
    router.replace('/quiz');
    if (params.ids.length === 0 || loadError) return;
    startRef.current({
      folderIds: [],
      scopeFolderIds: null,
      count: 0,
      source: 'random',
      format: params.format || (dedupeWords(vocabularies).length < minimumWords(prefs.format) ? 'typing' : prefs.format),
      applyToSchedule: false,
      onlyIds: new Set(params.ids),
    });
  }, [params, isLoading, prefsReady, loadError, prefs, router, vocabularies]);

  // ?folder= and ?source= (dashboard topic links, the Weak Words page) prefill the form.
  const configPrefs = useMemo<QuizPrefs>(() => (params?.source ? { ...prefs, source: params.source } : prefs), [prefs, params]);
  const configFolderIds = useMemo(() => {
    if (folderIds.length > 0) return folderIds;
    return params?.folder && folders.some((folder) => folder.id === params.folder) ? [params.folder] : folderIds;
  }, [folderIds, params, folders]);

  const handleResume = () => {
    if (!snapshot) return;
    attemptId.current = snapshot.attemptId;
    const byId = new Map(snapshot.questions.map((question) => [question.id, question]));
    const answers = snapshot.answers.flatMap((answer) => {
      const question = byId.get(answer.questionId);
      return question ? [{ ...answer, question }] : [];
    });
    setScopePool(scopeWords(snapshot.folderIds));
    beginSession(snapshot.questions, answers, false, snapshot.folderIds, snapshot.startedAt, {
      source: snapshot.source || prefs.source,
      format: snapshot.format || prefs.format,
      // Before the explicit opt-in existed, quiz attempts always updated SRS.
      applyToSchedule: snapshot.applyToSchedule ?? true,
    }, snapshot.elapsedMs ?? 0);
  };

  const handleProgress = (answers: QuizAnswer[], hintFor?: string) => {
    if (isPractice) return;
    persistSnapshot({ attemptId: attemptId.current, questions, answers: toSnapshotAnswers(answers), hintFor, folderIds, startedAt, elapsedMs: activeElapsed(), ...quizSettings });
  };

  const handleExit = () => {
    setStep(isPractice ? 'summary' : 'config');
  };

  /** Plain-language account of what the outcomes did to the schedule. */
  const describeOutcomes = (outcomes: ReturnType<typeof quizReviewOutcomes>): string => {
    const count = (rating: string) => outcomes.filter((outcome) => outcome.rating === rating).length;
    const parts = [
      count('good') > 0 && ui("{0} typed correctly: moved ahead when due", count('good')),
      count('hard') > 0 && ui("{0} counted as Hard (a correct choice on a due word, or a near-miss spelling)", count('hard')),
      count('forgot') > 0 && ui("{0} missed: back to the start", count('forgot')),
      count('recheck') > 0 && ui("{0} missed before they were due: back tomorrow", count('recheck')),
    ].filter(Boolean);
    if (parts.length === 0) return ui("Your result was saved. No answers required a schedule change.");
    return ui("Scheduled review · {0}. Listening and dictation misses are logged as mistakes only.", parts.join(' · '));
  };

  const handleCompleteQuiz = async (allAnswers: QuizAnswer[]): Promise<void> => {
    const answers = allAnswers.filter(answer => !answer.flagged);
    setElapsedMs(activeElapsed());
    const comparableHistory = history.find((result) =>
      result.quizSource === quizSettings.source && result.quizFormat === quizSettings.format &&
      result.totalQuestions === answers.length &&
      [...(result.folderIds || [])].sort().join(',') === [...folderIds].sort().join(','));
    setPreviousScore(comparableHistory?.scorePercent ?? null);

    if (!isPractice && !answers.length) {
      persistSnapshot(null);
      setScheduleNote(ui("All questions were excluded. No result or review changes were saved."));
    } else if (!isPractice) {
      if (pilotActive() && !navigator.onLine) throw Error(t("Offline. Keep this tab open to retry when connected.","Mất mạng. Giữ trang mở để thử lưu lại khi có kết nối."));
      if (sessionKey.current !== SESSION_KEY + '.' + await StorageService.currentUserId())
        throw Error(t("Account changed. Return to the original account to save.","Tài khoản đã thay đổi. Hãy quay lại tài khoản ban đầu để lưu."));
      if (snapshotChanged()) throw Error(ui("This session changed in another tab. Reload to use the latest progress."));
      const reviewOutcomes = quizSettings.applyToSchedule ? quizReviewOutcomes(answers) : [];
      const result = await StorageService.saveQuizResult(attemptId.current, {
        folderIds, quizSource: quizSettings.source, quizFormat: quizSettings.format,
      }, allAnswers, reviewOutcomes);
      persistSnapshot(null);
      setHistory((current) => [result, ...current.filter(entry => entry.id !== result.id)]);
      // A saved quiz counts toward the streak and today's activity whatever the schedule setting.
      window.dispatchEvent(new Event(STUDY_ACTIVITY_EVENT));

      void StorageService.getWeakWordStats().then(setWeakStats).catch(() => undefined);

      if (quizSettings.applyToSchedule) {
        try {
          setVocabularies(await StorageService.getDashboardWords());
          setScheduleNote(describeOutcomes(reviewOutcomes));
        } catch {
          setScheduleNote(ui("Your quiz result and review schedule were saved. Reload the quiz to refresh the updated word list."));
        }
      } else {
        setScheduleNote(ui("Your score and mistakes were saved. Review schedules were not changed."));
      }
    } else {
      setScheduleNote(ui("Practice only. Your saved score, mistakes, XP and review dates stay unchanged."));
    }

    setFinalAnswers(allAnswers);
    setSummaryPractice(isPractice);
    setStep('summary');
  };

  const handleRetryWrong = () => {
    // Each missed word comes back one format harder, with wrong options drawn afresh, so the
    // retry tests the word rather than memory of which option was right last time.
    const pool = scopePool.length > 0 ? scopePool : scopeWords(folderIds);
    const missed = buildRetryQuestions(finalAnswers, pool);
    if (!missed.length) return;
    beginSession(missed, [], true, folderIds, Date.now(), quizSettings);
  };

  return (
    <Shell hideMobileNav={step === 'session'}>
      <Suspense fallback={null}>
        <QuizParamBridge onChange={handleParams} />
      </Suspense>
      {replacement && (
        <ConfirmDialog title={ui("Replace your unfinished quiz?")}
          message={ui("Starting a new quiz will discard the saved answers. Cancel to keep them and resume your quiz.")}
          confirmLabel={ui("Replace quiz")} destructive
          onConfirm={() => handleStartQuiz(replacement, true)} onCancel={() => setReplacement(null)} />
      )}
      <div className="space-y-4 sm:space-y-6">
        {storageWarning && <p role="alert" className="text-sm text-amber-900">{ui("This browser could not save your progress. Keep this tab open until you finish.")}</p>}
        {loadError && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{ui(loadError)}</p>}
        {step === 'config' ? (
          <div className="mx-auto max-w-3xl">
            {grammarEnabled && <Tabs area="quiz" active="vocabulary" />}
          <Link href="/study" className="mb-2 inline-flex min-h-11 items-center text-sm font-semibold text-blue-700">← {t('Learn & Practice','Học và luyện')}</Link>
          <PageHeader icon={HelpCircle} title={t('Test yourself','Tự kiểm tra')} illustrated
              description={t('Choose a goal, then test your recall with your own words.', 'Chọn cách kiểm tra từ vựng trong thư viện của bạn.')} />
          </div>
        ) : <h1 className="sr-only">{step === 'summary' ? ui("Quiz results") : ui("Quiz in progress")}</h1>}

        {step === 'config' && (
          <QuizConfig
            key={String(prefsReady)}
            folders={folders}
            vocabularies={vocabularies}
            isLoading={isLoading}
            message={message}
            history={history}
            weaknessInfo={weaknessInfo}
            resume={snapshot ? { answered: snapshot.answers.length, total: snapshot.questions.length, scheduled: snapshot.applyToSchedule ?? true } : null}
            initialPrefs={configPrefs}
            initialFolderIds={configFolderIds}
            initialShowOptions={Boolean(params?.folder || params?.source)}
            onResume={handleResume}
            onDiscardResume={() => persistSnapshot(null)}
            onStartQuiz={handleStartQuiz}
          />
        )}

        {step === 'session' && (
          <QuizSession
            key={`${isPractice}-${sittingStartedAt}`}
            questions={questions}
            initialAnswers={initialAnswers}
            initialHint={snapshot?.hintFor}
            mode={isPractice ? 'Retry round' : quizSettings.applyToSchedule ? 'Scheduled review' : 'Quick check'}
            onProgress={handleProgress}
            onComplete={handleCompleteQuiz}
            onExit={handleExit}
          />
        )}

        {step === 'summary' && (
          <QuizSummary
            userAnswers={finalAnswers}
            folders={folders}
            previousScore={previousScore}
            elapsedMs={elapsedMs}
            isPractice={summaryPractice}
            scheduleNote={scheduleNote}
            onRetakeQuiz={() => setStep('config')}
            onRetryWrong={handleRetryWrong}
          />
        )}
      </div>
    </Shell>
  );
}
