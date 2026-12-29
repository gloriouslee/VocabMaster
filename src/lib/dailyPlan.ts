import { Vocabulary } from '@/types';
import type { ExamPhase } from './examGoal';
import { persistSetting } from './settings';

type ScheduledWord = Pick<Vocabulary, 'status' | 'nextReviewAt' | 'suspendedAt'>;

export type ReviewChange = { id: string; expected: string; target: string };

/** Preserve local time across daylight saving changes. Never move a card to today. */
export function spreadPlan(words: Pick<Vocabulary, 'id' | 'nextReviewAt'>[], now = new Date()) {
  const changes: ReviewChange[] = [];
  const preview: string[] = [];
  for (let day = 1; day <= 7; day++) {
    const date = new Date(now);
    date.setDate(now.getDate() + day);
    const count = Math.floor(words.length / 7) + Number(day <= words.length % 7);
    if (!count) break;
    preview.push(date.toLocaleDateString('en', { weekday: 'short' }) + ' ' + count);
    for (const word of words.slice(changes.length, changes.length + count)) {
      changes.push({ id: word.id, expected: word.nextReviewAt, target: date.toISOString() });
    }
  }
  return { changes, preview: preview.join(' · ') };
}

export interface DailyPrefs {
  /** Cards the learner aims to review each day. */
  dailyGoal: number;
  /** New words introduced per day (0 = no limit). */
  newPerDay: number;
  /** Most overdue reviews put in one session (0 = no limit). */
  maxReviews: number;
}

export const DEFAULT_DAILY_PREFS: DailyPrefs = { dailyGoal: 20, newPerDay: 10, maxReviews: 50 };
export const GOAL_OPTIONS = [10, 20, 30, 50] as const;
export const NEW_PER_DAY_OPTIONS = [5, 10, 20, 30, 0] as const;
export const MAX_REVIEW_OPTIONS = [25, 50, 100, 0] as const;
/** A backlog this many times the session cap triggers the gentle-restart offer. */
export const BACKLOG_RESTART_THRESHOLD = 100;

const PREFS_KEY = 'vocabmaster.dailyPrefs';
/** Rough pace used for every time estimate in the app. */
export const SECONDS_PER_CARD = 8;
/** Session-length choices offered next to the start button, in minutes. */
export const TIME_BUDGET_OPTIONS = [3, 5, 10, 15, 20] as const;
export type TimeBudget = (typeof TIME_BUDGET_OPTIONS)[number];

/** Returns the option when it is a valid session length, otherwise null (no time limit). */
export function parseTimeBudget(value: unknown): TimeBudget | null {
  return typeof value === 'number' && (TIME_BUDGET_OPTIONS as readonly number[]).includes(value) ? (value as TimeBudget) : null;
}

export interface TodayActivity {
  reviewsToday: number;
  newToday: number;
}

function pick<T extends number>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'number' && (options as readonly number[]).includes(value) ? (value as T) : fallback;
}

export function loadDailyPrefs(): DailyPrefs {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) || 'null');
    return {
      dailyGoal: pick(saved?.dailyGoal, GOAL_OPTIONS, DEFAULT_DAILY_PREFS.dailyGoal),
      newPerDay: pick(saved?.newPerDay, NEW_PER_DAY_OPTIONS, DEFAULT_DAILY_PREFS.newPerDay),
      maxReviews: pick(saved?.maxReviews, MAX_REVIEW_OPTIONS, DEFAULT_DAILY_PREFS.maxReviews),
    };
  } catch {
    return DEFAULT_DAILY_PREFS;
  }
}

export function saveDailyPrefs(prefs: DailyPrefs): void {
  persistSetting('vocabmaster.dailyPrefs', JSON.stringify(prefs));
}

/** Lapses after which a card is paused as a leech; 'off' never pauses. */
export const LEECH_THRESHOLD_KEY = 'vocabmaster.leechThreshold';
export const LEECH_THRESHOLD_OPTIONS = [4, 6, 8] as const;
export const DEFAULT_LEECH_THRESHOLD: (typeof LEECH_THRESHOLD_OPTIONS)[number] = 4;

/** The stored threshold as a number of lapses, null for 'off'; anything unreadable is the default. */
export function parseLeechThreshold(stored: string | null): number | null {
  if (stored === 'off') return null;
  const value = Number(stored);
  return (LEECH_THRESHOLD_OPTIONS as readonly number[]).includes(value) ? value : DEFAULT_LEECH_THRESHOLD;
}

export function loadLeechThreshold(): number | null {
  try {
    return parseLeechThreshold(window.localStorage.getItem(LEECH_THRESHOLD_KEY));
  } catch {
    return DEFAULT_LEECH_THRESHOLD;
  }
}

export function saveLeechThreshold(threshold: number | null): void {
  persistSetting(LEECH_THRESHOLD_KEY, threshold === null ? 'off' : String(threshold));
}

/** New words still allowed today, or null when there is no daily limit. */
export function remainingNewToday(prefs: DailyPrefs, activity: TodayActivity): number | null {
  return prefs.newPerDay === 0 ? null : Math.max(0, prefs.newPerDay - activity.newToday);
}

