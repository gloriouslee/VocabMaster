import React from 'react';
import Link from 'next/link';
import { CalendarCheck } from 'lucide-react';
import { ExamPlan } from '@/lib/examGoal';
import { GOAL_OPTIONS, LIGHT_REVIEW_CARDS } from '@/lib/dailyPlan';

interface ExamBannerProps {
  plan: ExamPlan;
  newWordsLeft: number;
  /** Cards per day the learner currently aims for. */
  dailyGoal: number;
  /** New words per day the learner currently allows (0 = no limit). */
  currentNewPerDay: number;
  onRaiseGoal: (goal: number) => void;
}

/** The smallest offered goal that covers the plan, or the largest one when none does. */
export function goalThatCovers(cardsPerDay: number): number {
  return GOAL_OPTIONS.find((option) => option >= cardsPerDay) ?? GOAL_OPTIONS[GOAL_OPTIONS.length - 1];
}

const plural = (count: number, noun: string) => `${count} ${count === 1 ? noun : `${noun}s`}`;

export function ExamBanner({ plan, newWordsLeft, dailyGoal, currentNewPerDay, onRaiseGoal }: ExamBannerProps) {
  if (plan.isPast) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600 shadow-sm">
        Your exam date has passed. <Link href="/settings" className="font-semibold text-blue-600 hover:underline">Set a new date</Link> in Settings.
      </div>
    );
  }

  const behind = plan.status === 'behind';
  const tight = plan.status === 'tight';
  const limitTooLow = currentNewPerDay > 0 && plan.newPerDayNeeded > currentNewPerDay;
  const goalTooLow = plan.cardsPerDayNeeded > dailyGoal;
  const suggestedGoal = goalThatCovers(plan.cardsPerDayNeeded);
  const headline = plan.daysLeft === 0 ? 'Your exam is today. Good luck!' : `${plural(plan.daysLeft, 'day')} until your exam`;

  const finalPhase = plan.phase === 'final-week' || plan.phase === 'day-before';
  let detail: string;
  if (plan.phase === 'day-before') {
    detail = `Light review only: up to ${LIGHT_REVIEW_CARDS} of your weakest cards, then rest. No new words.`;
  } else if (plan.phase === 'final-week') {
    detail = `Final week: new words are paused and sessions put weak and recently learned cards first. Expect about ${plural(plan.reviewsPerDayNeeded, 'review')} a day${plan.daysLeft > 1 ? '; the day before the exam is a light review only' : ''}.`;
  } else if (newWordsLeft === 0) {
    detail = `You have started every word in your library. About ${plural(plan.reviewsPerDayNeeded, 'review')} a day keeps them on schedule.`;
  } else {
    detail = `${plural(newWordsLeft, 'new word')} to start by ${plan.lastNewWordDate}: about ${plan.newPerDayNeeded} new plus ${plural(plan.reviewsPerDayNeeded, 'review')} a day, ${plan.cardsPerDayNeeded} cards in all.`;
  }
  const statusLine = plan.status === 'unstarted'
    ? `${plural(newWordsLeft, 'word')} still unstudied. Your current plan only covers reviews.`
    : behind
    ? `Behind: you need about ${plural(plan.cardsPerDayNeeded, 'card')} a day${goalTooLow ? `, and your goal is ${dailyGoal}` : ''}${limitTooLow ? `; your new-word limit of ${currentNewPerDay} is too low` : ''}.`
    : tight
      ? `Tight: ${plan.cardsPerDayNeeded} of your ${dailyGoal} cards a day are spoken for.`
      : null;

  const styles = behind || plan.status === 'unstarted'
    ? { card: 'border-amber-200 bg-amber-50', icon: 'bg-amber-100 text-amber-700' }
    : tight
      ? { card: 'border-blue-200 bg-blue-50/60', icon: 'bg-blue-100 text-blue-700' }
      : { card: 'border-blue-100 bg-white', icon: 'bg-blue-100 text-blue-600' };

  return (
    <div className={`flex flex-col gap-2 rounded-2xl border p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between ${styles.card}`}>
      <div className="flex items-center gap-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${styles.icon}`}><CalendarCheck className="h-5 w-5" /></span>
        <div>
          <p className="text-sm font-bold text-slate-900">{headline}</p>
          <p className="text-xs text-slate-600">{detail}</p>
          {statusLine && <p className={`text-xs font-semibold ${behind || plan.status === 'unstarted' ? 'text-amber-800' : 'text-blue-800'}`}>{statusLine}</p>}
        </div>
      </div>
      {plan.status === 'unstarted' ? (
        <Link href="/settings#exam" className="shrink-0 text-sm font-semibold text-amber-900 underline">Review my plan</Link>
      ) : finalPhase && (
        <Link href="/quiz?source=weak" className="shrink-0 text-xs font-bold text-blue-700 hover:underline">Quiz my weak words</Link>
      )}
      {behind && !finalPhase && (
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {goalTooLow && suggestedGoal > dailyGoal && (
            <button type="button" onClick={() => onRaiseGoal(suggestedGoal)} className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700">
              Raise goal to {suggestedGoal}
            </button>
          )}
          <Link href="/settings" className="text-xs font-bold text-amber-800 hover:underline">{limitTooLow ? 'Raise new-word limit' : 'Adjust my plan'}</Link>
        </div>
      )}
    </div>
  );
}
