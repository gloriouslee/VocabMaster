import { describe, expect, it } from 'vitest';
import {
  buildQuestion,
  buildRetryQuestions,
  quizReviewOutcomes,
  buildQuiz,
  dedupeWords,
  harderType,
  isAnswerCorrect,
  isNearSpelling,
  levelBand,
  pickDistractors,
  recallStage,
  selectTargets,
  typeFor,
  weaknessScore,
  type WeaknessInfo,
} from '@/lib/quizBuilder';
import { DAY_MS, makeWord } from './fixtures';

const noInfo: WeaknessInfo = { lapses: new Map(), mistakes: new Map() };
const pool = [
  makeWord({ id: '1', word: 'affect', meaning: 'tac dong', wordType: 'verb', example: 'It will affect everyone.' }),
  makeWord({ id: '2', word: 'effect', meaning: 'ket qua', wordType: 'noun', example: 'The effect was huge.' }),
  makeWord({ id: '3', word: 'afford', meaning: 'du kha nang', wordType: 'verb' }),
  makeWord({ id: '4', word: 'ground', meaning: 'mat dat', wordType: 'noun' }),
  makeWord({ id: '5', word: 'collapse', meaning: 'sup do', wordType: 'verb' }),
  makeWord({ id: '6', word: 'Affect', meaning: 'duplicate', wordType: 'verb' }),
];

