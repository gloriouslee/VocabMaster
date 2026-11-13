import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EASE_RECOVERY,
  FUZZ_MIN_INTERVAL,
  LAPSE_KEEP,
  LEARNING_STEP_GAP,
  MASTERED_INTERVAL_DAYS,
  MASTERED_PRODUCTIVE_SUCCESSES,
  PRODUCTIVE_CARD_MODES,
  RATING_HELP,
  RATING_HELP_CARDS,
  RELEARN_GAP,
  formatInterval,
  previewIntervals,
  ratingHelpVisible,
  ratingLabels,
  scheduleReview,
  sessionRequeueGap,
  type SchedulingState,
} from '@/lib/spacedRepetition';
import { makeWord } from './fixtures';

const fresh: SchedulingState = { intervalDays: 0, repetitions: 0, easeFactor: 2.5 };

describe('scheduleReview', () => {
  it('holds a new card in its learning step until the relearn pass, then grows intervals', () => {
    const step = scheduleReview(fresh, 'good');
    expect(step).toMatchObject({ intervalDays: 0, repetitions: 0, easeFactor: 2.5, status: 'learning', learningStep: true });
    let state: SchedulingState = scheduleReview(step, 'good', { relearn: true });
    expect(state).toMatchObject({ intervalDays: 1, repetitions: 1, learningStep: false });
    const intervals: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      state = scheduleReview(state, 'good');
      intervals.push(state.intervalDays);
    }
    expect(intervals).toEqual([3, 8, 20, 50]);
  });

  it('marks mastered only once the interval is long and the word was produced twice', () => {
    const mature: SchedulingState = { intervalDays: 20, repetitions: 4, easeFactor: 2.5 };
    expect(scheduleReview(mature, 'good').status).toBe('learning');
    expect(scheduleReview({ ...mature, productiveSuccesses: 1 }, 'good', { cardMode: 'classic' }).status).toBe('learning');
    const produced = scheduleReview({ ...mature, productiveSuccesses: 1 }, 'good', { cardMode: 'typing' });
    expect(produced).toMatchObject({ intervalDays: 50, productiveSuccesses: 2, status: 'mastered' });
    expect(scheduleReview({ ...mature, productiveSuccesses: 2 }, 'good').status).toBe('mastered');
    // A relearn pass is the same review, not another productive success.
    expect(scheduleReview({ ...fresh, productiveSuccesses: 1 }, 'good', { relearn: true, cardMode: 'reverse' }).productiveSuccesses).toBe(1);
    expect(PRODUCTIVE_CARD_MODES).toContain('dictation');
    expect(PRODUCTIVE_CARD_MODES).not.toContain('classic');
  });

  it('easy on a new card schedules four days at once', () => {
    expect(scheduleReview(fresh, 'easy')).toMatchObject({ intervalDays: 4, repetitions: 1, easeFactor: 2.65, learningStep: false });
  });

  it('lapses keep 30% of the interval for the relearn pass and lower ease', () => {
    const forgotten = scheduleReview({ intervalDays: 30, repetitions: 5, easeFactor: 2.5 }, 'forgot');
    expect(forgotten).toMatchObject({ intervalDays: 0, repetitions: 0, easeFactor: 2.3, lapses: 1, lapseIntervalDays: 9, status: 'learning', learningStep: false });
    expect(Math.floor(30 * LAPSE_KEEP)).toBe(9);
    // Forgot again during relearning changes nothing more.
    expect(scheduleReview(forgotten, 'forgot', { relearn: true })).toMatchObject({ easeFactor: 2.3, lapses: 1, lapseIntervalDays: 9 });
    const relearned = scheduleReview(forgotten, 'good', { relearn: true });
    expect(relearned).toMatchObject({ intervalDays: 9, repetitions: 1, lapseIntervalDays: 0, easeFactor: 2.35 });
    expect(scheduleReview(forgotten, 'easy', { relearn: true }).intervalDays).toBe(9);
    // A tiny interval still comes back after at least a day.
    expect(scheduleReview({ intervalDays: 2, repetitions: 2, easeFactor: 1.35 }, 'forgot')).toMatchObject({ easeFactor: 1.3, lapseIntervalDays: 1 });
  });

  it('does not touch ease for Forgot or Hard while the card is still learning', () => {
    const learning: SchedulingState = { intervalDays: 0, repetitions: 0, easeFactor: 2.2 };
    expect(scheduleReview(learning, 'forgot')).toMatchObject({ easeFactor: 2.2, lapses: 0 });
    expect(scheduleReview(learning, 'hard')).toMatchObject({ easeFactor: 2.2, intervalDays: 0, learningStep: true });
    expect(scheduleReview(learning, 'hard', { relearn: true })).toMatchObject({ easeFactor: 2.2, intervalDays: 1, repetitions: 1 });
  });

  it('recovers ease by 0.05 per Good until it is back at 2.5', () => {
    const low: SchedulingState = { intervalDays: 10, repetitions: 4, easeFactor: 2 };
    expect(scheduleReview(low, 'good').easeFactor).toBe(2 + EASE_RECOVERY);
    expect(scheduleReview({ ...low, easeFactor: 2.48 }, 'good').easeFactor).toBe(2.5);
    expect(scheduleReview({ ...low, easeFactor: 2.5 }, 'good').easeFactor).toBe(2.5);
    expect(scheduleReview({ ...low, easeFactor: 2.8 }, 'good').easeFactor).toBe(2.8);
  });

  it('hard grows slowly and lowers ease; easy grows faster and raises ease up to the cap', () => {
    const mature: SchedulingState = { intervalDays: 10, repetitions: 4, easeFactor: 2.5 };
    expect(scheduleReview(mature, 'hard')).toMatchObject({ intervalDays: 12, easeFactor: 2.35, learningStep: false });
    expect(scheduleReview(mature, 'easy')).toMatchObject({ intervalDays: 33, easeFactor: 2.65 });
    expect(scheduleReview({ ...mature, easeFactor: 2.95 }, 'easy').easeFactor).toBe(3);
  });

  it('never schedules past a year and always moves forward after a success', () => {
    expect(scheduleReview({ intervalDays: 300, repetitions: 9, easeFactor: 3 }, 'easy').intervalDays).toBe(365);
    expect(scheduleReview({ intervalDays: 1, repetitions: 3, easeFactor: 1.3 }, 'good').intervalDays).toBe(2);
  });

  it('leaves a relearn pass alone when another tab already scheduled the card', () => {
    const scheduled: SchedulingState = { intervalDays: 5, repetitions: 2, easeFactor: 2.5, lapses: 1 };
    expect(scheduleReview(scheduled, 'good', { relearn: true })).toMatchObject({ intervalDays: 5, repetitions: 2, lapses: 1, learningStep: false });
  });

  it('does not shorten a successful second review after an Easy first review', () => {
    const first = scheduleReview(fresh, 'easy');
    expect(first.intervalDays).toBe(4);
    expect(scheduleReview(first, 'good').intervalDays).toBe(5);
  });
});

