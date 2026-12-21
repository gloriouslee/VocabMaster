import { DashboardWord, Vocabulary } from '@/types';
import { persistSetting } from './settings';
import { SchedulingState, scheduleReview } from './spacedRepetition';

const KEY = 'vocabmaster.examGoal' as const;
const DAY_MS = 86_400_000;

export interface ExamGoal {
  /** Exam date as YYYY-MM-DD in the learner's local time. */
  date: string;
}

export function loadExamGoal(): ExamGoal | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) || 'null');
    return saved && typeof saved.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(saved.date) ? { date: saved.date } : null;
  } catch {
    return null;
  }
}

export function saveExamGoal(goal: ExamGoal | null): void {
  persistSetting(KEY, JSON.stringify(goal));
}

/**
 * Where the learner is relative to the exam: the last seven days are for
 * consolidating (no new words), the day before (and exam day) for a light review only.
 */
export type ExamPhase = 'normal' | 'final-week' | 'day-before' | 'past';

/** Days before the exam during which no new words are started. */
export const FINAL_WEEK_DAYS = 7;

export type ExamStatus = 'on-track' | 'tight' | 'behind' | 'unstarted';

export interface ExamPlan {
  daysLeft: number;
  phase: ExamPhase;
  isPast: boolean;
  /** New words per day needed to start every remaining new word before the final week. */
  newPerDayNeeded: number;
  /** Reviews per day the schedule will ask for between now and the exam, assuming every answer is Good. */
  reviewsPerDayNeeded: number;
  /** `newPerDayNeeded + reviewsPerDayNeeded`: what the daily goal has to cover. */
  cardsPerDayNeeded: number;
  /** Last local day (YYYY-MM-DD) on which a new word should still be started; null once the final week has begun. */
  lastNewWordDate: string | null;
  status: ExamStatus;
}

export interface ExamPlanPrefs {
  dailyGoal: number;
  /** New words per day the learner allows (0 = no limit). */
  newPerDay: number;
}

/** Whole local calendar days from `now` until the exam date (0 = exam is today). */
export function daysUntil(date: string, now = new Date()): number {
  const [year, month, day] = date.split('-').map(Number);
  const exam = new Date(year, month - 1, day).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((exam - today) / DAY_MS);
}

/** Phase for a known number of days left (null = no exam date). */
export function examPhaseForDays(daysLeft: number | null): ExamPhase {
  if (daysLeft === null) return 'normal';
  if (daysLeft < 0) return 'past';
  if (daysLeft <= 1) return 'day-before';
  if (daysLeft <= FINAL_WEEK_DAYS) return 'final-week';
  return 'normal';
}

export function examPhase(goal: ExamGoal | null, today = new Date()): ExamPhase {
  return examPhaseForDays(goal ? daysUntil(goal.date, today) : null);
}

export interface FinalWeekQueueOptions {
  /** No new cards are introduced. */
  lockNewWords: boolean;
  /** Weak and recently learned cards go to the front of the queue (see `finalWeekPriority`). */
  prioritiseWeakAndRecent: boolean;
  /** Cap on cards in the session, or null for the learner's usual limits. */
  maxCards: number | null;
  /** Short explanation for the start screen, or null when nothing changes. */
  note: string | null;
}

/** How the study queue should change in each exam phase; the study page applies it on top of the learner's scope. */
export function finalWeekQueueOptions(phase: ExamPhase): FinalWeekQueueOptions {
  switch (phase) {
    case 'final-week':
      return {
        lockNewWords: true,
        prioritiseWeakAndRecent: true,
        maxCards: null,
        note: 'Final week before your exam: no new words. Weak and recently learned cards come first.',
      };
    case 'day-before':
      return {
        lockNewWords: true,
        prioritiseWeakAndRecent: true,
        maxCards: 20,
        note: 'Your exam is almost here. A light review of your weakest cards, then rest.',
      };
    default:
      return { lockNewWords: false, prioritiseWeakAndRecent: false, maxCards: null, note: null };
  }
}

const WEAK_EASE = 2.3;
const RECENT_DAYS = 14;

/**
 * Sort key for the final week: higher comes first. Lapsed or low-ease cards are
 * the ones most likely to fail on the day; recently learned cards are the ones
 * that have not had enough repetitions yet. Everything else keeps its risk order.
 */
