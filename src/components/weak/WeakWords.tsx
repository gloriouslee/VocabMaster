'use client';

import { useMessage } from '@/components/Appearance';
import { PageHeader } from '@/components/layout/PageHeader';
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, HelpCircle, Layers, PauseCircle, Pencil, PlayCircle } from 'lucide-react';
import { Folder, MistakeLog, Vocabulary, WeakWordStats } from '@/types';
import { WEAK_THRESHOLD, TYPE_LABELS, QuizQuestionType, WeaknessInfo, effectiveLapses, weaknessScore } from '@/lib/quizBuilder';

interface WeakWordsProps {
  vocabularies: Vocabulary[];
  folders: Folder[];
  mistakes: MistakeLog[];
  /** From `StorageService.getWeakWordStats()`: only words with a recent lapse or an open mistake. */
  stats: Map<string, WeakWordStats>;
  onPracticeQuiz: (wordCount: number) => void;
  onResolveLegacy: (id: string) => void;
  onEditWord: (word: Vocabulary) => void;
  /** Puts a paused word back into the study queues; resolves once the server confirmed it. */
  onResumeWord: (word: Vocabulary) => Promise<void>;
}

const PAGE_SIZE = 30;

function nextReviewLabel(word: Vocabulary): string {
  if (word.status === 'new') return 'Not studied yet';
  const days = Math.ceil((new Date(word.nextReviewAt).getTime() - Date.now()) / 86_400_000);
  if (days <= 0) return 'Due now';
  return days === 1 ? 'Review in 1 day' : `Review in ${days} days`;
}

const plural = (count: number, noun: string) => `${count} ${count === 1 ? noun : `${noun}s`}`;

/** "2 lapses in 60 days · 1 quiz miss": the signals behind a word's place on the list. */
export function weakWordSummary(stats: WeakWordStats | undefined, word: Vocabulary): string {
  const parts: string[] = [];
  if (stats && stats.recentLapses > 0) {
    const forgiven = Math.min(stats.recentLapses, stats.goodStreakSinceLapse);
    parts.push(`${plural(stats.recentLapses, 'lapse')} in 60 days${forgiven > 0 ? ` (${forgiven} made up since)` : ''}`);
  }
  if (stats && stats.openMistakes > 0) parts.push(`${stats.openMistakes} quiz ${stats.openMistakes === 1 ? 'miss' : 'misses'}`);
  if (word.easeFactor < 2.25) parts.push('hard for you');
  return parts.join(' · ');
}

