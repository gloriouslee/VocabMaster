import { describe, expect, it } from 'vitest';
import { getFolderScopeIds } from '@/lib/folderScope';
import { CARD_MODE_DIRECTION, isCorrectAnswer, lockedRatings, maskExample, pickCardMode, splitExample, suggestedRating, type CardMode } from '@/lib/cards';
import type { Folder } from '@/types';
import { makeWord } from './fixtures';

const folder = (id: string, parentId: string | null): Folder => ({ id, name: id, parentId, createdAt: '' });

describe('getFolderScopeIds', () => {
  const folders = [folder('a', null), folder('b', 'a'), folder('c', 'b'), folder('d', null)];

  it('includes all descendants', () => {
    expect([...getFolderScopeIds(folders, 'a')].sort()).toEqual(['a', 'b', 'c']);
    expect([...getFolderScopeIds(folders, 'd')]).toEqual(['d']);
  });

  it('terminates on cycles', () => {
    const cyclic = [folder('x', 'y'), folder('y', 'x')];
    expect([...getFolderScopeIds(cyclic, 'x')].sort()).toEqual(['x', 'y']);
  });
});

describe('cards', () => {
  it('masks the word and simple inflections in the example', () => {
    expect(maskExample(makeWord({ id: '1', word: 'ground', example: 'They stood their grounds.' }))).toBe('They stood their _____.');
    expect(maskExample(makeWord({ id: '2', word: 'turn a blind eye', example: 'Do not Turn  a blind eye.' }))).toBe('Do not _____.');
    expect(maskExample(makeWord({ id: '3', word: 'ground', example: 'Nothing relevant.' }))).toBeNull();
  });

  it('does not break on regex characters in a word', () => {
    expect(() => maskExample(makeWord({ id: '4', word: 'c++ (x)', example: 'Safe with c++ (x) here' }))).not.toThrow();
  });

  it('keeps new words simple in mixed mode and falls back from cloze without an example', () => {
    expect(pickCardMode(makeWord({ id: '1', repetitions: 0 }), 'mixed')).toBe('classic');
    expect(pickCardMode(makeWord({ id: '1', repetitions: 1 }), 'mixed')).toBe('classic');
    expect(pickCardMode(makeWord({ id: '1', repetitions: 3 }), 'cloze')).toBe('reverse');
    expect(pickCardMode(makeWord({ id: '1', repetitions: 3, example: 'A word-1 here' }), 'cloze')).toBe('cloze');
  });

  it('climbs from recognition to production to typing as a card matures', () => {
    const ids = Array.from({ length: 200 }, (_, index) => `card-${index}`);
    const modesAt = (repetitions: number) => ids.map((id) => pickCardMode(makeWord({ id, repetitions, example: `We use word-${id} daily.` }), 'mixed'));
    const count = (modes: CardMode[], mode: CardMode) => modes.filter((value) => value === mode).length;

    const young = modesAt(2);
    expect(count(young, 'classic')).toBe(0);
    expect(count(young, 'typing')).toBe(0);
    expect(count(young, 'cloze')).toBeGreaterThan(0);
    expect(count(young, 'reverse')).toBeGreaterThan(0);

    const mature = modesAt(4);
    expect(count(mature, 'classic')).toBe(0);
    const typingShare = count(mature, 'typing') / ids.length;
    expect(typingShare).toBeGreaterThan(0.5);
    expect(typingShare).toBeLessThan(0.7);
  });

  it('is stable for the same card and repetition count', () => {
    const word = makeWord({ id: 'stable', repetitions: 5, example: 'A word-stable here' });
    expect(pickCardMode(word, 'mixed')).toBe(pickCardMode(word, 'mixed'));
  });

  it('never shows the word first on a relearn in mixed mode, but respects an explicit mode', () => {
    const fresh = makeWord({ id: 'r', repetitions: 0 });
    expect(pickCardMode(fresh, 'mixed', { relearn: true })).toBe('reverse');
    expect(pickCardMode(fresh, 'classic', { relearn: true })).toBe('classic');
    expect(pickCardMode(fresh, 'typing', { relearn: true })).toBe('typing');
  });

  it('names the recall direction for every card mode', () => {
    expect(CARD_MODE_DIRECTION.reverse).toBe('Recall: meaning → word');
    expect(CARD_MODE_DIRECTION.classic).toContain('word → meaning');
  });

  it('compares typed answers ignoring case, spacing and accents', () => {
    expect(isCorrectAnswer('  WORD-1 ', makeWord({ id: '1' }))).toBe(true);
    expect(isCorrectAnswer('cafe', makeWord({ id: '2', word: 'café' }))).toBe(true);
    expect(isCorrectAnswer('giam  nhe', makeWord({ id: '3', word: 'giảm nhẹ' }))).toBe(true);
    expect(isCorrectAnswer('giảm nhẹ', makeWord({ id: '4', word: 'giam nhe' }))).toBe(true);
    expect(isCorrectAnswer('giam', makeWord({ id: '5', word: 'giảm nhẹ' }))).toBe(false);
  });

  it('locks Good and Easy after a wrong typed answer and everything but Forgot after giving up', () => {
    expect([...lockedRatings(null)]).toEqual([]);
    expect([...lockedRatings('correct')]).toEqual([]);
    expect([...lockedRatings('wrong')].sort()).toEqual(['easy', 'good']);
    expect([...lockedRatings('skipped')].sort()).toEqual(['easy', 'good', 'hard']);
    expect(suggestedRating('correct')).toBe('good');
    expect(suggestedRating('wrong')).toBe('forgot');
    expect(suggestedRating('skipped')).toBe('forgot');
    expect(suggestedRating(null)).toBeNull();
  });
});

describe('splitExample', () => {
  it('marks every occurrence of the word, including simple inflections, case-insensitively', () => {
    expect(splitExample(makeWord({ id: '1', word: 'ground', example: 'Grounds are grounded on the ground.' }))).toEqual([
      { text: 'Grounds', isWord: true },
      { text: ' are ', isWord: false },
      { text: 'grounded', isWord: true },
      { text: ' on the ', isWord: false },
      { text: 'ground', isWord: true },
      { text: '.', isWord: false },
    ]);
  });

  it('keeps multi-word entries together and tolerates extra spaces', () => {
    expect(splitExample(makeWord({ id: '2', word: 'turn a blind eye', example: 'Do not Turn  a blind eye.' }))).toEqual([
      { text: 'Do not ', isWord: false },
      { text: 'Turn  a blind eye', isWord: true },
      { text: '.', isWord: false },
    ]);
  });

  it('returns the whole sentence unmarked when the word is absent, and nothing without an example', () => {
    expect(splitExample(makeWord({ id: '3', word: 'ground', example: 'Nothing relevant.' }))).toEqual([{ text: 'Nothing relevant.', isWord: false }]);
    expect(splitExample(makeWord({ id: '4', word: 'ground' }))).toEqual([]);
    expect(splitExample(makeWord({ id: '5', word: 'ground', example: '   ' }))).toEqual([]);
  });

  it('does not break on regex characters in a word', () => {
    expect(() => splitExample(makeWord({ id: '6', word: 'c++ (x)', example: 'Safe with c++ (x) here' }))).not.toThrow();
  });
});
