import { describe, expect, it } from 'vitest';
import { getFolderScopeIds } from '@/lib/folderScope';
import {
  CARD_MODE_DIRECTION,
  MAX_COLLOCATION_CUES,
  STUDY_MODE_LABELS,
  activeMs,
  applyRatingLocally,
  collocationCues,
  createSendQueue,
  isCorrectAnswer,
  lockedRatings,
  maskCollocations,
  maskExample,
  pauseClock,
  pickCardMode,
  quizLink,
  reachesLeechThreshold,
  resumeClock,
  splitByWord,
  splitExample,
  startClock,
  suggestedRating,
  wordsToRevisit,
  type CardMode,
} from '@/lib/cards';
import { LEARNING_STEP_GAP, RELEARN_GAP, sessionRequeueGap } from '@/lib/spacedRepetition';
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

  it('recognises common irregular forms, avoids prefixes and preserves repeated words', () => {
    const mask = (word: string, example: string) => maskExample(makeWord({ id: 'test', word, example }));
    expect(mask('go', 'We went home.')).toBe('We _____ home.');
    expect(mask('write', 'She has written twice.')).toBe('She has _____ twice.');
    expect(mask('study', 'He studies every day.')).toBe('He _____ every day.');
    expect(mask('art', 'The artist loves art and art history.')).toBe('The artist loves _____ and art history.');
    expect(mask('car', 'They are careful.')).toBeNull();
    expect(mask('cat', 'A catch.')).toBeNull();
    expect(mask('run', 'Running helps.')).toBe('_____ helps.');
    expect(mask('visit', 'She visited yesterday.')).toBe('She _____ yesterday.');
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
    expect(CARD_MODE_DIRECTION.collocationCloze).toContain('collocation');
    expect(STUDY_MODE_LABELS.collocationCloze).toBe('Complete the collocation');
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

describe('collocation cloze', () => {
  const rain = makeWord({ id: 'rain', word: 'rain', collocations: ['heavy rain', 'rain forecast', 'drizzle', 'it rains a lot', 'acid rain'] });

  it('masks only the collocations that contain the word, keeping at most three', () => {
    expect(collocationCues(rain)).toEqual([
      { full: 'heavy rain', masked: 'heavy _____' },
      { full: 'rain forecast', masked: '_____ forecast' },
      { full: 'it rains a lot', masked: 'it _____ a lot' },
    ]);
    expect(maskCollocations(rain)).toHaveLength(MAX_COLLOCATION_CUES);
    expect(maskCollocations(makeWord({ id: 'none', word: 'rain', collocations: ['drizzle'] }))).toEqual([]);
    expect(maskCollocations(makeWord({ id: 'empty', word: 'rain' }))).toEqual([]);
  });

  it('appears on the production rung of mixed mode only for words with collocations', () => {
    const ids = Array.from({ length: 200 }, (_, index) => `card-${index}`);
    const withCues = ids.map((id) => pickCardMode(makeWord({ id, repetitions: 2, word: 'rain', example: 'The rain fell.', collocations: ['heavy rain'] }), 'mixed'));
    expect(withCues.filter((mode) => mode === 'collocationCloze').length).toBeGreaterThan(0);
    expect(withCues.filter((mode) => mode === 'cloze').length).toBeGreaterThan(0);
    expect(withCues.filter((mode) => mode === 'reverse').length).toBeGreaterThan(0);
    expect(withCues).not.toContain('classic');
    expect(withCues).not.toContain('typing');
    const without = ids.map((id) => pickCardMode(makeWord({ id, repetitions: 2, example: `We use word-${id} daily.` }), 'mixed'));
    expect(without).not.toContain('collocationCloze');
    // New cards stay recognition cards even with collocations.
    expect(pickCardMode(makeWord({ id: 'fresh', repetitions: 0, word: 'rain', collocations: ['heavy rain'] }), 'mixed')).toBe('classic');
  });

  it('falls back to a reverse card when the explicit mode has no usable collocation', () => {
    expect(pickCardMode(rain, 'collocationCloze')).toBe('collocationCloze');
    expect(pickCardMode(makeWord({ id: 'x', word: 'rain' }), 'collocationCloze')).toBe('reverse');
  });
});

describe('applyRatingLocally and leech detection', () => {
  const mode = { relearn: false, cardMode: 'classic' as CardMode };

  it('mirrors the server: a learning step keeps the card dateless and a lapse counts and keeps 30%', () => {
    const fresh = makeWord({ id: 'n', status: 'new' });
    const stepped = applyRatingLocally(fresh, 'good', mode);
    expect(stepped).toMatchObject({ intervalDays: 0, repetitions: 0, status: 'learning', lapses: 0 });
    expect(sessionRequeueGap(fresh, 'good', { relearn: false, practiceOnly: false })).toBe(LEARNING_STEP_GAP);

    const mature = makeWord({ id: 'm', intervalDays: 30, repetitions: 5, lapses: 2 });
    const lapsed = applyRatingLocally(mature, 'forgot', mode);
    expect(lapsed).toMatchObject({ intervalDays: 0, lapses: 3, lapseIntervalDays: 9, status: 'learning' });
    expect(lapsed.lastReviewedAt).toBeDefined();
    expect(sessionRequeueGap(mature, 'forgot', { relearn: false, practiceOnly: false })).toBe(RELEARN_GAP.forgot);
    // The word itself (text, notes, ids) is untouched.
    expect(lapsed.word).toBe(mature.word);
  });

  it('counts a productive success only on productive card sides', () => {
    const card = makeWord({ id: 'p', intervalDays: 3, repetitions: 2 });
    expect(applyRatingLocally(card, 'good', { relearn: false, cardMode: 'reverse' }).productiveSuccesses).toBe(1);
    expect(applyRatingLocally(card, 'good', mode).productiveSuccesses).toBe(0);
  });

  it('flags a card only when the Forgot pushed its lapses to the threshold', () => {
    const before = makeWord({ id: 'l', intervalDays: 10, repetitions: 3, lapses: 3 });
    const after = applyRatingLocally(before, 'forgot', mode);
    expect(reachesLeechThreshold(before, after, 4)).toBe(true);
    expect(reachesLeechThreshold(before, after, 6)).toBe(false);
    expect(reachesLeechThreshold(before, after, null)).toBe(false);
    // Already past the threshold without a new lapse (e.g. a Forgot on a learning card): no new pause.
    const learning = makeWord({ id: 'k', intervalDays: 0, lapses: 5 });
    expect(reachesLeechThreshold(learning, applyRatingLocally(learning, 'forgot', mode), 4)).toBe(false);
  });
});

describe('splitByWord', () => {
  it('highlights the word inside a collocation and leaves other text alone', () => {
    expect(splitByWord('heavy rain', 'rain')).toEqual([{ text: 'heavy ', isWord: false }, { text: 'rain', isWord: true }]);
    expect(splitByWord('drizzle', 'rain')).toEqual([{ text: 'drizzle', isWord: false }]);
    expect(splitByWord('  ', 'rain')).toEqual([]);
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

describe('createSendQueue', () => {
  const deferred = () => {
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };

  it('sends jobs one at a time, in order, without blocking the caller', async () => {
    const gates = [deferred(), deferred(), deferred()];
    const started: number[] = [];
    const queue = createSendQueue<number>((job) => { started.push(job); return gates[job].promise; }, () => undefined);
    queue.push(0);
    queue.push(1);
    queue.push(2);
    expect(started).toEqual([0]);
    expect(queue.size()).toBe(3);
    gates[0].resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(started).toEqual([0, 1]);
    gates[1].resolve();
    gates[2].resolve();
    await expect(queue.settle()).resolves.toBe(true);
    expect(started).toEqual([0, 1, 2]);
    expect(queue.size()).toBe(0);
  });

  it('drops everything behind a failed job and hands that job back', async () => {
    const sent: string[] = [];
    const failures: Array<{ job: string; error: unknown }> = [];
    const queue = createSendQueue<string>(async (job) => {
      if (job === 'b') throw new Error('stale');
      sent.push(job);
    }, (job, error) => failures.push({ job, error }));
    queue.push('a');
    queue.push('b');
    queue.push('c');
    await expect(queue.settle()).resolves.toBe(false);
    expect(sent).toEqual(['a']);
    expect(failures).toHaveLength(1);
    expect(failures[0].job).toBe('b');
    expect((failures[0].error as Error).message).toBe('stale');
    expect(queue.size()).toBe(0);
    // The queue is usable again once the deck has rewound.
    queue.push('d');
    await expect(queue.settle()).resolves.toBe(true);
    expect(sent).toEqual(['a', 'd']);
  });

  it('settles immediately when nothing is queued', async () => {
    const queue = createSendQueue<number>(async () => undefined, () => undefined);
    await expect(queue.settle()).resolves.toBe(true);
  });
});

describe('active clock', () => {
  it('counts only the stretches while running', () => {
    let clock = startClock(1000);
    clock = pauseClock(clock, 4000);
    expect(activeMs(clock, 9000)).toBe(3000);
    clock = resumeClock(clock, 10000);
    expect(activeMs(clock, 12000)).toBe(5000);
  });

  it('ignores repeated pause or resume calls and can start paused', () => {
    let clock = startClock(0, false);
    expect(activeMs(clock, 500)).toBe(0);
    clock = resumeClock(clock, 500);
    clock = resumeClock(clock, 900);
    clock = pauseClock(clock, 1500);
    clock = pauseClock(clock, 2500);
    expect(activeMs(clock, 9000)).toBe(1000);
  });
});

describe('session summary helpers', () => {
  it('lists each missed word once, in the order it was first missed', () => {
    const a = makeWord({ id: 'a' });
    const b = makeWord({ id: 'b' });
    const c = makeWord({ id: 'c' });
    const items = [
      { vocab: a, relearn: false },
      { vocab: b, relearn: false },
      { vocab: c, relearn: false },
      { vocab: b, relearn: true },
      { vocab: a, relearn: true },
      { vocab: b, relearn: true },
    ];
    expect(wordsToRevisit(items).map((word) => word.id)).toEqual(['b', 'a']);
    expect(wordsToRevisit([{ vocab: c, relearn: false }])).toEqual([]);
  });

  it('does not list a learning step, which repeats a card that was recalled', () => {
    const a = makeWord({ id: 'a' });
    const b = makeWord({ id: 'b' });
    const items = [
      { vocab: a, relearn: false },
      { vocab: b, relearn: false },
      { vocab: a, relearn: true, learningStep: true },
      { vocab: b, relearn: true },
    ];
    expect(wordsToRevisit(items).map((word) => word.id)).toEqual(['b']);
  });

  it('builds the quiz deep link from the word ids', () => {
    expect(quizLink(['id-1', 'id-2'])).toBe('/quiz?ids=id-1,id-2');
  });
});
