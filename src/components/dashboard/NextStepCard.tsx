import React from 'react';
import Link from 'next/link';
import { Play, FileSpreadsheet, CalendarRange, HelpCircle, CheckCircle2, Sparkles, Clock, LucideIcon } from 'lucide-react';
import { NextStep } from '@/lib/dailyPlan';
import { ExamPhase, finalWeekQueueOptions } from '@/lib/examGoal';

interface NextStepCardProps {
  step: NextStep;
  reviewsToday: number;
  dailyGoal: number;
  examPhase: ExamPhase;
}

interface Action {
  href: string;
  label: string;
  icon: LucideIcon;
}

interface Content {
  icon: LucideIcon;
  tone: 'blue' | 'amber' | 'emerald';
  headline: string;
  detail: string;
  primary: Action;
  secondary: Action;
}

const plural = (count: number, noun: string) => `${count} ${count === 1 ? noun : `${noun}s`}`;
const importWords: Action = { href: '/import', label: 'Import words', icon: FileSpreadsheet };
const takeQuiz: Action = { href: '/quiz', label: 'Take a quiz', icon: HelpCircle };
const quizWeakWords: Action = { href: '/quiz?source=weak', label: 'Quiz my weak words', icon: HelpCircle };

const isFinalPhase = (phase: ExamPhase) => phase === 'final-week' || phase === 'day-before';

function describe(step: NextStep, reviewsToday: number, dailyGoal: number, examPhase: ExamPhase): Content {
  // ?start=1 skips the scope form and repeats the last session's scope.
  const start: Action = { href: '/study?start=1', label: reviewsToday > 0 ? 'Continue studying' : 'Start today’s session', icon: Play };
  const minutes = `about ${step.minutes} min`;
  const parts = [step.reviews > 0 && `${plural(step.reviews, 'review')}`, step.newCards > 0 && `${plural(step.newCards, 'new word')}`].filter(Boolean).join(' and ');
  const deferred = step.deferredReviews > 0 ? ` ${step.deferredReviews} more stay due for your next session.` : '';

  // The day before the exam (and exam day) is one short pass over the weakest cards, nothing more.
  if (examPhase === 'day-before' && step.kind !== 'spread-backlog' && step.cards > 0) {
    return {
      icon: Clock,
      tone: 'blue',
      headline: `Light review: ${plural(step.cards, 'card')}`,
      detail: `Your exam is almost here. One short pass over your weakest and most recent cards (${minutes}), then rest.${step.deferredReviews > 0 ? ' The rest can wait.' : ''}`,
      primary: { ...start, label: 'Start light review' },
      secondary: quizWeakWords,
    };
  }
  // In the final week nothing new is started: sessions are reviews only, weak and recent cards first.
  if (examPhase === 'final-week' && step.kind === 'review-due') {
    return {
      icon: Clock,
      tone: 'blue',
      headline: `Review ${plural(step.reviews, 'card')} due now`,
      detail: `Final week: no new words. ${parts.charAt(0).toUpperCase() + parts.slice(1)}, ${minutes}, with your weakest and most recently learned cards first.${deferred}`,
      primary: start,
      secondary: quizWeakWords,
    };
  }

  switch (step.kind) {
    case 'spread-backlog':
      return {
        icon: CalendarRange,
        tone: 'amber',
        headline: `${plural(step.reviews + step.deferredReviews, 'review')} are waiting`,
        detail: `A big backlog is discouraging. Start with the ${step.reviews} most at risk (${minutes}), or spread the rest over the next week.`,
        primary: { ...start, label: `Start with ${plural(step.reviews, 'card')}` },
        secondary: { href: '/study', label: 'Spread my backlog', icon: CalendarRange },
      };
    case 'goal-met-practice':
      return {
        icon: CheckCircle2,
        tone: 'emerald',
        headline: `Goal reached: ${reviewsToday} of ${dailyGoal} cards today`,
        detail: `Extra practice is optional. ${parts.charAt(0).toUpperCase() + parts.slice(1)} ${step.cards === 1 ? 'is' : 'are'} ready if you want more (${minutes}).${deferred}`,
        primary: { ...start, label: 'Keep going' },
        secondary: takeQuiz,
      };
    case 'all-done':
      return {
        icon: CheckCircle2,
        tone: 'emerald',
        headline: reviewsToday > 0 ? 'All done for today' : 'Nothing to do right now',
        detail: isFinalPhase(examPhase)
          ? 'Nothing is due. New words stay paused until your exam; a short quiz on your weak words is the best use of spare minutes.'
          : 'Nothing is due and no new words are waiting. Come back tomorrow, add words, or practice ahead from the study screen.',
        primary: isFinalPhase(examPhase) ? quizWeakWords : importWords,
        secondary: { href: '/study', label: 'Practice ahead', icon: Play },
      };
    case 'learn-new':
      return {
        icon: Sparkles,
        tone: 'blue',
        headline: `Learn ${plural(step.newCards, 'new word')}`,
        detail: `Nothing is due yet, so today is for new words (${minutes}). They come back on the days the app schedules.`,
        primary: start,
        secondary: importWords,
      };
    default:
      return {
        icon: Clock,
        tone: 'blue',
        headline: `Review ${plural(step.reviews, 'card')} due now`,
        detail: `${parts.charAt(0).toUpperCase() + parts.slice(1)}, ${minutes}. Cards most at risk of being forgotten come first.${deferred}`,
        primary: start,
        secondary: importWords,
      };
  }
}