describe('previewIntervals', () => {
  it('labels each rating for a card, marking fuzzed intervals as approximate', () => {
    const labels = previewIntervals(makeWord({ id: 'a', repetitions: 2, intervalDays: 3 }));
    expect(labels).toEqual({ forgot: 'Again today', hard: '~4 days', good: '~8 days', easy: '~10 days' });
    expect(FUZZ_MIN_INTERVAL).toBe(3);
    expect(previewIntervals(makeWord({ id: 'b' }))).toEqual({ forgot: 'Again today', hard: 'Again today', good: 'Again today', easy: '~4 days' });
  });

  it('formats long intervals', () => {
    expect(formatInterval(1)).toBe('1 day');
    expect(formatInterval(2)).toBe('2 days');
    expect(formatInterval(60)).toBe('2 mo');
    expect(formatInterval(60, true)).toBe('~2 mo');
  });
});

describe('ratingLabels', () => {
  const card = makeWord({ id: 'a', repetitions: 2, intervalDays: 3 });

  it('says when the card comes back in this session before it says the calendar gap', () => {
    expect(ratingLabels(card, { relearn: false, practiceOnly: false })).toEqual({
      forgot: 'Again in 4 cards',
      hard: '~4 days',
      good: '~8 days',
      easy: '~10 days',
    });
  });

  it('explains the learning step on a new card and the kept interval on a lapsed one', () => {
    expect(ratingLabels(makeWord({ id: 'n' }), { relearn: false, practiceOnly: false })).toEqual({
      forgot: 'Again in 4 cards',
      hard: 'Again in 10 cards · then 1 day',
      good: 'Again in 10 cards · then 1 day',
      easy: '~4 days',
    });
    expect(ratingLabels(makeWord({ id: 'l', lapses: 1, lapseIntervalDays: 9 }), { relearn: false, practiceOnly: false }).good).toBe('Again in 10 cards · then ~9 days');
  });

  it('shows the graduation interval for a relearn pass, and no change otherwise', () => {
    expect(ratingLabels(makeWord({ id: 'b', intervalDays: 0 }), { relearn: true, practiceOnly: false })).toEqual({
      forgot: 'Again in 4 cards',
      hard: '1 day',
      good: '1 day',
      easy: '1 day',
    });
    expect(ratingLabels(makeWord({ id: 'l', intervalDays: 0, lapseIntervalDays: 9 }), { relearn: true, practiceOnly: false }).good).toBe('~9 days');
    expect(ratingLabels(makeWord({ id: 'c', intervalDays: 1, repetitions: 1 }), { relearn: true, practiceOnly: false })).toMatchObject({ hard: 'Done', good: 'Done', easy: 'Done' });
  });

  it('never promises a schedule change during extra practice', () => {
    expect(ratingLabels(card, { relearn: false, practiceOnly: true })).toEqual({
      forgot: 'Again in 4 cards',
      hard: 'Done',
      good: 'Done',
      easy: 'Done',
    });
  });
});

