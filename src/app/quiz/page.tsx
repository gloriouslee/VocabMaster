'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Shell } from '@/components/layout/Shell';
import { QuizConfig, QuizOptions, QuizPrefs } from '@/components/quiz/QuizConfig';
import { QuizSession } from '@/components/quiz/QuizSession';
import { QuizSummary } from '@/components/quiz/QuizSummary';
import { StorageService } from '@/lib/storage';
import { Folder, MistakeLog, QuizResult, Vocabulary } from '@/types';
import {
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
import { STUDY_ACTIVITY_EVENT } from '@/lib/events';

const SESSION_KEY = 'vocabmaster.quizSession';
const PREFS_KEY = 'vocabmaster.quizPrefs';
const DEFAULT_PREFS: QuizPrefs = { count: 10, source: 'random', format: 'mixed', applyToSchedule: false };
const SOURCES: QuizSource[] = ['random', 'weak', 'due', 'mastered'];
const FORMATS: QuizFormat[] = ['mixed', 'mcq', 'reverse', 'cloze', 'typing', 'listening'];

type QuizSettings = Pick<QuizPrefs, 'source' | 'format' | 'applyToSchedule'>;

interface QuizSnapshot {
  questions: QuizQuestion[];
  answers: Array<{ questionId: string; selectedAnswer: string; isCorrect: boolean }>;
  folderIds: string[];
  startedAt: number;
  /** Time already spent answering when the quiz was last saved, so breaks are not counted. */
  elapsedMs?: number;
  source?: QuizSource;
  format?: QuizFormat;
  applyToSchedule?: boolean;
}

/** Saved quiz preferences, or the defaults when nothing valid is stored. */
function readQuizPrefs(): QuizPrefs {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) || 'null');
    if (saved && SOURCES.includes(saved.source) && FORMATS.includes(saved.format) && typeof saved.count === 'number') {
      return { count: saved.count, source: saved.source, format: saved.format, applyToSchedule: typeof saved.applyToSchedule === 'boolean' ? saved.applyToSchedule : false };
    }
  } catch {
    // Keep defaults when saved preferences cannot be read.
  }
  return DEFAULT_PREFS;
}

const toSnapshotAnswers = (answers: QuizAnswer[]) =>
  answers.map((answer) => ({ questionId: answer.question.id, selectedAnswer: answer.selectedAnswer, isCorrect: answer.isCorrect }));

function readSnapshot(words: Vocabulary[]): QuizSnapshot | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SESSION_KEY) || 'null') as QuizSnapshot | null;
    if (!saved || !Array.isArray(saved.questions) || !Array.isArray(saved.answers)) return null;
    // Drop questions about words that were deleted since the quiz was saved.
    const existing = new Set(words.map((word) => word.id));
    const questions = saved.questions.filter((question) => existing.has(question.vocab.id));
    const keptIds = new Set(questions.map((question) => question.id));
    const answers = saved.answers.filter((answer) => keptIds.has(answer.questionId));
    // A quiz whose last question was answered is kept so its results can still be viewed.
    if (questions.length === 0 || answers.length > questions.length) return null;
    return { ...saved, questions, answers };
  } catch {
    return null;
  }
}

/** Unresolved quiz mistakes per word, which feed the weak-word ranking. */
function countMistakes(logs: MistakeLog[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const log of logs) {
    if (!log.resolved && log.vocabularyId) counts.set(log.vocabularyId, (counts.get(log.vocabularyId) || 0) + 1);
  }
  return counts;
}

