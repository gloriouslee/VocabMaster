import { describe, expect, it } from 'vitest';
import {
  NO_WEAKNESS_INFO,
  WEAK_THRESHOLD,
  buildQuestion,
  buildRetryQuestions,
  effectiveLapses,
  quizReviewOutcome,
  quizReviewOutcomes,
  buildQuiz,
  dedupeWords,
  harderType,
  isAnswerCorrect,
  isNearSpelling,
  isTypedType,
  levelBand,
  minimumWords,
  needsSpeech,
  pickDistractors,
  recallStage,
  selectTargets,
  isDueForQuiz,
  isWeakForQuiz,
  typeFor,
  weaknessScore,
  type QuizAnswer,
  type WeaknessInfo,
} from '@/lib/quizBuilder';
import { STARTER_PACK } from '@/lib/starterPack';
import type { WeakWordStats } from '@/types';
import { DAY_MS, makeWord } from './fixtures';

const noInfo = NO_WEAKNESS_INFO;

describe('quiz consistency', () => {
  it('accepts the original span of every starter example for both cloze formats', () => {
    const words = STARTER_PACK.flatMap((topic) => topic.words).map((word) => makeWord({ ...word, id: word.word }));
    for (const word of words) {
      const typed = buildQuestion(word, 'clozeTyping', words, word.id);
      expect(typed.type).toBe('clozeTyping');
      expect(typed.prompt.replace('_____', typed.correctAnswer)).toBe(word.example);
      expect(isAnswerCorrect(typed, typed.correctAnswer)).toBe(true);
      const choice = buildQuestion(word, 'cloze', words, word.id);
      expect(choice.correctAnswer).toBe(typed.correctAnswer);
      expect(choice.options.filter((option) => option === typed.correctAnswer)).toHaveLength(1);
    }
  });

  it('uses the plural from the sentence without offering it twice', () => {
    const peer = makeWord({ id: 'a', word: 'peer', example: 'Children learn from their peers.' });
    const pool = [peer, makeWord({ id: 'b', word: 'Peers' })];
    expect(buildQuestion(peer, 'cloze', pool, 'q').options).toEqual(['peers']);
    expect(isAnswerCorrect(buildQuestion(peer, 'clozeTyping', pool, 'q'), 'Peers')).toBe(true);
    expect(buildQuestion(peer, 'typing', pool, 'q').correctAnswer).toBe('peer');
  });

  it('excludes paused words before deduplication, selection and distractor ranking', () => {
    const paused = makeWord({ id: 'p', status: 'mastered', suspendedAt: new Date().toISOString() });
    const active = makeWord({ id: 'a' });
    expect(dedupeWords([paused, { ...active, word: paused.word }]).map((word) => word.id)).toEqual(['a']);
    for (const source of ['mastered', 'random', 'weak', 'due'] as const) {
      expect(selectTargets([paused], source, 0, noInfo)).toEqual([]);
      expect(buildQuiz([paused, active], { format: 'typing', count: 0, source, onlyIds: new Set(['p']) }, noInfo)).toEqual([]);
    }
    expect(pickDistractors(active, [paused], 'word')).toEqual([]);
  });
});
const stats = (recentLapses: number, goodStreakSinceLapse = 0, openMistakes = 0): WeakWordStats => ({ recentLapses, goodStreakSinceLapse, openMistakes });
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
    for (const question of buildQuiz(pool, { count: 0, source: 'random', format: 'mixed', speech: true }, noInfo)) {
      if (isTypedType(question.type)) {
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
    expect([typeFor(inProgress, 'mixed', 0), typeFor(inProgress, 'mixed', 1), typeFor(inProgress, 'mixed', 2)].sort()).toEqual(['cloze', 'dictation', 'reverse']);
    // A word without a usable example cannot be a cloze, so that slot gives reverse too.
    expect([typeFor(noExample, 'mixed', 0), typeFor(noExample, 'mixed', 1)]).toEqual(['reverse', 'reverse']);
    expect(typeFor(weekOut, 'mixed', 0)).toBe('typing');
    expect(typeFor(mastered, 'mixed', 1)).toBe('typing');
    // Recall alternates between typing from the meaning and typing into the sentence.
    const masteredWithExample = { ...mastered, example: 'The word-m is here.' };
    expect([typeFor(masteredWithExample, 'mixed', 0), typeFor(masteredWithExample, 'mixed', 1)]).toEqual(['typing', 'clozeTyping']);
    // A fixed format is kept, apart from the cloze fallbacks.
    expect(typeFor(mastered, 'mcq', 0)).toBe('mcq');
    expect(typeFor(noExample, 'cloze', 0)).toBe('reverse');
    expect(typeFor(noExample, 'clozeTyping', 0)).toBe('typing');
    expect(typeFor(inProgress, 'clozeTyping', 0)).toBe('clozeTyping');

    for (const question of buildQuiz([fresh, seenOnce, inProgress, noExample, weekOut, mastered], { count: 0, source: 'random', format: 'mixed', speech: true }, noInfo)) {
      const stage = recallStage(question.vocab);
      const allowed = stage === 'recall' ? ['typing', 'clozeTyping'] : stage === 'produce' ? ['reverse', 'cloze', 'dictation'] : ['mcq', 'listening'];
      expect(allowed).toContain(question.type);
    }
  });

  it('swaps the audio formats for silent ones when the device cannot speak', () => {
    const fresh = makeWord({ id: 'n', status: 'new', repetitions: 0, intervalDays: 0 });
    const inProgress = makeWord({ id: 'p', status: 'learning', repetitions: 3, intervalDays: 4 });
    expect(typeFor(fresh, 'mixed', 1, { speech: true })).toBe('listening');
    expect(typeFor(fresh, 'mixed', 1, { speech: false })).toBe('mcq');
    expect(typeFor(inProgress, 'mixed', 2, { speech: true })).toBe('dictation');
    expect(typeFor(inProgress, 'mixed', 2, { speech: false })).toBe('typing');
    expect(typeFor(fresh, 'listening', 0, { speech: false })).toBe('mcq');
    expect(typeFor(fresh, 'dictation', 0, { speech: false })).toBe('typing');
    for (const question of buildQuiz(pool, { count: 0, source: 'random', format: 'mixed', speech: false }, noInfo)) {
      expect(['listening', 'dictation']).not.toContain(question.type);
    }
    expect(needsSpeech('listening')).toBe(true);
    expect(needsSpeech('dictation')).toBe(true);
    expect(needsSpeech('mixed')).toBe(false);
    expect(needsSpeech('typing')).toBe(false);
  });

  it('builds dictation and typed-blank questions without options', () => {
    const word = makeWord({ id: 'd', word: 'collapse', meaning: 'sup do', phonetic: '/kəˈlæps/', example: 'The roof may collapse.' });
    const dictation = buildQuestion(word, 'dictation', pool, 'd');
    expect(dictation.audioText).toBe('collapse');
    expect(dictation.correctAnswer).toBe('collapse');
    expect(dictation.options).toEqual([]);
    // The meaning is only offered on request, so the learner spells what they hear first.
    expect(dictation.hint).toBe('sup do');
    expect(dictation.prompt).not.toContain('collapse');

    const clozeTyping = buildQuestion(word, 'clozeTyping', pool, 'c');
    expect(clozeTyping.prompt).toBe('The roof may _____.');
    expect(clozeTyping.subPrompt).toBe('sup do');
    expect(clozeTyping.hint).toBe('/kəˈlæps/');
    expect(clozeTyping.options).toEqual([]);
    expect(buildQuestion({ ...word, phonetic: undefined }, 'clozeTyping', pool, 'c2').hint).toBeUndefined();

    // Both are graded like typing: loosely, and with near-miss detection.
    expect(isAnswerCorrect(dictation, ' COLLAPSE ')).toBe(true);
    expect(isAnswerCorrect(clozeTyping, 'collapse')).toBe(true);
    expect(isNearSpelling(clozeTyping, 'colapse')).toBe(true);
    expect(isNearSpelling(dictation, 'colapse')).toBe(true);
    expect(isTypedType('typing') && isTypedType('dictation') && isTypedType('clozeTyping')).toBe(true);
    expect(isTypedType('mcq') || isTypedType('listening') || isTypedType('cloze')).toBe(false);
  });

  it('needs only one word for typed formats and four for choice formats', () => {
    expect(minimumWords('typing')).toBe(1);
    expect(minimumWords('dictation')).toBe(1);
    expect(minimumWords('clozeTyping')).toBe(1);
    expect(minimumWords('mixed')).toBe(1);
    expect(minimumWords('listening')).toBe(4);
    expect(minimumWords('cloze')).toBe(4);
  });

  it('keeps tiny mixed decks playable and never hands out a single correct option', () => {
    const options = { count: 0, source: 'random', format: 'mixed' } as const;
    const [small] = buildQuiz([pool[0]], options, noInfo);
    expect(small.type).toBe('typing');
    const sameMeaning = pool.map(word => ({ ...word, meaning: 'shared' }));
    expect(buildQuiz(sameMeaning, { ...options, format: 'mcq' }, noInfo).every(q => q.type === 'typing')).toBe(true);
    const missed = { question: buildQuestion(pool[0], 'mcq', pool, 'q'), selectedAnswer: 'bad', isCorrect: false };
    expect(buildRetryQuestions([missed], [pool[0]])[0].type).toBe('typing');
  });

  it('rebuilds missed questions one rung harder with fresh options', () => {
    const withExample = makeWord({ id: 'x', word: 'collapse', meaning: 'sup do', example: 'The roof may collapse.' });
    expect(harderType('mcq', withExample)).toBe('reverse');
    expect(harderType('listening', withExample)).toBe('reverse');
    expect(harderType('reverse', withExample)).toBe('cloze');
    expect(harderType('reverse', pool[2])).toBe('typing');
    expect(harderType('cloze', withExample)).toBe('clozeTyping');
    expect(harderType('clozeTyping', withExample)).toBe('typing');
    expect(harderType('dictation', withExample)).toBe('typing');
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
  const now = Date.now();
  const later = new Date(now + DAY_MS).toISOString();
  const earlier = new Date(now - DAY_MS).toISOString();

  it('scores recent lapses, open quiz mistakes and low ease', () => {
    const word = makeWord({ id: 'w', easeFactor: 2.5, nextReviewAt: later });
    const info: WeaknessInfo = new Map([['w', stats(2, 0, 1)]]);
    expect(weaknessScore(word, info, now)).toBe(7);
    expect(weaknessScore({ ...word, easeFactor: 2.0 }, info, now)).toBe(8);
    // A word the server has no row for only scores on ease.
    expect(weaknessScore(word, noInfo, now)).toBe(0);
    expect(weaknessScore({ ...word, easeFactor: 1.9 }, noInfo, now)).toBeCloseTo(1.2);
  });

  it('forgives one lapse per Good answer since the last lapse', () => {
    expect(effectiveLapses(stats(3, 1))).toBe(2);
    expect(effectiveLapses(stats(2, 5))).toBe(0);
    expect(effectiveLapses(undefined)).toBe(0);
    const word = makeWord({ id: 'w', nextReviewAt: later });
    expect(weaknessScore(word, new Map([['w', stats(3, 1)]]), now)).toBe(4);
    // Fully made up for: no longer weak, even though the lapses are within 60 days.
    expect(weaknessScore(word, new Map([['w', stats(2, 2)]]), now)).toBe(0);
  });

  it('only counts being overdue once the word has slipped at least once', () => {
    const overdue = makeWord({ id: 'w', nextReviewAt: earlier });
    expect(weaknessScore(overdue, noInfo, now)).toBe(0);
    expect(weaknessScore(overdue, new Map([['w', stats(2, 2)]]), now)).toBe(0);
    expect(weaknessScore(overdue, new Map([['w', stats(1)]]), now)).toBe(2.5);
    expect(weaknessScore(overdue, new Map([['w', stats(0, 0, 1)]]), now)).toBe(3.5);
    // A new word cannot be overdue.
    expect(weaknessScore({ ...overdue, status: 'new' }, new Map([['w', stats(1)]]), now)).toBe(2);
  });

  it('selects only weak words, strongest first', () => {
    const info: WeaknessInfo = new Map([['3', stats(4)], ['1', stats(0, 0, 1)], ['4', stats(1, 3)]]);
    const future = new Date(now + 10 * DAY_MS).toISOString();
    const scope = pool.map((word) => ({ ...word, nextReviewAt: future }));
    expect(selectTargets(scope, 'weak', 10, info).map((word) => word.id)).toEqual(['3', '1']);
    expect(WEAK_THRESHOLD).toBe(0.5);
  });

  it('selects due and mastered sets', () => {
    const due = makeWord({ id: 'd', nextReviewAt: new Date(Date.now() - DAY_MS).toISOString() });
    const later = makeWord({ id: 'l', nextReviewAt: new Date(Date.now() + DAY_MS).toISOString(), status: 'mastered' });
    expect(selectTargets([due, later], 'due', 0, noInfo).map((word) => word.id)).toEqual(['d']);
    expect(selectTargets([due, later], 'mastered', 0, noInfo).map((word) => word.id)).toEqual(['l']);
  });

  it('leaves paused words out of the weak and due sources', () => {
    const info: WeaknessInfo = new Map([['p', stats(4)], ['w', stats(4)]]);
    const paused = makeWord({ id: 'p', suspendedAt: earlier, nextReviewAt: earlier });
    const active = makeWord({ id: 'w', nextReviewAt: earlier });
    expect(isWeakForQuiz(paused, info, now)).toBe(false);
    expect(isWeakForQuiz(active, info, now)).toBe(true);
    expect(isDueForQuiz(paused, now)).toBe(false);
    expect(isDueForQuiz(active, now)).toBe(true);
    expect(selectTargets([paused, active], 'weak', 0, info).map((word) => word.id)).toEqual(['w']);
    expect(selectTargets([paused, active], 'due', 0, info).map((word) => word.id)).toEqual(['w']);
    expect(selectTargets([paused, active], 'random', 0, info)).toEqual([active]);
  });
});

