'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, HelpCircle, Layers, PauseCircle, Pencil, PlayCircle } from 'lucide-react';
import { Folder, MistakeLog, Vocabulary, WeakWordStats } from '@/types';
import { WEAK_THRESHOLD, WeaknessInfo, effectiveLapses, weaknessScore } from '@/lib/quizBuilder';

interface WeakWordsProps {
  vocabularies: Vocabulary[];
  folders: Folder[];
  mistakes: MistakeLog[];
  /** From `StorageService.getWeakWordStats()`: only words with a recent lapse or an open mistake. */
  stats: Map<string, WeakWordStats>;
  onPracticeQuiz: (wordCount: number) => void;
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

export function WeakWords({ vocabularies, folders, mistakes, stats, onPracticeQuiz, onEditWord, onResumeWord }: WeakWordsProps) {
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [resuming, setResuming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const folderNames = useMemo(() => new Map(folders.map((folder) => [folder.id, folder.name])), [folders]);

  const rows = useMemo(() => {
    const lastWrong = new Map<string, string>();
    for (const log of mistakes) {
      if (log.resolved || !log.vocabularyId || lastWrong.has(log.vocabularyId)) continue;
      lastWrong.set(log.vocabularyId, log.userAnswer);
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
      setError(resumeError instanceof Error ? resumeError.message : 'Unable to resume this word.');
    } finally {
      setResuming(null);
    }
  };

  const shown = rows.slice(0, visible);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm md:flex-row md:items-center">
        <div className="flex items-center space-x-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 shadow-inner">
            <AlertCircle className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">{rows.length} weak {rows.length === 1 ? 'word' : 'words'}</h2>
            <p className="mt-0.5 max-w-md text-xs text-slate-500">
              Words you forgot in flashcards in the last 60 days or missed in a quiz, ranked automatically. Each Good answer since the last slip makes up for one lapse, and a correct quiz answer or a Good flashcard clears a quiz miss.
            </p>
          </div>
        </div>
        {rows.length > 0 && (
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <button type="button" onClick={() => onPracticeQuiz(rows.length)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700">
              <HelpCircle className="h-4 w-4" /> Quiz me on these
            </button>
            <Link href="/study" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <Layers className="h-4 w-4" /> Review flashcards
            </Link>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        {rows.length === 0 ? (
          <div className="space-y-2 p-12 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
            <p className="text-sm font-semibold text-slate-700">No weak words right now</p>
            <p className="mx-auto max-w-sm text-xs text-slate-500">Words show up here after you forget them in flashcards or miss them in a quiz.</p>
            <Link href="/quiz" className="inline-block pt-2 text-xs font-semibold text-indigo-600 hover:underline">Take a quiz</Link>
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
                      <span className="text-base font-extrabold text-slate-900">{word.word}</span>
                      <span className="text-xs text-slate-400">→</span>
                      <span className="rounded-md border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">{word.meaning}</span>
                    </div>
                    <p className="text-xs font-semibold text-slate-600">{weakWordSummary(wordStats, word)}</p>
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                      {lapses > 0 && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">{plural(lapses, 'lapse')} still counting</span>}
                      {misses > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">Missed in quizzes</span>}
                      {overdue && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700">Overdue</span>}
                    </div>
                    {lastWrong && <p className="text-xs text-slate-500">Last wrong answer: <span className="font-semibold text-rose-600">{lastWrong}</span></p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs text-slate-500 md:flex-col md:items-end md:gap-1 md:text-right">
                    <div>
                      {topic && <p className="font-medium text-slate-700">{topic}</p>}
                      <p>{nextReviewLabel(word)}</p>
                    </div>
                    <button type="button" onClick={() => onEditWord(word)} className="tap-target inline-flex items-center gap-1 rounded-lg px-2 font-semibold text-slate-600 hover:bg-slate-100 hover:text-indigo-600">
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {rows.length > visible && (
          <button type="button" onClick={() => setVisible((value) => value + PAGE_SIZE)} className="w-full border-t border-slate-100 py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50">
            Show more ({rows.length - visible} left)
          </button>
        )}
      </div>

      {paused.length > 0 && (
        <section aria-label="Paused words" className="overflow-hidden rounded-2xl border border-amber-200/80 bg-white shadow-sm">
          <div className="flex items-start gap-3 border-b border-amber-100 bg-amber-50/60 p-5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><PauseCircle className="h-5 w-5" /></span>
            <div>
              <h2 className="text-base font-bold text-slate-900">{plural(paused.length, 'paused word')}</h2>
              <p className="mt-0.5 text-xs text-slate-600">
                These words kept coming back as Forgot, so they were paused (a &quot;leech&quot;). Showing them again and again rarely helps; what does is changing the card: add a note, a sentence of your own or a collocation, then resume. Paused words stay out of study sessions and due counts until you resume them.
              </p>
            </div>
          </div>
          {error && <p role="alert" className="border-b border-rose-100 bg-rose-50 px-5 py-2 text-xs text-rose-700">{error}</p>}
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
                    Forgot {word.lapses}× in flashcards · paused {new Date(word.suspendedAt as string).toLocaleDateString()}
                    {word.folderId && folderNames.get(word.folderId) ? ` · ${folderNames.get(word.folderId)}` : ''}
                  </p>
                  {word.notes && <p className="text-xs italic text-slate-600">“{word.notes}”</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={() => onEditWord(word)} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50">
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button type="button" onClick={() => void handleResume(word)} disabled={resuming === word.id} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                    <PlayCircle className="h-3.5 w-3.5" /> {resuming === word.id ? 'Resuming…' : 'Resume'}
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