export function finalWeekPriority(word: Vocabulary, lapses = 0, now = Date.now()): number {
  if (word.status === 'new') return 0;
  const weak = lapses > 0 || (word.easeFactor || 2.5) < WEAK_EASE;
  const learnedAt = word.lastReviewedAt ? new Date(word.lastReviewedAt).getTime() : new Date(word.createdAt).getTime();
  const recent = (word.intervalDays || 0) <= RECENT_DAYS || now - learnedAt <= RECENT_DAYS * DAY_MS;
  return (weak ? 2 : 0) + (recent ? 1 : 0);
}

const localDayOffset = (iso: string, now: Date) => {
  const date = new Date(iso);
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((day - today) / DAY_MS);
};

/**
 * Counts the reviews a card will ask for on days [firstDay, horizon) when every
 * answer is Good and the card is reviewed on its due day. A learning-step card
 * (Good leaves it at interval 0) graduates to one day after the same-session repeat.
 */
function reviewsBeforeHorizon(state: SchedulingState, firstDay: number, horizon: number): number {
  let day = Math.max(0, firstDay);
  let current = state;
  let count = 0;
  while (day < horizon) {
    count += 1;
    const next = scheduleReview(current, 'good');
    current = next.intervalDays > 0 ? next : { intervalDays: 1, repetitions: 1, easeFactor: next.easeFactor };
    day += current.intervalDays;
  }
  return count;
}

function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Plans the days until the exam: how many new words to start per day so none
 * are left when the final week begins, and how many reviews the schedule will
 * ask for on top (new words started along the way are simulated too).
 */
export function planForExam(date: string, words: DashboardWord[], prefs: ExamPlanPrefs, now = new Date()): ExamPlan {
  const daysLeft = daysUntil(date, now);
  const phase = examPhaseForDays(daysLeft);
  const newWordsLeft = words.filter((word) => word.status === 'new' && !word.suspendedAt).length;
  if (phase === 'past') {
    return { daysLeft, phase, isPast: true, newPerDayNeeded: 0, reviewsPerDayNeeded: 0, cardsPerDayNeeded: 0, lastNewWordDate: null, status: 'on-track' };
  }

  // Days on which new words may still be started: today up to the day before the final week.
  const studyDays = daysLeft - FINAL_WEEK_DAYS;
  const newPerDayNeeded = studyDays >= 1 && newWordsLeft > 0 ? Math.ceil(newWordsLeft / studyDays) : 0;
  const lastNewWordDate = studyDays >= 1 && newWordsLeft > 0
    ? toDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + studyDays - 1))
    : null;

  // Reviews up to (not including) exam day; on exam day itself only today counts.
  const horizon = Math.max(1, daysLeft);
  let reviews = 0;
  let newIndex = 0;
  for (const word of words) {
    if (word.suspendedAt) continue;
    if (word.status === 'new') {
      if (newPerDayNeeded === 0) continue;
      // The first showing is the "new" card; the repeats after it are reviews.
      const startDay = Math.floor(newIndex++ / newPerDayNeeded);
      const first = scheduleReview({ intervalDays: 0, repetitions: 0, easeFactor: 2.5 }, 'good');
      const graduated = first.intervalDays > 0 ? first : { intervalDays: 1, repetitions: 1, easeFactor: first.easeFactor };
      reviews += reviewsBeforeHorizon(graduated, startDay + graduated.intervalDays, horizon);
      continue;
    }
    reviews += reviewsBeforeHorizon(
      { intervalDays: word.intervalDays || 0, repetitions: word.repetitions || 0, easeFactor: word.easeFactor || 2.5 },
      localDayOffset(word.nextReviewAt, now),
      horizon,
    );
  }
  const reviewsPerDayNeeded = Math.ceil(reviews / horizon);
  const cardsPerDayNeeded = newPerDayNeeded + reviewsPerDayNeeded;

  const limitTooLow = prefs.newPerDay > 0 && newPerDayNeeded > prefs.newPerDay;
  const status: ExamStatus = studyDays <= 0 && newWordsLeft > 0
    ? 'unstarted'
    : limitTooLow || cardsPerDayNeeded > prefs.dailyGoal
    ? 'behind'
    : cardsPerDayNeeded > prefs.dailyGoal * 0.8
      ? 'tight'
      : 'on-track';

  return { daysLeft, phase, isPast: false, newPerDayNeeded, reviewsPerDayNeeded, cardsPerDayNeeded, lastNewWordDate, status };
}
