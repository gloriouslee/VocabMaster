import { describe, it, expect } from 'vitest';
import { advance, answerCheck, beginLearning, learningOutcomes, letterGap, MAX_CHECKS, resumeLearning, safeGap, type LearningSession } from '@/lib/learning';
import { learningBudget } from '@/lib/dailyPlan';
import { STARTER_PACK } from '@/lib/starterPack';
import { makeWord } from './fixtures';

const words = STARTER_PACK.flatMap(t => t.words).map((w, i) => makeWord({ id: String(i), ...w, status: 'new', notes: 'private' }));
function play(s: LearningSession, mode: 'pass' | 'miss' | 'hint' = 'pass') {
  const history: string[] = [];
  const modes = new Set<string>();
  while (!s.finished) {
    expect(s.turn).toBeLessThan(s.words.length * (MAX_CHECKS + 1));
    const { index } = s.queue[0];
    if (s.queue.length > 1) expect(history.at(-1)).not.toBe(s.words[index].id);
    history.push(s.words[index].id);
    if (s.check) {
      modes.add(s.check.mask ? 'letters' : s.check.type);
      expect(s.check.options.length).not.toBe(1);
      if (mode === 'hint') s = { ...s, hinted: true };
      s = answerCheck(s, mode === 'miss' ? 'oops' : s.check!.missing ?? s.check!.correctAnswer);
    }
    s = advance(JSON.parse(JSON.stringify(s)));
  }
  return { s, history, modes };
}

describe('Learn & Practice', () => {
  it('interleaves introductions and all five checks, counting each word once', () => {
    const start = beginLearning('a', words, false);
    expect(JSON.stringify(start)).not.toContain('private');
    const { s, history, modes } = play(start);
    expect(history.slice(0, 4)).toEqual(['0', '1', '2', '0']);
    expect(modes).toEqual(new Set(['reverse', 'mcq', 'cloze', 'letters', 'typing', 'clozeTyping']));
    expect(s.questions).toBe(120);
    const { answers, reviews } = learningOutcomes(s, words);
    expect(answers).toHaveLength(40);
    expect(new Set(reviews.map(r => r.vocabularyId)).size).toBe(40);
    expect(reviews.every(r => r.rating === 'good')).toBe(true);
  });
  it('never awards an introduction or an assisted answer alone', () => {
    let s = beginLearning('a', words.slice(0, 1), false);
    expect(learningOutcomes(s, words).reviews).toEqual([]);
    s = advance(s, 'known');
    expect(s.queue[0].stage).toBe('recall');
    s = answerCheck({ ...s, hinted: true }, 'mitigate');
    expect(answerCheck(s, 'oops')).toBe(s);
    expect(learningOutcomes(advance(s), words).answers).toEqual([]);
    expect(learningOutcomes(play(s).s, words).reviews[0].rating).toBe('hard');
    expect(learningOutcomes(play(s, 'hint').s, words).reviews).toEqual([]);
  });
  it('caps misses in tiny decks, accepts missing letters or the full word and avoids invalid masks', () => {
    expect(letterGap('go')).toBeNull();
    expect(letterGap('非常好')).toBeNull();
    const tiny = beginLearning('a', [words[0]], false);
    const letters = advance(tiny);
    expect(letters.check?.mask).toBe('mi_ig_te');
    expect(answerCheck(letters, 't a').feedback?.correct).toBe(true);
    expect(answerCheck(letters, 'MITIGATE').feedback?.correct).toBe(true);
    const { s } = play(tiny, 'miss');
    expect(s.questions).toBe(3);
    expect(learningOutcomes(s, words).reviews.map(r => r.rating)).toEqual(['forgot']);
  });
  it('uses the inflected form and does not reveal a repeated word', () => {
    expect(safeGap(words[3])?.answer).toBe('emissions');
    expect(safeGap({ ...words[3], example: 'Emission controls reduce emissions.' })).toBeNull();
    expect(safeGap({ ...words[3], example: '' })).toBeNull();
  });
  it('leaves practice, excluded, suspended, deleted, edited and rescheduled words untouched', () => {
    const targets = words.slice(0, 6);
    const { s } = play(beginLearning('a', [...targets, words[0], { ...words[6], suspendedAt: 'now' }], false));
    expect(s.words.length).toBe(6);
    expect(learningOutcomes({ ...s, practice: true }, words).answers).toHaveLength(0);
    expect(learningOutcomes(s, [
      { ...words[0], suspendedAt: 'now' }, { ...words[1], meaning: 'changed' },
      { ...words[2], lastReviewedAt: 'later' }, { ...words[3], nextReviewAt: 'later' }, words[4],
    ]).reviews.map(r => r.vocabularyId)).toEqual(['4']);
    const excluded = advance(advance(beginLearning('a', [words[0]], false)), 'exclude');
    expect(learningOutcomes(excluded, words)).toEqual({ reviews: [], answers: [] });
  });
  it('starts due words with independent recall and switches to scaffolding on a miss', () => {
    const due = { ...words[0], status: 'learning' as const };
    const s = beginLearning('a', [due], false);
    expect(s.queue[0].stage).toBe('recall');
    expect(advance(answerCheck(s, 'mitigete')).queue[0].stage).toBe('letters');
    const passed = play(advance(answerCheck(s, '', true))).s;
    expect(learningOutcomes(passed, [due]).reviews[0].rating).toBe('hard');
  });
  it('skips paused or deleted targets on resume and clears their stale feedback', () => {
    const s = advance(beginLearning('a', words.slice(0, 2), false));
    const next = resumeLearning(s, new Set(['0']));
    expect(next.queue.map(t => t.index)).toEqual([0]);
    expect(next.check).toBeDefined();
    expect(resumeLearning(next, new Set(['0']))).toBe(next);
    const ended = resumeLearning(answerCheck(next, 'oops'), new Set());
    expect(ended.finished).toBe(true);
    expect(ended.feedback).toBeUndefined();
    expect(learningOutcomes(ended, words).reviews).toEqual([]);
  });
  it('accounts for more than one interaction per new word', () => {
    expect(learningBudget(0, 10, null)).toEqual({ count: 10, minutes: 8 });
    expect(learningBudget(20, 20, 10)).toEqual({ count: 26, minutes: 10 });
  });
});
