import { describe, expect, it } from 'vitest';
import { createBackup, orderFoldersParentFirst, parseBackup } from '@/lib/backup';
import { FINAL_WEEK_DAYS, daysUntil, examPhase, examPhaseForDays, finalWeekPriority, finalWeekQueueOptions, planForExam } from '@/lib/examGoal';
import { STARTER_PACK, STARTER_PACK_SIZE } from '@/lib/starterPack';
import type { Folder } from '@/types';
import { makeWord } from './fixtures';

const folder = (id: string, parentId: string | null): Folder => ({ id, name: `folder ${id}`, parentId, createdAt: '' });

describe('backup', () => {
  const folders = [folder('a', null), folder('b', 'a')];
  const words = [makeWord({
    id: '1', folderId: 'b', status: 'mastered', intervalDays: 30, repetitions: 5, easeFactor: 2.2, example: 'x',
    lapses: 2, lapseIntervalDays: 9, productiveSuccesses: 3, suspendedAt: '2026-11-01T00:00:00.000Z', notes: 'tricky', collocations: ['x y'], wordFamily: ['xs'], synonyms: ['z'],
  })];

  it('round-trips folders, learning progress and content extras', () => {
    const parsed = parseBackup(JSON.stringify(createBackup(folders, words)));
    expect(parsed.folders.map((item) => item.id)).toEqual(['a', 'b']);
    expect(parsed.vocabularies[0]).toMatchObject({
      folderId: 'b', status: 'mastered', intervalDays: 30, repetitions: 5, easeFactor: 2.2,
      lapses: 2, lapseIntervalDays: 9, productiveSuccesses: 3, suspendedAt: '2026-11-01T00:00:00.000Z', notes: 'tricky', collocations: ['x y'], wordFamily: ['xs'], synonyms: ['z'],
    });
  });

  it('still reads backups made before the content extras existed', () => {
    const parsed = parseBackup(JSON.stringify({
      app: 'vocabmaster', version: 1, folders: [],
      vocabularies: [{ word: 'old', meaning: 'cu', wordType: 'noun', status: 'learning', intervalDays: 2, repetitions: 1, easeFactor: 2.5, nextReviewAt: '2026-01-01T00:00:00.000Z', collocations: 'not a list', lapses: -3 }],
    }));
    expect(parsed.vocabularies[0]).toMatchObject({ word: 'old', lapses: 0, lapseIntervalDays: 0, productiveSuccesses: 0, suspendedAt: null, notes: '', collocations: [], wordFamily: [], synonyms: [] });
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('nope')).toThrow('valid JSON');
    expect(() => parseBackup('{"hello":1}')).toThrow('not a VocabMaster backup');
    expect(() => parseBackup(JSON.stringify({ app: 'vocabmaster', version: 99, folders: [], vocabularies: [] }))).toThrow('newer version');
  });

  it('sanitises bad rows instead of failing the whole file', () => {
    const parsed = parseBackup(JSON.stringify({
      app: 'vocabmaster',
      version: 1,
      folders: [{ id: 'a', name: ' Topic ', parentId: null }, { id: 5 }],
      vocabularies: [
        { word: ' ok ', meaning: 'fine', wordType: 'weird', status: 'odd', folderId: 'missing', easeFactor: 99, intervalDays: -4 },
        { word: '', meaning: 'empty word' },
        null,
      ],
    }));
    expect(parsed.folders).toEqual([{ id: 'a', name: 'Topic', parentId: null }]);
    expect(parsed.vocabularies).toHaveLength(1);
    expect(parsed.vocabularies[0]).toMatchObject({ word: 'ok', wordType: 'other', status: 'new', folderId: null, easeFactor: 5, intervalDays: 0 });
  });

  it('orders parents before children and breaks cycles', () => {
    const ordered = orderFoldersParentFirst([
      { id: 'child', name: 'c', parentId: 'parent' },
      { id: 'parent', name: 'p', parentId: null },
      { id: 'x', name: 'x', parentId: 'y' },
      { id: 'y', name: 'y', parentId: 'x' },
      { id: 'orphan', name: 'o', parentId: 'gone' },
    ]);
    const index = (id: string) => ordered.findIndex((item) => item.id === id);
    expect(index('parent')).toBeLessThan(index('child'));
    expect(ordered.find((item) => item.id === 'orphan')?.parentId).toBeNull();
    expect(ordered).toHaveLength(5);
    expect(ordered.filter((item) => item.id === 'x' || item.id === 'y').some((item) => item.parentId === null)).toBe(true);
  });
});

