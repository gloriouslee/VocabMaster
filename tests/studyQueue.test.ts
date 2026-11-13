import { describe, expect, it } from 'vitest';
import { buildStudyQueue, daySeed, forgettingRisk, seededShuffle } from '@/lib/studyQueue';
import { DAY_MS, makeWord } from './fixtures';

const now = Date.now();
const reviews = Array.from({ length: 10 }, (_, i) => makeWord({ id: `r${i}`, nextReviewAt: new Date(now - (i + 1) * DAY_MS).toISOString() }));
const fresh = Array.from({ length: 6 }, (_, i) => makeWord({ id: `n${i}`, status: 'new' }));

describe('buildStudyQueue', () => {
  it('puts the most overdue reviews first', () => {
    const { queue } = buildStudyQueue([...fresh, ...reviews], null);
    expect(queue[0].id).toBe('r9');
  });

  it('caps reviews and reports the deferred count', () => {
    const { queue, deferredReviews } = buildStudyQueue(reviews, 0, 4);
    expect(queue.map((word) => word.id)).toEqual(['r9', 'r8', 'r7', 'r6']);
    expect(deferredReviews).toBe(6);
  });

  it('limits new cards and interleaves them with reviews', () => {
    const { queue } = buildStudyQueue([...fresh, ...reviews], 2);
    expect(queue.filter((word) => word.status === 'new')).toHaveLength(2);
    expect(queue[3].status).toBe('new');
  });

  it('supports no new cards and unlimited new cards', () => {
    expect(buildStudyQueue(fresh, 0).queue).toHaveLength(0);
    expect(buildStudyQueue(fresh, null).queue).toHaveLength(6);
  });

  it('leaves paused (leech) cards out, whether due or new', () => {
    const paused = makeWord({ id: 'paused', nextReviewAt: new Date(now - 9 * DAY_MS).toISOString(), suspendedAt: new Date(now).toISOString() });
    const pausedNew = makeWord({ id: 'paused-new', status: 'new', suspendedAt: new Date(now).toISOString() });
    const { queue, deferredReviews } = buildStudyQueue([paused, pausedNew, ...reviews, ...fresh], null, 4);
    expect(queue.map((word) => word.id)).not.toContain('paused');
    expect(queue.map((word) => word.id)).not.toContain('paused-new');
    expect(deferredReviews).toBe(6);
  });

  it('ranks by forgetting risk, not by absolute lateness', () => {
    const shortLate = makeWord({ id: 'short', intervalDays: 1, nextReviewAt: new Date(now - 2 * DAY_MS).toISOString() });
    const longLate = makeWord({ id: 'long', intervalDays: 120, nextReviewAt: new Date(now - 10 * DAY_MS).toISOString() });
    const { queue } = buildStudyQueue([longLate, shortLate], 0, 0, now);
    expect(queue.map((word) => word.id)).toEqual(['short', 'long']);
  });

  it('drops the safest cards when the cap is hit', () => {
    const risky = makeWord({ id: 'risky', intervalDays: 2, nextReviewAt: new Date(now - 3 * DAY_MS).toISOString() });
    const safe = makeWord({ id: 'safe', intervalDays: 200, nextReviewAt: new Date(now - 20 * DAY_MS).toISOString() });
    const middle = makeWord({ id: 'middle', intervalDays: 10, nextReviewAt: new Date(now - 5 * DAY_MS).toISOString() });
    const { queue, deferredReviews } = buildStudyQueue([safe, middle, risky], 0, 2, now);
    expect(queue.map((word) => word.id)).toEqual(['risky', 'middle']);
    expect(deferredReviews).toBe(1);
  });

  it('keeps the same new-card order within a day and changes it on another day', () => {
    const many = Array.from({ length: 20 }, (_, i) => makeWord({ id: `n${i}`, status: 'new' }));
    const morning = new Date(2026, 4, 3, 8).getTime();
    const evening = new Date(2026, 4, 3, 22).getTime();
    const tomorrow = new Date(2026, 4, 4, 8).getTime();
    const ids = (at: number) => buildStudyQueue(many, null, 0, at).queue.map((word) => word.id);
    expect(ids(morning)).toEqual(ids(evening));
    expect(ids(tomorrow)).not.toEqual(ids(morning));
    expect([...ids(morning)].sort()).toEqual([...ids(tomorrow)].sort());
  });
});

describe('forgettingRisk', () => {
  it('treats a zero-day interval as one day', () => {
    const word = makeWord({ id: 'w', intervalDays: 0, nextReviewAt: new Date(now - DAY_MS).toISOString() });
    expect(forgettingRisk(word, now)).toBeCloseTo(1);
  });

  it('is negative for cards that are not due yet', () => {
    const word = makeWord({ id: 'w', intervalDays: 4, nextReviewAt: new Date(now + 2 * DAY_MS).toISOString() });
    expect(forgettingRisk(word, now)).toBeCloseTo(-0.5);
  });
});

describe('seededShuffle and daySeed', () => {
  it('is deterministic for a seed and keeps every item', () => {
    const items = Array.from({ length: 12 }, (_, i) => i);
    expect(seededShuffle(items, 42)).toEqual(seededShuffle(items, 42));
    expect([...seededShuffle(items, 42)].sort((a, b) => a - b)).toEqual(items);
    expect(seededShuffle(items, 42)).not.toEqual(seededShuffle(items, 43));
  });

  it('derives the seed from the local calendar day', () => {
    expect(daySeed(new Date(2026, 0, 9, 1).getTime())).toBe(20260109);
    expect(daySeed(new Date(2026, 0, 9, 23).getTime())).toBe(20260109);
    expect(daySeed(new Date(2026, 0, 10, 0, 30).getTime())).toBe(20260110);
  });
});
