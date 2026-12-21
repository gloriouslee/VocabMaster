import { describe, expect, it } from 'vitest';
import { BACKLOG_RESTART_THRESHOLD, DEFAULT_LEECH_THRESHOLD, LEECH_THRESHOLD_KEY, LIGHT_REVIEW_CARDS, SECONDS_PER_CARD, cardsForMinutes, countDueReviews, dueForecast, estimateMinutes, nextStep, parseLeechThreshold, parseTimeBudget, remainingNewToday } from '@/lib/dailyPlan';
import { SETTING_KEYS } from '@/lib/settings';
import { DAY_MS, makeWord } from './fixtures';
import { spreadPlan } from '@/lib/dailyPlan';

it('spreads a backlog evenly across the next seven local dates, never today', () => {
  const now = new Date(2026, 11, 29, 16);
  const words = Array.from({ length: 72 }, (_, i) => ({ id: String(i), nextReviewAt: now.toISOString() }));
  const { changes, preview } = spreadPlan(words, now);
  expect(preview).toBe('Wed 11 · Thu 11 · Fri 10 · Sat 10 · Sun 10 · Mon 10 · Tue 10');
  expect(changes).toHaveLength(72);
  expect(new Date(changes[0].target)).toEqual(new Date(2026, 11, 30, 16));
  expect(new Date(changes[71].target)).toEqual(new Date(2027, 0, 5, 16));
});

describe('leech threshold setting', () => {
  it('reads 4, 6, 8 or off and falls back to the default otherwise', () => {
    expect(parseLeechThreshold('6')).toBe(6);
    expect(parseLeechThreshold('8')).toBe(8);
    expect(parseLeechThreshold('off')).toBeNull();
    expect(parseLeechThreshold(null)).toBe(DEFAULT_LEECH_THRESHOLD);
    expect(parseLeechThreshold('3')).toBe(DEFAULT_LEECH_THRESHOLD);
    expect(parseLeechThreshold('nonsense')).toBe(DEFAULT_LEECH_THRESHOLD);
    expect(DEFAULT_LEECH_THRESHOLD).toBe(4);
  });

  it('is synced with the account like the other preferences', () => {
    expect(SETTING_KEYS).toContain(LEECH_THRESHOLD_KEY);
  });
});

describe('remainingNewToday', () => {
  const prefs = { dailyGoal: 20, newPerDay: 10, maxReviews: 50 };

  it('subtracts new words already learned today', () => {
    expect(remainingNewToday(prefs, { reviewsToday: 5, newToday: 4 })).toBe(6);
    expect(remainingNewToday(prefs, { reviewsToday: 5, newToday: 12 })).toBe(0);
  });

  it('is unlimited when the limit is 0', () => {
    expect(remainingNewToday({ ...prefs, newPerDay: 0 }, { reviewsToday: 0, newToday: 99 })).toBeNull();
  });
});

describe('dueForecast and counts', () => {
  const now = new Date(2026, 9, 8, 15, 0, 0);
  const at = (days: number) => new Date(now.getTime() + days * DAY_MS).toISOString();
  const words = [
    makeWord({ id: 'overdue', nextReviewAt: at(-5) }),
    makeWord({ id: 'today', nextReviewAt: at(0) }),
    makeWord({ id: 'tomorrow', nextReviewAt: at(1) }),
    makeWord({ id: 'later', nextReviewAt: at(3) }),
    makeWord({ id: 'beyond', nextReviewAt: at(30) }),
    makeWord({ id: 'new', status: 'new', nextReviewAt: at(-1) }),
    makeWord({ id: 'paused', nextReviewAt: at(-2), suspendedAt: at(-1) }),
  ];

  it('buckets reviews by local day and ignores new and far-off cards', () => {
    const forecast = dueForecast(words, 7, now);
    expect(forecast).toHaveLength(8);
    expect(forecast[0]).toEqual({ label: 'Today', shortLabel: 'Today', count: 2 });
    expect(forecast[1]).toEqual({ label: 'Tomorrow', shortLabel: 'Tmrw', count: 1 });
    expect(forecast[3].count).toBe(1);
    expect(forecast.reduce((sum, day) => sum + day.count, 0)).toBe(4);
  });

  it('counts due reviews without new or paused words', () => {
    expect(countDueReviews(words, now.getTime())).toBe(2);
  });

  it('estimates minutes', () => {
    expect(estimateMinutes(0)).toBe(0);
    expect(estimateMinutes(1)).toBe(1);
    expect(estimateMinutes(60)).toBe(8);
  });
});