export function WeakWords({ vocabularies, folders, mistakes, stats, onPracticeQuiz, onResolveLegacy, onEditWord, onResumeWord }: WeakWordsProps) {
  const ui = useMessage();
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [resuming, setResuming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const folderNames = useMemo(() => new Map(folders.map((folder) => [folder.id, folder.name])), [folders]);

  const rows = useMemo(() => {
    const lastWrong = new Map<string, MistakeLog>();
    for (const log of mistakes) {
      if (log.resolved || !log.vocabularyId || lastWrong.has(log.vocabularyId)) continue;
      lastWrong.set(log.vocabularyId, log);
    }
    const info: WeaknessInfo = stats;
    return vocabularies
      .filter((word) => !word.suspendedAt)
      .map((word) => ({ word, score: weaknessScore(word, info), stats: stats.get(word.id), lastWrong: lastWrong.get(word.id), topic: word.folderId ? folderNames.get(word.folderId) : undefined }))
      .filter((row) => row.score > WEAK_THRESHOLD)
      .sort((a, b) => b.score - a.score);
  }, [vocabularies, folderNames, mistakes, stats]);

  // Leeches the learner (or the lapse limit) paused; they stay out of every queue until resumed.
  const paused = useMemo(
    () => vocabularies.filter((word) => word.suspendedAt).sort((a, b) => b.lapses - a.lapses || a.word.localeCompare(b.word)),
    [vocabularies],
  );

  const handleResume = async (word: Vocabulary) => {
    setResuming(word.id);
    setError(null);
    try {
      await onResumeWord(word);
    } catch (resumeError) {
      setError(resumeError instanceof Error ? ui(resumeError.message) : ui("Unable to resume this word."));
    } finally {
      setResuming(null);
    }
  };

  const shown = rows.slice(0, visible);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader icon={AlertCircle} title={ui("Weak words")} illustrated
        description={rows.length ? ui("{0} {1} to revisit, starting with the ones you miss most often.", rows.length, rows.length === 1 ? 'word' : 'words') : ui("Review mistakes from flashcards and quizzes here.")}>
        {rows.length > 0 && (
          <>
            <button type="button" onClick={() => onPracticeQuiz(rows.length)} className="study-primary">
              <HelpCircle size={17} /> {ui("Quiz these words")}
            </button>
            <Link href="/study" className="study-secondary"><Layers size={17} /> {ui("Learn & Practice")}</Link>
          </>
        )}
      </PageHeader>
      {rows.length > 0 && (
        <details className="text-sm text-slate-600">
          <summary className="cursor-pointer py-2 font-semibold text-blue-700">{ui("How does this list work?")}</summary>
          <p className="max-w-2xl leading-6">{ui("We count forgotten flashcards from the last 60 days and unresolved quiz mistakes. Each Good rating offsets one lapse. Retry the same question type without a hint to clear a quiz mistake. Older mistakes without a recorded type need a manual review.")}</p>
        </details>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        {rows.length === 0 ? (
          <div className="space-y-3 px-4 py-10 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
            <p className="text-sm font-semibold text-slate-700">{ui("No weak words right now")}</p>
            <p className="mx-auto max-w-sm text-xs text-slate-500">{ui("Words show up here after you forget them in flashcards or miss them in a quiz.")}</p>
            <Link href="/quiz" className="study-primary">{ui("Take a quiz")}</Link>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map(({ word, stats: wordStats, lastWrong, topic }) => {
              const lapses = effectiveLapses(wordStats);
              const misses = wordStats?.openMistakes || 0;
              const overdue = (lapses > 0 || misses > 0) && word.status !== 'new' && new Date(word.nextReviewAt).getTime() <= Date.now();
              return (
                <li key={word.id} className="flex flex-col justify-between gap-3 p-5 transition-colors hover:bg-slate-50/80 md:flex-row md:items-center">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-words text-base font-bold text-slate-900">{word.word}</span>
                      <span className="text-xs text-slate-400">→</span>
                      <span className="rounded-md border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">{word.meaning}</span>
                    </div>
                    <p className="text-xs font-semibold text-slate-600">{ui(weakWordSummary(wordStats, word))}</p>
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                      {lapses > 0 && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">{lapses} {ui(lapses === 1 ? 'lapse' : 'lapses')} {ui("still counting")}</span>}
                      {misses > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">{ui("Missed in quizzes")}</span>}
                      {overdue && <span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-700">{ui("Overdue")}</span>}
                    </div>
                    {lastWrong && (
                      <div className="text-xs text-slate-600 [overflow-wrap:anywhere]">
                        <p>{ui("Last answer ·")} <span className="font-semibold text-rose-700">{lastWrong.userAnswer}</span></p>
                        {!lastWrong.questionType && (
                          <button className="min-h-11 text-sm font-semibold text-blue-700 underline" onClick={() => onResolveLegacy(lastWrong.id)}>
                            {ui("Mark this older mistake as reviewed")}
                          </button>
                        )}
                        {lastWrong.questionType && Object.hasOwn(TYPE_LABELS, lastWrong.questionType) && (
                          <Link className="inline-flex min-h-11 items-center font-semibold text-blue-700 underline"
                            href={`/quiz?ids=${word.id}&format=${encodeURIComponent(lastWrong.questionType)}`}>
                            {ui("Retry")} {ui(TYPE_LABELS[lastWrong.questionType as QuizQuestionType])} {ui("· no schedule changes")}
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs text-slate-500 md:flex-col md:items-end md:gap-1 md:text-right">
                    <div>
                      {topic && <p className="font-medium text-slate-700">{topic}</p>}
                      <p>{ui(nextReviewLabel(word))}</p>
                    </div>
                    <button type="button" onClick={() => onEditWord(word)} className="tap-target inline-flex items-center gap-1 rounded-lg px-2 font-semibold text-slate-600 hover:bg-slate-100 hover:text-blue-600">
                      <Pencil className="h-3.5 w-3.5" /> {ui("Edit")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {rows.length > visible && (
          <button type="button" onClick={() => setVisible((value) => value + PAGE_SIZE)} className="w-full border-t border-slate-100 py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50">
            {ui("Show more (")}{rows.length - visible} {ui("left)")}
          </button>
        )}
      </div>

      {paused.length > 0 && (
        <section aria-label={ui("Paused words")} className="overflow-hidden rounded-2xl border border-amber-200/80 bg-white shadow-sm">
          <div className="flex items-start gap-3 border-b border-amber-100 bg-amber-50/60 p-5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><PauseCircle className="h-5 w-5" /></span>
            <div>
              <h2 className="text-base font-bold text-slate-900">{paused.length} {ui(paused.length === 1 ? 'paused word' : 'paused words')}</h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {ui("These words kept coming back as Forgot, so they were paused (a \"leech\"). Showing them again and again rarely helps; what does is changing the card: add a note, a sentence of your own or a collocation, then resume. Paused words stay out of study sessions and due counts until you resume them.")}
              </p>
            </div>
          </div>
          {error && <p role="alert" className="border-b border-rose-100 bg-rose-50 px-5 py-2 text-xs text-rose-700">{ui(error)}</p>}
          <ul className="divide-y divide-slate-100">
            {paused.map((word) => (
              <li key={word.id} className="flex flex-col justify-between gap-3 p-5 md:flex-row md:items-center">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-extrabold text-slate-900">{word.word}</span>
                    <span className="text-xs text-slate-400">→</span>
                    <span className="rounded-md border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">{word.meaning}</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {ui("Forgot")} {word.lapses}{ui("× in flashcards · paused")} {new Date(word.suspendedAt as string).toLocaleDateString()}
                    {word.folderId && folderNames.get(word.folderId) ? ` · ${folderNames.get(word.folderId)}` : ''}
                  </p>
                  {word.notes && <p className="text-xs italic text-slate-600">“{word.notes}”</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={() => onEditWord(word)} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50">
                    <Pencil className="h-3.5 w-3.5" /> {ui("Edit")}
                  </button>
                  <button type="button" onClick={() => void handleResume(word)} disabled={resuming === word.id} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                    <PlayCircle className="h-3.5 w-3.5" /> {resuming === word.id ? ui("Resuming…") : ui('Resume')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
