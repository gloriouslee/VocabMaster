'use client';

import { useMessage } from '@/components/Appearance';
import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, XCircle, AlertCircle, RotateCcw, Layers, TrendingUp, TrendingDown } from 'lucide-react';
import Link from 'next/link';
import { Folder } from '@/types';
import { QuizAnswer, TYPE_LABELS } from '@/lib/quizBuilder';
import { LearningRewards } from '@/components/common/LearningRewards';
import { quizCombo } from '@/lib/rewards';

interface QuizSummaryProps {
  userAnswers: QuizAnswer[];
  folders: Folder[];
  /** Score of the previous saved quiz, if any. */
  previousScore: number | null;
  elapsedMs: number;
  /** True for a retry round of missed questions, which is not saved as a new result. */
  isPractice: boolean;
  scheduleNote: string | null;
  onRetakeQuiz: () => void;
  onRetryWrong: () => void;
}

export function QuizSummary({ userAnswers, folders, previousScore, elapsedMs, isPractice, scheduleNote, onRetakeQuiz, onRetryWrong }: QuizSummaryProps) {
  const ui = useMessage();
  const scored = useMemo(() => userAnswers.filter(answer => !answer.flagged), [userAnswers]);
  const flagged = userAnswers.filter(answer => answer.flagged);
  const total = scored.length;
  const correctCount = scored.filter((a) => a.isCorrect).length;
  const missed = scored.filter(answer => !answer.isCorrect);
  const wrongCount = missed.length;
  const [card, setCard] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const bestCombo = quizCombo(scored).best;
  const unaided = scored.filter(answer => answer.isCorrect && !answer.hinted).length;
  const scorePercent = total > 0 ? Math.round((correctCount / total) * 100) : 0;
  const minutes = Math.max(1, Math.round(elapsedMs / 60000));
  const delta = previousScore === null ? null : scorePercent - previousScore;

  useEffect(() => {
    if (!total || unaided / total < 0.7 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // The confetti library is only downloaded for a good score, keeping it out of the quiz bundle.
    let cancelled = false;
    void import('canvas-confetti')
      .then(({ default: confetti }) => {
        if (!cancelled) confetti({ particleCount: 100, spread: 80, origin: { y: 0.6 } });
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [total, unaided]);

  const byTopic = useMemo(() => {
    const names = new Map(folders.map((folder) => [folder.id, folder.name]));
    const groups = new Map<string, { name: string; total: number; correct: number }>();
    for (const answer of scored) {
      const key = answer.question.vocab.folderId || 'none';
      const name = (answer.question.vocab.folderId && names.get(answer.question.vocab.folderId)) || ui("Uncategorized");
      const group = groups.get(key) || { name, total: 0, correct: 0 };
      group.total += 1;
      if (answer.isCorrect) group.correct += 1;
      groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => a.correct / a.total - b.correct / b.total);
  }, [scored, folders, ui]);

  // Keep these cards local so a learner's active Study session is never replaced.
  if (card !== null && missed[card]) {
    const { vocab } = missed[card].question;
    const last = card === missed.length - 1;
    return (
      <section className="mx-auto max-w-lg space-y-5 rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm">
        <h2 className="text-lg font-bold">{ui("Missed words ·")} {card + 1} {ui("of")} {missed.length}</h2>
        <p className="text-sm text-slate-600">{ui("Extra practice · No changes to XP or review dates")}</p>
        <div aria-live="polite" className="grid min-h-48 content-center gap-3 rounded-xl bg-blue-50 p-5 [overflow-wrap:anywhere]">
          <p className="text-2xl font-bold">{vocab.word}</p>
          {revealed && <>
            <p className="text-lg font-semibold text-blue-800">{vocab.meaning}</p>
            {vocab.example && <p className="text-sm text-slate-700">{vocab.example}</p>}
          </>}
        </div>
        <button type="button" className="study-primary w-full" onClick={() => {
          if (!revealed) return setRevealed(true);
          setRevealed(false);
          setCard(last ? null : card + 1);
        }}>{!revealed ? ui("Show meaning") : last ? ui("Finish practice") : ui("Next card")}</button>
        <button type="button" className="study-secondary w-full" onClick={() => setCard(null)}>{ui("Back to results")}</button>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-sm sm:p-7">
        <div
          className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full text-3xl font-extrabold shadow-inner ${
            scorePercent >= 80 ? 'bg-emerald-100 text-emerald-600' : scorePercent >= 60 ? 'bg-amber-100 text-amber-600' : 'bg-rose-100 text-rose-600'
          }`}
        >
          {total ? scorePercent + '%' : '—'}
        </div>

        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">{isPractice ? ui("Retry round complete") : ui("Quiz completed!")}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {!total ? ui("All questions were excluded.") : unaided < correctCount
              ? ui("{0} correct without hints · {1} correct with hints", unaided, correctCount - unaided)
              : scorePercent >= 80
              ? ui("Outstanding! You have strong recall of these words.")
              : scorePercent >= 60
                ? ui("Good effort. Review the missed words below to lock them in.")
                : ui("Keep going. Reviewing mistakes is how long-term recall is built.")}
          </p>
          {delta !== null && !isPractice && (
            <p className={`mt-2 inline-flex items-center gap-1 text-xs font-bold ${delta >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
              {delta >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
              {delta === 0 ? ui("Same as your last quiz") : ui("{0}{1} points vs your last quiz ({2}%)", delta > 0 ? '+' : '', delta, previousScore)}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-4">
          <div className="rounded-2xl border border-blue-200 bg-blue-50 p-3" title={ui("Consecutive correct answers without hints")}><span className="block text-[11px] font-bold uppercase text-blue-700">{ui("Best combo")}</span><span className="text-xl font-extrabold text-blue-900">{bestCombo}</span></div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3"><span className="block text-[11px] font-bold uppercase text-emerald-700">{ui("Correct")}</span><span className="text-xl font-extrabold text-emerald-900">{correctCount}</span></div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3"><span className="block text-[11px] font-bold uppercase text-rose-700">{ui("Wrong")}</span><span className="text-xl font-extrabold text-rose-900">{wrongCount}</span></div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3"><span className="block text-[11px] font-bold uppercase text-slate-500">{ui("Time")}</span><span className="text-xl font-extrabold text-slate-900">{minutes} {ui("m")}</span></div>
        </div>

        {scheduleNote && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{scheduleNote}</p>}
        {!isPractice && total > 0 && <LearningRewards />}

        <div className="flex flex-col items-stretch gap-3 pt-2 sm:flex-row">
          <button type="button" onClick={onRetakeQuiz} className="flex-1 rounded-2xl bg-slate-100 py-3 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-200">
            {ui("New quiz")}
          </button>
          {wrongCount > 0 && (
            <>
              <button type="button" onClick={onRetryWrong} title={ui("Missed words come back in a harder format with new options")} className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3 text-xs font-bold text-white shadow-sm transition-colors hover:bg-blue-700">
                <RotateCcw className="h-4 w-4" /> {ui("Retry")} {wrongCount} {ui("missed")}
              </button>
              <button type="button" onClick={() => { setRevealed(false); setCard(0); }} className="study-secondary flex-1">
                <Layers className="h-4 w-4" /> {ui("Review missed cards")}
              </button>
            </>
          )}
        </div>
        {wrongCount > 0 && (
          <Link href="/weak-words?subject=vocabulary" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800">
            <AlertCircle className="h-3.5 w-3.5" /> {ui("See all my weak words")}
          </Link>
        )}
      </div>

      {flagged.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm">
          <h3 className="font-bold">{ui("Flagged for review ·")} {flagged.length} {ui("excluded")}</h3>
          <p>{ui("Check the word or its example in your library.")}</p>
          {flagged.map(({ question }) => (
            <Link key={question.id} className="inline-flex min-h-11 items-center pr-4 font-semibold text-blue-800 underline"
              href={'/library?q=' + encodeURIComponent(question.vocab.word)}>{question.vocab.word}</Link>
          ))}
        </section>
      )}

      {total > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">
          <h3 className="mb-2 font-bold">{ui("Accuracy by question type")}</h3>
          {Array.from(new Set(scored.map(a => a.question.type))).map(type => {
            const group = scored.filter(a => a.question.type === type);
            const independent = group.filter(a => !a.hinted);
            return <p key={type} className="flex flex-wrap justify-between gap-2 py-1">
              <span>{ui(TYPE_LABELS[type])}</span>
              <span>{independent.length ? independent.filter(a => a.isCorrect).length + '/' + independent.length : '—'} {ui("unaided ·")} {group.length - independent.length} {ui("with hints")}</span>
            </p>;
          })}
        </section>
      )}

      {byTopic.length > 1 && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h3 className="border-b border-slate-100 pb-3 text-sm font-bold text-slate-900">{ui("Accuracy by topic")} <span className="ml-1 font-normal text-slate-500">{ui("(small samples are only a hint)")}</span></h3>
          <ul className="space-y-2">
            {byTopic.map((group) => {
              const percent = Math.round((group.correct / group.total) * 100);
              return (
                <li key={group.name} className="flex items-center gap-3 text-xs text-slate-600">
                  <span className="w-32 shrink-0 truncate font-medium text-slate-800" title={group.name}>{group.name}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <span className={`block h-2 rounded-full ${group.total < 3 ? 'bg-slate-400' : percent >= 80 ? 'bg-emerald-500' : percent >= 60 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${percent}%` }} />
                  </span>
                  <span className="w-24 shrink-0 text-right font-semibold">{group.correct}/{group.total} · {percent}%</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="border-b border-slate-100 pb-3 text-sm font-bold text-slate-900">{ui("Question breakdown")}</h3>
        <div className="space-y-3">
          {scored.map((answer, index) => (
            <div key={answer.question.id} className={`space-y-1 rounded-2xl border p-4 text-xs ${answer.isCorrect ? 'border-emerald-200 bg-emerald-50/50' : 'border-rose-200 bg-rose-50/50'}`}>
              <div className="flex items-center justify-between gap-3">
                <span className="font-bold text-slate-900">#{index + 1}. {answer.question.vocab.word} <span className="font-normal text-slate-500">· {ui(TYPE_LABELS[answer.question.type])}</span></span>
                {answer.isCorrect ? (
                  <span className="inline-flex shrink-0 items-center gap-1 font-bold text-emerald-700"><CheckCircle2 className="h-4 w-4" /> {ui("Correct")}</span>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1 font-bold text-rose-700"><XCircle className="h-4 w-4" /> {ui("Incorrect")}</span>
                )}
              </div>
              <div className="space-y-0.5 pt-1 text-slate-600">
                <p>{ui("Meaning:")} {answer.question.vocab.meaning}</p>
                <p>{ui("Your answer:")} <strong className={answer.isCorrect ? 'text-emerald-800' : 'text-rose-800'}>{answer.selectedAnswer}</strong></p>
                {!answer.isCorrect && <p>{ui("Correct answer:")} <strong className="text-emerald-800">{answer.question.correctAnswer}</strong></p>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