describe('exam goal', () => {
  const now = new Date(2026, 9, 8, 22, 30);
  const prefs = { dailyGoal: 20, newPerDay: 10 };
  const at = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();
  const fresh = (count: number) => Array.from({ length: count }, (_, i) => makeWord({ id: `n${i}`, status: 'new' }));

  it('counts whole local days', () => {
    expect(daysUntil('2026-10-08', now)).toBe(0);
    expect(daysUntil('2026-10-18', now)).toBe(10);
    expect(daysUntil('2026-10-01', now)).toBe(-7);
  });

  it('names the phase from the days left', () => {
    expect(examPhaseForDays(null)).toBe('normal');
    expect(examPhaseForDays(30)).toBe('normal');
    expect(examPhaseForDays(FINAL_WEEK_DAYS + 1)).toBe('normal');
    expect(examPhaseForDays(FINAL_WEEK_DAYS)).toBe('final-week');
    expect(examPhaseForDays(2)).toBe('final-week');
    expect(examPhaseForDays(1)).toBe('day-before');
    expect(examPhaseForDays(0)).toBe('day-before');
    expect(examPhaseForDays(-1)).toBe('past');
    expect(examPhase(null, now)).toBe('normal');
    expect(examPhase({ date: '2026-10-12' }, now)).toBe('final-week');
    expect(examPhase({ date: '2026-10-09' }, now)).toBe('day-before');
  });

  it('spreads new words over the days before the final week', () => {
    const plan = planForExam('2026-10-18', fresh(80), prefs, now);
    expect(plan).toMatchObject({ daysLeft: 10, phase: 'normal', isPast: false, newPerDayNeeded: 27, lastNewWordDate: '2026-10-10', status: 'behind' });
    expect(plan.cardsPerDayNeeded).toBe(plan.newPerDayNeeded + plan.reviewsPerDayNeeded);
    expect(plan.reviewsPerDayNeeded).toBeGreaterThan(0);
  });

  it('pauses new words once the final week has begun', () => {
    expect(planForExam('2026-10-13', fresh(40), prefs, now).status).toBe('unstarted');
    expect(planForExam('2026-10-12', fresh(5), prefs, now)).toMatchObject({ daysLeft: 4, phase: 'final-week', newPerDayNeeded: 0, lastNewWordDate: null, reviewsPerDayNeeded: 0 });
    expect(planForExam('2026-10-09', fresh(5), prefs, now)).toMatchObject({ daysLeft: 1, phase: 'day-before', newPerDayNeeded: 0 });
    expect(planForExam('2026-10-01', fresh(5), prefs, now)).toMatchObject({ isPast: true, phase: 'past', cardsPerDayNeeded: 0 });
  });

  it('simulates the reviews each learning word will ask for before the exam', () => {
    const words = [
      // Due today at interval 8: reviewed today, then not again before the exam.
      makeWord({ id: 'soon', intervalDays: 8, repetitions: 3, easeFactor: 2.5, nextReviewAt: at(0) }),
      // Overdue cards count as today, not as a negative day.
      makeWord({ id: 'late', intervalDays: 8, repetitions: 3, easeFactor: 2.5, nextReviewAt: at(-5) }),
      // Not due until after the exam.
      makeWord({ id: 'far', intervalDays: 60, repetitions: 6, nextReviewAt: at(30) }),
      // Paused cards are left out.
      makeWord({ id: 'paused', intervalDays: 1, repetitions: 1, nextReviewAt: at(0), suspendedAt: at(-1) }),
    ];
    const plan = planForExam('2026-10-18', words, prefs, now);
    expect(plan).toMatchObject({ newPerDayNeeded: 0, lastNewWordDate: null, reviewsPerDayNeeded: 1, cardsPerDayNeeded: 1, status: 'on-track' });
  });

  it('reports tight and behind against the daily goal and the new-word limit', () => {
    const words = [makeWord({ id: 'soon', intervalDays: 8, repetitions: 3, nextReviewAt: at(0) })];
    expect(planForExam('2026-10-18', words, { dailyGoal: 20, newPerDay: 10 }, now).status).toBe('on-track');
    // 33 new words in 3 study days is 11 a day: more than the limit of 10, so behind even with a big goal.
    expect(planForExam('2026-10-18', fresh(33), { dailyGoal: 50, newPerDay: 10 }, now).status).toBe('behind');
    const noLimit = planForExam('2026-10-18', fresh(33), { dailyGoal: 50, newPerDay: 0 }, now);
    expect(noLimit.cardsPerDayNeeded).toBeGreaterThan(11);
    expect(planForExam('2026-10-18', fresh(33), { dailyGoal: noLimit.cardsPerDayNeeded - 1, newPerDay: 0 }, now).status).toBe('behind');
    expect(planForExam('2026-10-18', fresh(33), { dailyGoal: noLimit.cardsPerDayNeeded + 1, newPerDay: 0 }, now).status).toBe('tight');
    expect(planForExam('2026-10-18', fresh(33), { dailyGoal: noLimit.cardsPerDayNeeded * 2, newPerDay: 0 }, now).status).toBe('on-track');
  });

  it('describes the final-week queue', () => {
    expect(finalWeekQueueOptions('normal')).toEqual({ lockNewWords: false, prioritiseWeakAndRecent: false, maxCards: null, note: null });
    expect(finalWeekQueueOptions('past').lockNewWords).toBe(false);
    expect(finalWeekQueueOptions('final-week')).toMatchObject({ lockNewWords: true, prioritiseWeakAndRecent: true, maxCards: null });
    expect(finalWeekQueueOptions('day-before')).toMatchObject({ lockNewWords: true, maxCards: 20 });
    expect(finalWeekQueueOptions('final-week').note).toContain('no new words');
  });

  it('puts weak and recently learned cards first in the final week', () => {
    const nowMs = now.getTime();
    const weakRecent = makeWord({ id: 'a', easeFactor: 1.8, intervalDays: 2, lastReviewedAt: at(-1) });
    const weakOld = makeWord({ id: 'b', easeFactor: 2.5, intervalDays: 60, lastReviewedAt: at(-40) });
    const strongRecent = makeWord({ id: 'c', easeFactor: 2.6, intervalDays: 3, lastReviewedAt: at(-2) });
    const strongOld = makeWord({ id: 'd', easeFactor: 2.6, intervalDays: 90, lastReviewedAt: at(-60) });
    expect(finalWeekPriority(weakRecent, 0, nowMs)).toBe(3);
    expect(finalWeekPriority(weakOld, 2, nowMs)).toBe(2);
    expect(finalWeekPriority(strongRecent, 0, nowMs)).toBe(1);
    expect(finalWeekPriority(strongOld, 0, nowMs)).toBe(0);
    expect(finalWeekPriority(makeWord({ id: 'e', status: 'new', easeFactor: 1.5 }), 5, nowMs)).toBe(0);
  });
});

describe('starter pack', () => {
  it('has unique words, valid types and complete fields', () => {
    const all = STARTER_PACK.flatMap((topic) => topic.words);
    expect(all).toHaveLength(STARTER_PACK_SIZE);
    expect(new Set(all.map((word) => word.word.toLowerCase())).size).toBe(all.length);
    for (const word of all) {
      expect(['noun', 'verb', 'adjective', 'adverb', 'phrase', 'idiom', 'other']).toContain(word.wordType);
      expect(word.meaning.length).toBeGreaterThan(1);
      expect(word.level).toMatch(/^Band \d(\.\d)?$/);
      // The example must contain the word (or its stem) so fill-in-the-blank cards work.
      expect(word.example.toLowerCase()).toContain(word.word.toLowerCase().slice(0, Math.max(4, word.word.length - 3)));
    }
  });
});