describe('quiz building', () => {
  it('removes duplicate words ignoring case', () => {
    expect(dedupeWords(pool)).toHaveLength(5);
  });

  it('builds options that contain the answer once, without duplicates', () => {
    for (const question of buildQuiz(pool, { count: 0, source: 'random', format: 'mixed' }, noInfo)) {
      if (question.type === 'typing') {
        expect(question.options).toEqual([]);
        continue;
      }
      expect(new Set(question.options).size).toBe(question.options.length);
      expect(question.options.filter((option) => option === question.correctAnswer)).toHaveLength(1);
      expect(question.options).toHaveLength(4);
    }
  });

  it('prefers distractors with the same word type and similar spelling', () => {
    const [first] = pickDistractors(pool[0], pool, 'word', 1);
    expect(['afford', 'effect']).toContain(first);
  });

  it('never offers a synonym with the same meaning as a wrong word option', () => {
    const target = makeWord({ id: 't', word: 'big', meaning: 'to lớn' });
    const synonym = makeWord({ id: 's', word: 'large', meaning: 'To  lớn' });
    const others = ['small', 'fast', 'slow', 'cold'].map((word, index) => makeWord({ id: `o${index}`, word, meaning: `m${index}` }));
    for (let round = 0; round < 10; round += 1) {
      expect(pickDistractors(target, [target, synonym, ...others], 'word')).not.toContain('large');
    }
    // The same guard applies to meanings: another sense of the same word is also a correct answer.
    const sense = makeWord({ id: 'sense', word: 'Big', meaning: 'quan trọng' });
    for (let round = 0; round < 10; round += 1) {
      expect(pickDistractors(target, [target, sense, ...others], 'meaning')).not.toContain('quan trọng');
    }
  });

  it('prefers distractors at the same level and discourages ones more than a band away', () => {
    const target = makeWord({ id: 't', word: 'aaaa', meaning: 'xxxxx', level: 'Band 7.0' });
    const sameBand = makeWord({ id: 'same', word: 'bbbb', meaning: 'yyyyy', level: 'Band 7.0' });
    const farBand = makeWord({ id: 'far', word: 'cccc', meaning: 'zzzzz', level: 'Band 5.0' });
    for (let round = 0; round < 10; round += 1) {
      expect(pickDistractors(target, [target, farBand, sameBand], 'meaning', 1)).toEqual(['yyyyy']);
    }
  });

  it('reads IELTS bands and CEFR levels, and ignores unknown labels', () => {
    expect(levelBand('Band 7.0')).toBe(7);
    expect(levelBand('band7.5')).toBe(7.5);
    expect(levelBand('B2')).toBe(6);
    expect(levelBand('c1')).toBe(7);
    expect(levelBand('advanced')).toBeNull();
    expect(levelBand(undefined)).toBeNull();
  });

  it('ranks listening distractors by sound, other word distractors by spelling', () => {
    const target = makeWord({ id: 't', word: 'affect', phonetic: '/əˈfekt/' });
    const soundAlike = makeWord({ id: 'sound', word: 'zzzzzz', phonetic: '/ə.fekt/' });
    const lookAlike = makeWord({ id: 'look', word: 'effect', phonetic: '/ˈɡraʊnd/' });
    for (let round = 0; round < 10; round += 1) {
      expect(pickDistractors(target, [target, soundAlike, lookAlike], 'word', 1, { bySound: true })).toEqual(['zzzzzz']);
      expect(pickDistractors(target, [target, soundAlike, lookAlike], 'word', 1)).toEqual(['effect']);
    }
    // Listening questions use the sound ranking.
    const listening = buildQuestion(target, 'listening', [target, soundAlike, lookAlike], 'l');
    expect(listening.options).toHaveLength(3);
    expect(listening.options).toContain('zzzzzz');
  });

  it('falls back to reverse questions when a cloze has no example sentence', () => {
    for (const question of buildQuiz(pool, { count: 0, source: 'random', format: 'cloze' }, noInfo)) {
      expect(question.type).toBe(question.vocab.example ? 'cloze' : 'reverse');
    }
  });

  it('picks mixed-mode formats from how well each word is known', () => {
    const fresh = makeWord({ id: 'n', status: 'new', repetitions: 0, intervalDays: 0 });
    const seenOnce = makeWord({ id: 'o', status: 'learning', repetitions: 1, intervalDays: 1 });
    const inProgress = makeWord({ id: 'p', status: 'learning', repetitions: 3, intervalDays: 4, example: 'The word-p is here.' });
    const noExample = makeWord({ id: 'e', status: 'learning', repetitions: 2, intervalDays: 2 });
    const weekOut = makeWord({ id: 'w', status: 'learning', repetitions: 4, intervalDays: 7 });
    const mastered = makeWord({ id: 'm', status: 'mastered', repetitions: 8, intervalDays: 30 });

    expect(recallStage(fresh)).toBe('recognise');
    expect(recallStage(inProgress)).toBe('produce');
    expect(recallStage(mastered)).toBe('recall');

    expect([typeFor(fresh, 'mixed', 0), typeFor(fresh, 'mixed', 1)].sort()).toEqual(['listening', 'mcq']);
    expect(['mcq', 'listening']).toContain(typeFor(seenOnce, 'mixed', 3));
    expect([typeFor(inProgress, 'mixed', 0), typeFor(inProgress, 'mixed', 1)].sort()).toEqual(['cloze', 'reverse']);
    // A word without a usable example cannot be a cloze, so both slots give reverse.
    expect([typeFor(noExample, 'mixed', 0), typeFor(noExample, 'mixed', 1)]).toEqual(['reverse', 'reverse']);
    expect(typeFor(weekOut, 'mixed', 0)).toBe('typing');
    expect(typeFor(mastered, 'mixed', 1)).toBe('typing');
    // A fixed format is kept, apart from the cloze fallback.
    expect(typeFor(mastered, 'mcq', 0)).toBe('mcq');
    expect(typeFor(noExample, 'cloze', 0)).toBe('reverse');

    for (const question of buildQuiz([fresh, seenOnce, inProgress, noExample, weekOut, mastered], { count: 0, source: 'random', format: 'mixed' }, noInfo)) {
      const stage = recallStage(question.vocab);
      const allowed = stage === 'recall' ? ['typing'] : stage === 'produce' ? ['reverse', 'cloze'] : ['mcq', 'listening'];
      expect(allowed).toContain(question.type);
    }
  });

  it('rebuilds missed questions one rung harder with fresh options', () => {
    const withExample = makeWord({ id: 'x', word: 'collapse', meaning: 'sup do', example: 'The roof may collapse.' });
    expect(harderType('mcq', withExample)).toBe('reverse');
    expect(harderType('listening', withExample)).toBe('reverse');
    expect(harderType('reverse', withExample)).toBe('cloze');
    expect(harderType('reverse', pool[2])).toBe('typing');
    expect(harderType('cloze', withExample)).toBe('typing');
    expect(harderType('typing', withExample)).toBe('typing');

    const mcq = buildQuestion(pool[0], 'mcq', pool, 'q-0');
    const typing = buildQuestion(pool[1], 'typing', pool, 'q-1');
    const retry = buildRetryQuestions([
      { question: mcq, selectedAnswer: 'wrong', isCorrect: false },
      { question: typing, selectedAnswer: typing.correctAnswer, isCorrect: true },
      { question: buildQuestion(pool[2], 'reverse', pool, 'q-2'), selectedAnswer: 'wrong', isCorrect: false },
    ], pool);
    expect(retry.map((question) => [question.id, question.type, question.vocab.id])).toEqual([
      ['retry-0', 'reverse', '1'],
      ['retry-1', 'typing', '3'],
    ]);
    // The reverse question asks for the word, with wrong options drawn from the pool again.
    expect(retry[0].correctAnswer).toBe('affect');
    expect(retry[0].options).toHaveLength(4);
    expect(retry[0].options.filter((option) => option === 'affect')).toHaveLength(1);
    expect(retry[0].options).not.toEqual(mcq.options);
    expect(retry[1].options).toEqual([]);
  });

  it('grades typed answers ignoring case and spacing, exact match for choices', () => {
    const typing = buildQuiz(pool, { count: 1, source: 'random', format: 'typing' }, noInfo)[0];
    expect(isAnswerCorrect(typing, `  ${typing.correctAnswer.toUpperCase()} `)).toBe(true);
    expect(isAnswerCorrect(typing, 'nonsense')).toBe(false);
    const choice = buildQuiz(pool, { count: 1, source: 'random', format: 'reverse' }, noInfo)[0];
    expect(isAnswerCorrect(choice, choice.correctAnswer)).toBe(true);
    expect(isAnswerCorrect(choice, `${choice.correctAnswer}x`)).toBe(false);
  });

  it('grades typed answers ignoring accents, in both directions', () => {
    const typing = buildQuiz(pool, { count: 1, source: 'random', format: 'typing' }, noInfo)[0];
    const cafe = { ...typing, correctAnswer: 'café' };
    expect(isAnswerCorrect(cafe, 'cafe')).toBe(true);
    expect(isAnswerCorrect(cafe, 'CAFÉ')).toBe(true);
    const vietnamese = { ...typing, correctAnswer: 'giảm nhẹ' };
    expect(isAnswerCorrect(vietnamese, 'giam nhe')).toBe(true);
    expect(isAnswerCorrect({ ...typing, correctAnswer: 'giam nhe' }, 'giảm nhẹ')).toBe(true);
    expect(isAnswerCorrect(vietnamese, 'giam')).toBe(false);
    // Choice questions still need the exact option text.
    expect(isAnswerCorrect({ ...cafe, type: 'reverse' }, 'cafe')).toBe(false);
  });

  it('treats a missing accent as correct, not as a near miss, and still spots one-letter slips', () => {
    const typing = buildQuiz(pool, { count: 1, source: 'random', format: 'typing' }, noInfo)[0];
    const naive = { ...typing, correctAnswer: 'naïve' };
    expect(isNearSpelling(naive, 'naive')).toBe(false);
    expect(isNearSpelling(naive, 'naivee')).toBe(true);
    expect(isNearSpelling(naive, 'nave')).toBe(true);
    expect(isNearSpelling(naive, 'novel')).toBe(false);
  });
});