const tones = {
  blue: { card: 'border-blue-100 bg-white', icon: 'bg-blue-600 text-white', primary: 'bg-blue-600 hover:bg-blue-700 shadow-blue-500/20' },
  amber: { card: 'border-amber-200 bg-amber-50', icon: 'bg-amber-500 text-white', primary: 'bg-amber-600 hover:bg-amber-700 shadow-amber-500/20' },
  emerald: { card: 'border-emerald-100 bg-emerald-50/60', icon: 'bg-emerald-600 text-white', primary: 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/20' },
};

/** The dashboard's opening card: one clear next step and the button that starts it. */
export function NextStepCard({ step, reviewsToday, dailyGoal, examPhase }: NextStepCardProps) {
  const content = describe(step, reviewsToday, dailyGoal, examPhase);
  const tone = tones[content.tone];
  // Copy that already explains the final-week plan does not get the queue note a second time.
  const explainsPlan = content.primary === quizWeakWords || content.secondary === quizWeakWords;
  const examNote = explainsPlan ? null : finalWeekQueueOptions(examPhase).note;
  const Icon = content.icon;
  const PrimaryIcon = content.primary.icon;
  const SecondaryIcon = content.secondary.icon;

  return (
    <section aria-label="Next step" className={`flex flex-col gap-4 rounded-2xl border p-5 shadow-sm md:flex-row md:items-center md:justify-between ${tone.card}`}>
      <div className="flex items-start gap-4">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm ${tone.icon}`}><Icon className="h-5 w-5" /></span>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Next step</p>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">{content.headline}</h1>
          <p className="mt-1 text-sm text-slate-600">{content.detail}</p>
          {examNote && <p className="mt-1 text-xs font-semibold text-amber-700">{examNote}</p>}
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
        <Link href={content.primary.href} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-bold text-white shadow-md transition-colors ${tone.primary}`}>
          <PrimaryIcon className={`h-4 w-4 ${PrimaryIcon === Play ? 'fill-current' : ''}`} />
          <span>{content.primary.label}</span>
        </Link>
        <Link href={content.secondary.href} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50">
          <SecondaryIcon className="h-4 w-4 text-slate-500" />
          <span>{content.secondary.label}</span>
        </Link>
      </div>
    </section>
  );
}