export function estimateMinutes(cards: number): number {
  return cards === 0 ? 0 : Math.max(1, Math.round((cards * SECONDS_PER_CARD) / 60));
}

// Budget an introduction and three short checks for new words, one recall for reviews.
export function learningBudget(reviews: number, fresh: number, minutes: number | null) {
  const limit = minutes === null ? Infinity : minutes * 60;
  const due = Math.min(reviews, Math.floor(limit / 15));
  const added = Math.min(fresh, Math.floor((limit - due * 15) / 45));
  return { count: due + added, minutes: Math.ceil((due * 15 + added * 45) / 60) };
}

/** Inverse of `estimateMinutes`: how many cards fit in a session of `minutes` (at least one). */
export function cardsForMinutes(minutes: number): number {
  return Math.max(1, Math.floor((minutes * 60) / SECONDS_PER_CARD));
}

/** Paused (leech) cards keep their schedule but never count as due. */
const isReview = (word: ScheduledWord) => word.status !== 'new' && !word.suspendedAt;
const isDue = (word: ScheduledWord, now: number) => new Date(word.nextReviewAt).getTime() <= now;

export function countDueReviews(words: ScheduledWord[], now = Date.now()): number {
  return words.filter((word) => isReview(word) && isDue(word, now)).length;
}

export interface ForecastDay {
  label: string;
  /** Short form of `label` for narrow screens. */
  shortLabel: string;
  count: number;
}

const startOfLocalDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Reviews expected now (including overdue) and on each of the next `days` calendar days. */
export function dueForecast(words: ScheduledWord[], days = 7, now = new Date()): ForecastDay[] {
  const today = startOfLocalDay(now).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const buckets = Array.from({ length: days + 1 }, (_, offset) => {
    const weekday = new Date(today + offset * dayMs).toLocaleDateString('en-US', { weekday: 'short' });
    return {
      label: offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : weekday,
      shortLabel: offset === 0 ? 'Today' : offset === 1 ? 'Tmrw' : weekday,
      count: 0,
    };
  });
  for (const word of words) {
    if (!isReview(word)) continue;
    // Rounded, so a 23-hour day at a daylight-saving change still counts as one whole day.
    const offset = Math.round((startOfLocalDay(new Date(word.nextReviewAt)).getTime() - today) / dayMs);
    if (offset <= 0) buckets[0].count += 1;
    else if (offset <= days) buckets[offset].count += 1;
  }
  return buckets;
}

export type NextStepKind = 'review-due' | 'learn-new' | 'spread-backlog' | 'goal-met-practice' | 'plan-complete' | 'all-done';

export interface NextStepInput {
  prefs: DailyPrefs;
  activity: TodayActivity;
  /** Reviews due right now (suspended cards excluded). */
  dueNow: number;
  /** Words still marked new in the scope the session would use. */
  newWords: number;
  /** Exam phase, when an exam date is set; the final week locks new words. */
  examPhase?: ExamPhase;
}

export interface NextStep {
  kind: NextStepKind;
  /** Cards the suggested session holds (0 when there is nothing to do). */
  cards: number;
  /** Reviews among `cards`. */
  reviews: number;
  /** New words among `cards`. */
  newCards: number;
  /** Reviews left out of the session by the per-session cap. */
  deferredReviews: number;
  /** Rough length of the suggested session. */
  minutes: number;
}

/** Cards in a "light review" the day before the exam: enough to feel ready, not enough to tire. */
export const LIGHT_REVIEW_CARDS = 20;

/**
 * The one thing the learner should do next, so the dashboard can lead with it
 * instead of a wall of numbers. New words are capped by the daily limit and
 * locked in the exam's final week; reviews are capped by the per-session limit.
 */
export function nextStep(input: NextStepInput): NextStep {
  const { prefs, activity, dueNow, newWords, examPhase = 'normal' } = input;
  const lockNew = examPhase === 'final-week' || examPhase === 'day-before';
  const allowance = remainingNewToday(prefs, activity);
  const newCards = lockNew ? 0 : Math.min(newWords, allowance === null ? newWords : allowance);
  const cap = examPhase === 'day-before' ? LIGHT_REVIEW_CARDS : prefs.maxReviews;
  const reviews = cap > 0 ? Math.min(dueNow, cap) : dueNow;
  const cards = reviews + newCards;
  const step = (kind: NextStepKind): NextStep => ({
    kind,
    cards,
    reviews,
    newCards,
    deferredReviews: dueNow - reviews,
    minutes: estimateMinutes(cards),
  });

  if (examPhase !== 'day-before' && dueNow >= BACKLOG_RESTART_THRESHOLD && dueNow > (prefs.maxReviews || 50)) return step('spread-backlog');
  if (cards === 0 && activity.reviewsToday > 0 && activity.reviewsToday < prefs.dailyGoal) return step('plan-complete');
  if (cards === 0) return step('all-done');
  if (activity.reviewsToday >= prefs.dailyGoal) return step('goal-met-practice');
  return step(reviews > 0 ? 'review-due' : 'learn-new');
}