describe('quiz review outcomes', () => {
  const now = Date.now();
  const due = makeWord({ id: 'due', word: 'collapse', meaning: 'sup do', status: 'learning', intervalDays: 4, nextReviewAt: new Date(now - DAY_MS).toISOString(), example: 'The roof may collapse.' });
  const notDue = makeWord({ id: 'later', word: 'collapse', meaning: 'sup do', status: 'learning', intervalDays: 4, nextReviewAt: new Date(now + 3 * DAY_MS).toISOString() });
  const fresh = makeWord({ id: 'fresh', word: 'collapse', meaning: 'sup do', status: 'new', intervalDays: 0, nextReviewAt: new Date(now + DAY_MS).toISOString() });
  const ask = (vocab: typeof due, type: Parameters<typeof buildQuestion>[1], selectedAnswer: string): QuizAnswer => {
    const question = buildQuestion(vocab, type, pool, `${vocab.id}-${type}`);
    return { question, selectedAnswer, isCorrect: selectedAnswer === question.correctAnswer };
  };
  const rating = (answer: QuizAnswer) => quizReviewOutcome(answer, now)?.rating ?? null;

  it('counts a correct typed answer as Good and records the format', () => {
    expect(quizReviewOutcome(ask(due, 'typing', 'collapse'), now)).toEqual({ vocabularyId: 'due', rating: 'good', cardMode: 'typing' });
    expect(rating(ask(notDue, 'dictation', 'collapse'))).toBeNull();
    expect(rating(ask(notDue, 'typing', 'colapse'))).toBeNull();
    expect(rating({ ...ask(due, 'typing', 'collapse'), hinted: true })).toBeNull();
    expect(rating({ ...ask(fresh, 'typing', 'xyz'), flagged: true })).toBeNull();
    expect(rating(ask(due, 'clozeTyping', 'collapse'))).toBe('good');
    expect(quizReviewOutcome(ask(fresh, 'clozeTyping', 'collapse'), now)?.cardMode).toBe('clozeTyping');
  });

  it('counts a correct choice as Hard only on a due word, so the due pile shrinks', () => {
    expect(rating(ask(due, 'mcq', 'sup do'))).toBe('hard');
    expect(rating(ask(due, 'reverse', 'collapse'))).toBe('hard');
    expect(rating(ask(due, 'listening', 'collapse'))).toBe('hard');
    expect(rating(ask(notDue, 'mcq', 'sup do'))).toBeNull();
    expect(rating(ask(fresh, 'reverse', 'collapse'))).toBeNull();
  });

  it('treats a near-miss spelling as Hard', () => {
    expect(rating(ask(due, 'typing', 'colapse'))).toBe('hard');
    expect(rating(ask(fresh, 'clozeTyping', 'collapsee'))).toBe('hard');
  });

  it('only logs listening and dictation misses as mistakes', () => {
    expect(rating(ask(due, 'listening', 'ground'))).toBeNull();
    expect(rating(ask(due, 'dictation', 'colapse'))).toBeNull();
    expect(rating(ask(fresh, 'dictation', 'xyz'))).toBeNull();
  });

  it('rechecks a word missed before it was due and marks a due or new word as Forgot', () => {
    expect(rating(ask(notDue, 'mcq', 'mat dat'))).toBe('recheck');
    expect(rating(ask(notDue, 'typing', 'ground'))).toBe('recheck');
    expect(rating(ask(due, 'mcq', 'mat dat'))).toBe('forgot');
    expect(rating(ask(fresh, 'typing', 'ground'))).toBe('forgot');
  });

  it('keeps the most conservative outcome when a word is asked more than once', () => {
    expect(quizReviewOutcomes([ask(due, 'mcq', 'sup do'), ask(due, 'typing', 'collapse')], now).map((outcome) => outcome.rating)).toEqual(['hard']);
    expect(quizReviewOutcomes([ask(due, 'typing', 'collapse'), ask(due, 'cloze', 'ground')], now).map((outcome) => outcome.rating)).toEqual(['forgot']);
    expect(quizReviewOutcomes([ask(notDue, 'typing', 'collapse'), ask(notDue, 'mcq', 'mat dat')], now).map((outcome) => outcome.rating)).toEqual(['recheck']);
    // Answers that change nothing never appear, and each word is listed once.
    expect(quizReviewOutcomes([ask(notDue, 'mcq', 'sup do'), ask(fresh, 'listening', 'ground')], now)).toEqual([]);
    expect(quizReviewOutcomes([ask(due, 'typing', 'collapse'), ask(fresh, 'typing', 'collapse')], now).map((outcome) => outcome.vocabularyId)).toEqual(['due', 'fresh']);
  });

  it('quizzes only the linked words while drawing options from the whole scope', () => {
    const questions = buildQuiz(pool, { count: 0, source: 'random', format: 'mcq', onlyIds: new Set(['2', '4']) }, noInfo);
    expect(questions.map((question) => question.vocab.id).sort()).toEqual(['2', '4']);
    for (const question of questions) expect(question.options).toHaveLength(4);
  });
});