describe('sessionRequeueGap', () => {
  const normal = { relearn: false, practiceOnly: false };

  it('re-queues Forgot always, learning steps once, and Hard on scheduled cards never', () => {
    expect(sessionRequeueGap(makeWord({ id: 'a', intervalDays: 5, repetitions: 2 }), 'forgot', normal)).toBe(RELEARN_GAP.forgot);
    expect(sessionRequeueGap(makeWord({ id: 'a', intervalDays: 5, repetitions: 2 }), 'hard', normal)).toBeUndefined();
    expect(sessionRequeueGap(makeWord({ id: 'n' }), 'good', normal)).toBe(LEARNING_STEP_GAP);
    expect(sessionRequeueGap(makeWord({ id: 'n' }), 'hard', normal)).toBe(LEARNING_STEP_GAP);
    expect(sessionRequeueGap(makeWord({ id: 'n' }), 'easy', normal)).toBeUndefined();
    expect(sessionRequeueGap(makeWord({ id: 'n' }), 'good', { relearn: true, practiceOnly: false })).toBeUndefined();
    expect(sessionRequeueGap(makeWord({ id: 'n' }), 'good', { relearn: false, practiceOnly: true })).toBeUndefined();
    expect(sessionRequeueGap(makeWord({ id: 'n' }), 'forgot', { relearn: false, practiceOnly: true })).toBe(4);
    expect(RELEARN_GAP.hard).toBeUndefined();
  });
});

describe('rating guide', () => {
  it('stays visible until ten cards have been rated or it was dismissed', () => {
    expect(ratingHelpVisible(null)).toBe(true);
    expect(ratingHelpVisible('garbage')).toBe(true);
    expect(ratingHelpVisible('9')).toBe(true);
    expect(ratingHelpVisible(String(RATING_HELP_CARDS))).toBe(false);
    expect(ratingHelpVisible('40')).toBe(false);
  });

  it('explains all four buttons', () => {
    expect(RATING_HELP.map((entry) => entry.rating)).toEqual(['forgot', 'hard', 'good', 'easy']);
  });
});

describe('SQL parity', () => {
  const sql = readFileSync('supabase/migrations/20261115090000_phase2_learning_engine.sql', 'utf8');

  it('re-queues Forgot and learning steps the same number of cards later as the server', () => {
    expect(sql).toContain(`v_gap := ${RELEARN_GAP.forgot};`);
    expect(sql).toContain(`v_gap := ${LEARNING_STEP_GAP};`);
    expect(sql).not.toMatch(/p_rating = 'hard' then \d/);
  });

  it('uses the same constants as the TypeScript scheduler', () => {
    for (const fragment of [
      'greatest(1.3, v_ease - 0.2)',
      'greatest(1.3, v_ease - 0.15)',
      'least(3, v_ease + 0.15)',
      `least(2.5, v_ease + ${EASE_RECOVERY})`,
      'least(365, v_interval_days)',
      `v_interval_days >= ${MASTERED_INTERVAL_DAYS} and v_productive >= ${MASTERED_PRODUCTIVE_SUCCESSES}`,
      `floor(w.interval_days * ${LAPSE_KEEP})`,
      `if v_interval_days >= ${FUZZ_MIN_INTERVAL} then`,
      '% 15) - 7) / 100.0',
      'w.interval_days * 1.2',
      'w.interval_days * v_ease * 1.3',
      `p_card_mode in (${PRODUCTIVE_CARD_MODES.map((mode) => `'${mode}'`).join(', ')})`,
    ]) {
      expect(sql).toContain(fragment);
    }
  });
});