describe('weak word selection', () => {
  it('scores lapses, mistakes and low ease, and ignores old lapses once mastered', () => {
    const word = makeWord({ id: 'w', easeFactor: 2.5, nextReviewAt: new Date(Date.now() + DAY_MS).toISOString() });
    const info: WeaknessInfo = { lapses: new Map([['w', 2]]), mistakes: new Map([['w', 1]]) };
    expect(weaknessScore(word, info)).toBe(7);
    expect(weaknessScore({ ...word, status: 'mastered' }, info)).toBe(3);
  });

  it('selects only weak words, strongest first', () => {
    const info: WeaknessInfo = { lapses: new Map([['3', 4]]), mistakes: new Map([['1', 1]]) };
    const future = new Date(Date.now() + 10 * DAY_MS).toISOString();
    const scope = pool.map((word) => ({ ...word, nextReviewAt: future }));
    expect(selectTargets(scope, 'weak', 10, info).map((word) => word.id)).toEqual(['3', '1']);
  });

  it('selects due and mastered sets', () => {
    const due = makeWord({ id: 'd', nextReviewAt: new Date(Date.now() - DAY_MS).toISOString() });
    const later = makeWord({ id: 'l', nextReviewAt: new Date(Date.now() + DAY_MS).toISOString(), status: 'mastered' });
    expect(selectTargets([due, later], 'due', 0, noInfo).map((word) => word.id)).toEqual(['d']);
    expect(selectTargets([due, later], 'mastered', 0, noInfo).map((word) => word.id)).toEqual(['l']);
  });
});

it('only promotes typed recall and conservatively retains any failure per word', () => {
  const choice = buildQuestion(pool[0], 'mcq', pool, 'choice');
  const typing = buildQuestion(pool[0], 'typing', pool, 'typing');
  expect(quizReviewOutcomes([{ question: choice, selectedAnswer: choice.correctAnswer, isCorrect: true }])).toEqual([]);
  expect(quizReviewOutcomes([{ question: typing, selectedAnswer: typing.correctAnswer, isCorrect: true }])).toEqual([{ vocabularyId: pool[0].id, rating: 'good' }]);
  expect(quizReviewOutcomes([
    { question: choice, selectedAnswer: 'wrong', isCorrect: false },
    { question: typing, selectedAnswer: typing.correctAnswer, isCorrect: true },
  ])).toEqual([{ vocabularyId: pool[0].id, rating: 'forgot' }]);
});
