import { describe, expect, it } from 'vitest';
import { UNFILED_TOPIC_NAME, isRecognised, masteryCounts, topicProgress } from '@/lib/progress';
import { MASTERED_INTERVAL_DAYS } from '@/lib/spacedRepetition';
import type { Folder } from '@/types';
import { DAY_MS, makeWord } from './fixtures';

const folder = (id: string, name: string, parentId: string | null = null): Folder => ({ id, name, parentId, createdAt: '' });
const now = new Date(2026, 9, 8, 12).getTime();
const at = (days: number) => new Date(now + days * DAY_MS).toISOString();

describe('topicProgress', () => {
  const folders = [folder('env', 'Environment'), folder('env-climate', 'Climate', 'env'), folder('edu', 'Education'), folder('empty', 'Empty')];
  const words = [
    makeWord({ id: '1', folderId: 'env', status: 'mastered', nextReviewAt: at(10) }),
    makeWord({ id: '2', folderId: 'env-climate', status: 'learning', nextReviewAt: at(-1) }),
    makeWord({ id: '3', folderId: 'env-climate', status: 'new', nextReviewAt: at(-1) }),
    makeWord({ id: '4', folderId: 'env', status: 'mastered', nextReviewAt: at(3) }),
    makeWord({ id: '5', folderId: 'edu', status: 'learning', nextReviewAt: at(-2) }),
    makeWord({ id: '6', folderId: 'edu', status: 'learning', nextReviewAt: at(1) }),
    makeWord({ id: '7', folderId: null, status: 'mastered', nextReviewAt: at(5) }),
    makeWord({ id: '8', folderId: 'gone', status: 'new' }),
  ];

  it('rolls nested folders up into their top-level topic', () => {
    const env = topicProgress(folders, words, now).find((topic) => topic.id === 'env');
    expect(env).toEqual({ id: 'env', name: 'Environment', total: 4, newCount: 1, learning: 1, mastered: 2, due: 1, masteryPercent: 50 });
  });

  it('puts the weakest topics first and unfiled words last', () => {
    const rows = topicProgress(folders, words, now);
    expect(rows.map((topic) => topic.id)).toEqual(['edu', 'env', null]);
    expect(rows[0]).toMatchObject({ name: 'Education', masteryPercent: 0, due: 1 });
    // Words in a deleted folder count as unfiled too.
    expect(rows[2]).toMatchObject({ name: UNFILED_TOPIC_NAME, total: 2, mastered: 1, masteryPercent: 50 });
  });

  it('skips folders with no words', () => {
    expect(topicProgress(folders, words, now).some((topic) => topic.id === 'empty')).toBe(false);
    expect(topicProgress(folders, [], now)).toEqual([]);
  });

  it('treats a folder whose parent is missing as its own topic', () => {
    const rows = topicProgress([folder('child', 'Orphan', 'missing')], [makeWord({ id: 'x', folderId: 'child' })], now);
    expect(rows.map((topic) => topic.name)).toEqual(['Orphan']);
  });

  it('breaks ties on mastery by due count, then size', () => {
    const tied = [folder('a', 'A'), folder('b', 'B'), folder('c', 'C')];
    const rows = topicProgress(tied, [
      makeWord({ id: 'a1', folderId: 'a', nextReviewAt: at(2) }),
      makeWord({ id: 'b1', folderId: 'b', nextReviewAt: at(-1) }),
      makeWord({ id: 'c1', folderId: 'c', nextReviewAt: at(2) }),
      makeWord({ id: 'c2', folderId: 'c', nextReviewAt: at(2) }),
    ], now);
    expect(rows.map((topic) => topic.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('masteryCounts', () => {
  it('separates recognising a word from being able to use it', () => {
    const words = [
      // Long interval but not yet produced enough: recognised only.
      makeWord({ id: 'r', status: 'learning', intervalDays: MASTERED_INTERVAL_DAYS, productiveSuccesses: 1 }),
      makeWord({ id: 'r2', status: 'learning', intervalDays: 40 }),
      // Mastered: recognised and usable.
      makeWord({ id: 'm', status: 'mastered', intervalDays: 30, productiveSuccesses: 2 }),
      // Short interval: neither.
      makeWord({ id: 'l', status: 'learning', intervalDays: 6 }),
      makeWord({ id: 'n', status: 'new', intervalDays: 0 }),
    ];
    expect(masteryCounts(words)).toEqual({ recognise: 3, canUse: 1 });
    expect(isRecognised(words[0])).toBe(true);
    expect(isRecognised(words[3])).toBe(false);
    expect(isRecognised(words[4])).toBe(false);
    expect(masteryCounts([])).toEqual({ recognise: 0, canUse: 0 });
  });

  it('never counts more usable words than recognised ones', () => {
    // A mastered row is counted as recognised even if its interval was edited below the threshold.
    expect(masteryCounts([makeWord({ id: 'odd', status: 'mastered', intervalDays: 3 })])).toEqual({ recognise: 1, canUse: 1 });
  });
});