export default function QuizPage() {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [vocabularies, setVocabularies] = useState<Vocabulary[]>([]);
  const [history, setHistory] = useState<QuizResult[]>([]);
  const [mistakes, setMistakes] = useState<MistakeLog[]>([]);
  const [lapses, setLapses] = useState<Map<string, number>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [prefs, setPrefs] = useState<QuizPrefs>(DEFAULT_PREFS);
  const [prefsReady, setPrefsReady] = useState(false);

  const [step, setStep] = useState<'config' | 'session' | 'summary'>('config');
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [initialAnswers, setInitialAnswers] = useState<QuizAnswer[]>([]);
  const [folderIds, setFolderIds] = useState<string[]>([]);
  // Words in the quiz's scope, so a retry round can draw fresh distractors from the same topics.
  const [scopePool, setScopePool] = useState<Vocabulary[]>([]);
  const [quizSettings, setQuizSettings] = useState<QuizSettings>(DEFAULT_PREFS);
  const [isPractice, setIsPractice] = useState(false);
  const [startedAt, setStartedAt] = useState(Date.now());
  // Time counted before this sitting (from a resumed snapshot) and when this sitting began.
  const [priorElapsedMs, setPriorElapsedMs] = useState(0);
  const [sittingStartedAt, setSittingStartedAt] = useState(Date.now());
  const [snapshot, setSnapshot] = useState<QuizSnapshot | null>(null);

  const [finalAnswers, setFinalAnswers] = useState<QuizAnswer[]>([]);
  const [previousScore, setPreviousScore] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [scheduleNote, setScheduleNote] = useState<string | null>(null);

  const weaknessInfo = useMemo<WeaknessInfo>(() => ({ lapses, mistakes: countMistakes(mistakes) }), [lapses, mistakes]);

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
      StorageService.getVocabularies(),
      StorageService.getQuizResults().catch(() => [] as QuizResult[]),
      StorageService.getMistakeLogs().catch(() => [] as MistakeLog[]),
      StorageService.getLapseCounts().catch(() => new Map<string, number>()),
    ])
      .then(([nextFolders, words, results, mistakeLogs, lapseCounts]) => {
        setFolders(nextFolders);
        setVocabularies(words);
        setHistory(results);
        setMistakes(mistakeLogs);
        setLapses(lapseCounts);
        setSnapshot(readSnapshot(words));
      })
      .catch((error) => setLoadError(error instanceof Error ? error.message : 'Unable to load quiz data.'))
      .finally(() => setIsLoading(false));
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
  }, []);

  const persistSnapshot = (next: QuizSnapshot | null) => {
    setSnapshot(next);
    if (next) window.localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else window.localStorage.removeItem(SESSION_KEY);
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

  const handleStartQuiz = async (options: QuizOptions) => {
    setMessage(null);
    persistSetting('vocabmaster.quizPrefs', JSON.stringify({ count: options.count, source: options.source, format: options.format, applyToSchedule: options.applyToSchedule }));
    setPrefs({ count: options.count, source: options.source, format: options.format, applyToSchedule: options.applyToSchedule });
    const settings = { source: options.source, format: options.format, applyToSchedule: options.applyToSchedule };

    const scopeSet = options.scopeFolderIds ? new Set(options.scopeFolderIds) : null;
    const scope = dedupeWords(vocabularies.filter((word) => !scopeSet || (word.folderId !== null && scopeSet.has(word.folderId))));
    if (scope.length < minimumWords(options.format)) {
      setMessage('You need at least 4 unique words in the selected scope for multiple-choice questions.');
      return;
    }

    const info = options.source === 'weak'
      ? weaknessInfo
      : { lapses: new Map<string, number>(), mistakes: new Map<string, number>() };

    const generated = buildQuiz(scope, { count: options.count, source: options.source, format: options.format }, info);
    if (generated.length === 0) {
      setMessage(
        options.source === 'weak'
          ? 'No weak words found in this scope. Great job! Try random words or check mastered words.'
          : 'No words match this quiz setup. Try another word source.',
      );
      return;
    }

    const started = Date.now();
    persistSnapshot({ questions: generated, answers: [], folderIds: options.folderIds, startedAt: started, elapsedMs: 0, ...settings });
    setScopePool(scope);
    beginSession(generated, [], false, options.folderIds, started, settings);
  };

  const handleResume = () => {
    if (!snapshot) return;
    const byId = new Map(snapshot.questions.map((question) => [question.id, question]));
    const answers = snapshot.answers.flatMap((answer) => {
      const question = byId.get(answer.questionId);
      return question ? [{ question, selectedAnswer: answer.selectedAnswer, isCorrect: answer.isCorrect }] : [];
    });
    setScopePool(scopeWords(snapshot.folderIds));
    beginSession(snapshot.questions, answers, false, snapshot.folderIds, snapshot.startedAt, {
      source: snapshot.source || prefs.source,
      format: snapshot.format || prefs.format,
      // Before the explicit opt-in existed, quiz attempts always updated SRS.
      applyToSchedule: snapshot.applyToSchedule ?? true,
    }, snapshot.elapsedMs ?? 0);
  };

  const handleProgress = (answers: QuizAnswer[]) => {
    if (isPractice) return;
    persistSnapshot({ questions, answers: toSnapshotAnswers(answers), folderIds, startedAt, elapsedMs: activeElapsed(), ...quizSettings });
  };

  const handleExit = () => {
    setStep('config');
  };

  const handleCompleteQuiz = async (answers: QuizAnswer[]): Promise<void> => {
    const correctCount = answers.filter((answer) => answer.isCorrect).length;
    const wrong = answers.filter((answer) => !answer.isCorrect);
    setElapsedMs(activeElapsed());
    const comparableHistory = history.find((result) =>
      result.quizSource === quizSettings.source && result.quizFormat === quizSettings.format &&
      result.totalQuestions === answers.length &&
      [...(result.folderIds || [])].sort().join(',') === [...folderIds].sort().join(','));
    setPreviousScore(comparableHistory?.scorePercent ?? null);

    if (!isPractice) {
      const reviewOutcomes = quizSettings.applyToSchedule ? quizReviewOutcomes(answers) : [];
      const result = await StorageService.saveQuizResult({
        scorePercent: answers.length > 0 ? Math.round((correctCount / answers.length) * 100) : 0,
        totalQuestions: answers.length,
        correctCount,
        wrongCount: wrong.length,
        folderIds,
        quizSource: quizSettings.source,
        quizFormat: quizSettings.format,
      }, wrong.map((answer) => ({
        vocabularyId: answer.question.vocab.id,
        word: answer.question.vocab.word,
        meaning: answer.question.vocab.meaning,
        userAnswer: answer.selectedAnswer,
        correctAnswer: answer.question.correctAnswer,
      })), reviewOutcomes);
      persistSnapshot(null);
      setHistory((current) => [result, ...current]);
      // A saved quiz counts toward the streak and today's activity whatever the schedule setting.
      window.dispatchEvent(new Event(STUDY_ACTIVITY_EVENT));

      // A previously missed word answered correctly leaves the weak list, as the Weak Words page promises.
      const correctIds = new Set(answers.filter((answer) => answer.isCorrect).map((answer) => answer.question.vocab.id));
      const toResolve = mistakes.filter((log) => !log.resolved && log.vocabularyId && correctIds.has(log.vocabularyId));
      void Promise.all(toResolve.map((log) => StorageService.resolveMistakeLog(log.id)))
        .catch(() => undefined)
        // This quiz also logged new mistakes, so the weak-word pool is reloaded for the next quiz.
        .then(async () => {
          const [logs, lapseCounts] = await Promise.all([StorageService.getMistakeLogs(), StorageService.getLapseCounts()]);
          setMistakes(logs);
          setLapses(lapseCounts);
        })
        .catch(() => undefined);

      if (quizSettings.applyToSchedule) {
        try {
          setVocabularies(await StorageService.getVocabularies());
          setScheduleNote(`Schedule updates applied: missed answers return for review; correct typed answers advance only when due. Correct choice answers do not extend intervals.`);
        } catch {
          setScheduleNote('Your quiz result and review schedule were saved. Reload the quiz to refresh the updated word list.');
        }
      } else {
        setScheduleNote('Your score and mistakes were saved. Review schedules were not changed.');
      }
    } else {
      setScheduleNote(null);
    }

    setFinalAnswers(answers);
    setStep('summary');
  };

  const handleRetryWrong = () => {
    // Each missed word comes back one format harder, with wrong options drawn afresh, so the
    // retry tests the word rather than memory of which option was right last time.
    const pool = scopePool.length > 0 ? scopePool : scopeWords(folderIds);
    const missed = buildRetryQuestions(finalAnswers, pool);
    beginSession(missed, [], true, folderIds, Date.now(), quizSettings);
  };

  return (
    <Shell>
      <div className="space-y-6">
        {loadError && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{loadError}</p>}
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">IELTS Vocabulary Quiz</h1>
          <p className="text-xs text-slate-500 mt-1">
            Check your active recall with choice, listening, fill-in-the-blank and typing questions.
          </p>
        </div>

        {step === 'config' && (
          <QuizConfig
            key={String(prefsReady)}
            folders={folders}
            vocabularies={vocabularies}
            isLoading={isLoading}
            message={message}
            history={history}
            weaknessInfo={weaknessInfo}
            resume={snapshot ? { answered: snapshot.answers.length, total: snapshot.questions.length } : null}
            initialPrefs={prefs}
            initialFolderIds={folderIds}
            onResume={handleResume}
            onDiscardResume={() => persistSnapshot(null)}
            onStartQuiz={(options) => void handleStartQuiz(options)}
          />
        )}

        {step === 'session' && (
          <QuizSession
            key={`${isPractice}-${sittingStartedAt}`}
            questions={questions}
            initialAnswers={initialAnswers}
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
            isPractice={isPractice}
            scheduleNote={scheduleNote}
            onRetakeQuiz={() => setStep('config')}
            onRetryWrong={handleRetryWrong}
          />
        )}
      </div>
    </Shell>
  );
}