describe('time budget', () => {
  it('converts minutes into a card count at the shared pace', () => {
    expect(cardsForMinutes(10)).toBe((10 * 60) / SECONDS_PER_CARD);
    expect(cardsForMinutes(15)).toBe(112);
    expect(cardsForMinutes(20)).toBe(150);
  });

  it('never returns fewer than one card', () => {
    expect(cardsForMinutes(0)).toBe(1);
  });

  it('round-trips with estimateMinutes', () => {
    for (const minutes of [10, 15, 20]) expect(estimateMinutes(cardsForMinutes(minutes))).toBe(minutes);
  });

  it('accepts only the offered budgets', () => {
    expect(parseTimeBudget(15)).toBe(15);
    expect(parseTimeBudget(7)).toBeNull();
    expect(parseTimeBudget('10')).toBeNull();
    expect(parseTimeBudget(undefined)).toBeNull();
  });
});

describe('nextStep', () => {
  const prefs = { dailyGoal: 20, newPerDay: 10, maxReviews: 50 };
  const fresh = { reviewsToday: 0, newToday: 0 };

  it('leads with due reviews and adds the new words still allowed today', () => {
    const step = nextStep({ prefs, activity: { reviewsToday: 3, newToday: 4 }, dueNow: 12, newWords: 30 });
    expect(step).toEqual({ kind: 'review-due', cards: 18, reviews: 12, newCards: 6, deferredReviews: 0, minutes: estimateMinutes(18) });
  });

  it('caps reviews at the session limit and reports the rest as deferred', () => {
    const step = nextStep({ prefs: { ...prefs, maxReviews: 25 }, activity: fresh, dueNow: 60, newWords: 0 });
    expect(step).toMatchObject({ kind: 'review-due', reviews: 25, deferredReviews: 35 });
    expect(nextStep({ prefs: { ...prefs, maxReviews: 0 }, activity: fresh, dueNow: 60, newWords: 0 }).reviews).toBe(60);
  });

  it('suggests new words when nothing is due', () => {
    expect(nextStep({ prefs, activity: fresh, dueNow: 0, newWords: 4 })).toMatchObject({ kind: 'learn-new', cards: 4, newCards: 4 });
    expect(nextStep({ prefs: { ...prefs, newPerDay: 0 }, activity: fresh, dueNow: 0, newWords: 40 }).newCards).toBe(40);
  });

  it('offers to spread a backlog before anything else', () => {
    const step = nextStep({ prefs, activity: { reviewsToday: 30, newToday: 0 }, dueNow: BACKLOG_RESTART_THRESHOLD, newWords: 5 });
    expect(step).toMatchObject({ kind: 'spread-backlog', reviews: 50, deferredReviews: 50 });
  });

  it('distinguishes completing the plan from reaching a personal goal', () => {
    expect(nextStep({ prefs, activity: { reviewsToday: 10, newToday: 10 }, dueNow: 0, newWords: 30 }).kind).toBe('plan-complete');
    expect(nextStep({ prefs, activity: fresh, dueNow: 130, newWords: 30, examPhase: 'day-before' })).toMatchObject({ kind: 'review-due', cards: 20 });
  });

  it('marks the goal as met while cards remain, and all done once nothing is left', () => {
    expect(nextStep({ prefs, activity: { reviewsToday: 20, newToday: 10 }, dueNow: 3, newWords: 9 })).toMatchObject({ kind: 'goal-met-practice', cards: 3 });
    expect(nextStep({ prefs, activity: { reviewsToday: 20, newToday: 10 }, dueNow: 0, newWords: 9 })).toMatchObject({ kind: 'all-done', cards: 0, minutes: 0 });
    expect(nextStep({ prefs, activity: fresh, dueNow: 0, newWords: 0 }).kind).toBe('all-done');
  });

  it('locks new words in the final week and keeps the day before light', () => {
    expect(nextStep({ prefs, activity: fresh, dueNow: 0, newWords: 9, examPhase: 'final-week' })).toMatchObject({ kind: 'all-done', newCards: 0 });
    const light = nextStep({ prefs, activity: fresh, dueNow: 45, newWords: 9, examPhase: 'day-before' });
    expect(light).toMatchObject({ kind: 'review-due', reviews: LIGHT_REVIEW_CARDS, newCards: 0, deferredReviews: 45 - LIGHT_REVIEW_CARDS });
    expect(nextStep({ prefs, activity: fresh, dueNow: 5, newWords: 9, examPhase: 'past' }).newCards).toBe(9);
  });
});
