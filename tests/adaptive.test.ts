import { describe, it, expect } from 'vitest';
import { focusFor, hintsFor, isNextDayCheck, profilesFor, readTrials, spellingError, type Profile, type Skill } from '@/lib/adaptive';
import { advance, answerCheck, beginLearning, giveHint, learningOutcomes, MAX_CHECKS, resumeLearning, silence, type LearningSession } from '@/lib/learning';
import type { QuizResult } from '@/types';
import { makeWord } from './fixtures';

const word = makeWord({ id: crypto.randomUUID(), word: 'affect', meaning: 'influence', example: 'It affected me.', collocations: ['affect', 'affect demand'] });
const peer = makeWord({ id: crypto.randomUUID(), word: 'effect', meaning: 'result' });
const weak = (skill: Skill) => new Map<string, Profile>([[word.id, { [skill]: [{ skill, outcome: 'miss' }] }]]);
const pass = (s: LearningSession) => advance(answerCheck(s, s.check!.missing || s.check!.correctAnswer));
const start = (skill: Skill) => beginLearning('a', [word], false, { profiles: weak(skill), audio: true });

describe('Adaptive Learning', () => {
  it('reads legacy history without guessing untested skills or counting flagged or terminal answers twice', () => {
    const answer = { mode: 'typing', correct: true, flagged: false, hinted: false, vocabularyId: word.id };
    const history = [{ answers: [
      { ...answer, flagged: true }, { ...answer, mode: 'unknown' },
      { ...answer, mode: 'dictation', hinted: true },
      { ...answer, adaptive: [{ skill: 'spelling', outcome: 'miss' }, { skill: 'spelling', outcome: 'pass' }] },
    ] }] as QuizResult[];
    const p = profilesFor(history).get(word.id)!;
    expect(p.recall).toBeUndefined();
    expect(p.listening?.[0].outcome).toBe('help');
    expect(p.spelling?.map(t => t.outcome)).toEqual(['pass', 'miss']);
    expect(focusFor(p, ['spelling'])).toBe('spelling');
    p.spelling!.unshift({ skill: 'spelling', outcome: 'pass' });
    expect(focusFor(p, ['spelling'])).toBeUndefined();
    expect(readTrials([null, { skill: '__proto__' }, { skill: 'recall', outcome: 'pass', peer: 'text', response: 'private' }]))
      .toEqual([{ skill: 'recall', outcome: 'pass' }]);
    expect(readTrials('invalid')).toBeUndefined();
  });

  it('uses a genuine collocation, exact inflected form, or letter gaps before unaided recall', () => {
    const phrase = start('phrase');
    expect(phrase.check?.prompt).toBe('_____ demand');
    expect(start('context').check?.correctAnswer).toBe('affected');
    expect(start('spelling').check?.mask).toBeTruthy();
    const final = pass(phrase);
    expect(final.results).toHaveLength(0);
    expect(final.queue[0].round).toBe('final');
    expect(giveHint(final)).toBe(final);
    const done = pass(final);
    expect(learningOutcomes(done, [word]).answers[0].adaptive?.map(t => t.skill)).toEqual(['phrase', 'recall']);
    expect(learningOutcomes(done, [{ ...word, collocations: [] }]).reviews).toEqual([]);
  });

  it('caps hints, persists help across reloads and never scores a hint alone', () => {
    let s = start('context');
    for (let i = 0; i < 4; i++) s = giveHint(s);
    expect(s.hintLevel).toBe(3);
    expect(hintsFor(s.check!, word.meaning, word.wordType).join(' ')).not.toContain(s.check!.correctAnswer);
    s = pass(JSON.parse(JSON.stringify(s)));
    expect(learningOutcomes(s, [word]).reviews).toEqual([]);
    expect(learningOutcomes(pass(s), [word]).reviews[0].rating).toBe('hard');
  });

  it('diagnoses single edits and masks exactly the transposed letters on retry', () => {
    const s = beginLearning('a', [word], false, {});
    for (const [text, action] of [['afect','Add'], ['afffect','Remove'], ['affact','Use'], ['affcet','Swap']])
      expect(spellingError(s.check!, text)?.message).toContain(action);
    expect(spellingError(s.check!, 'xxxx')).toBeUndefined();
    const retry = advance(answerCheck(s, 'affcet'));
    expect(retry.check).toMatchObject({ mask: 'aff__t', missing: 'ec' });
    expect(answerCheck(retry, 'ea').feedback?.spelling?.positions).toEqual([4]);
    const done = pass(pass(retry));
    const { reviews, answers } = learningOutcomes(done, [word]);
    expect(reviews.map(r => r.rating)).toEqual(['hard']);
    expect(answers[0].adaptive?.filter(t => t.round)).toEqual([{ round: 'final', skill: 'recall', outcome: 'miss' }]);
  });

  it('contrasts a real mix-up, carries the peer ID across sessions and removes inactive peers', () => {
    let s = beginLearning('a', [word, peer], false, {});
    s = answerCheck(s, 'effect');
    expect(s.feedback?.peer).toBe(1);
    s = pass(advance(s));
    expect(s.queue[0].stage).toBe('contrast');
    expect(new Set(s.check?.options)).toEqual(new Set(['affect','effect']));
    const resumed = resumeLearning(s, new Set([word.id]));
    expect(resumed.check?.options).toEqual([]);
    const result = pass(pass(s));
    const trials = learningOutcomes(result, [word, peer]).answers.find(a => a.question.vocab.id === word.id)!.adaptive!;
    expect(trials[0].peer).toBe(peer.id);
    const profiles = new Map<string, Profile>([[word.id, { recall: [trials[0]] }]]);
    expect(beginLearning('a', [word, peer], false, { profiles }).queue[0].stage).toBe('contrast');
    expect(beginLearning('a', [word], false, { profiles }).queue[0].stage).toBe('recall');
  });

  it('allows silent fallback without an attempt, a penalty or a phantom listening pass', () => {
    const s = start('listening');
    expect(s.check?.type).toBe('dictation');
    const silent = silence(s);
    expect(silent.questions).toBe(0);
    expect(silent.check?.type).not.toBe('dictation');
    expect(pass(silent).results[0].trials?.map(t => t.skill)).toEqual(['recall']);
    expect(pass(pass(s)).results[0].trials?.map(t => t.skill)).toEqual(['listening', 'recall']);
    expect(silence(answerCheck(s, 'wrong')).feedback?.correct).toBe(false);
  });

  it('alternates listening choices and dictation without revealing words or awarding a voice-only pass', () => {
    const fresh = [word, peer].map(w => ({ ...w, status: 'new' as const }));
    let s = beginLearning('a', fresh, false, { audio: true });
    const types = new Set();
    while (!s.finished) {
      if (!s.check) { s = advance(s); continue; }
      types.add(s.check.type);
      if (s.check.type === 'listening') {
        expect(s.check.options).toHaveLength(2);
        expect(s.check.prompt).not.toContain(s.check.correctAnswer);
        expect(silence(s).check?.type).not.toBe('listening');
      }
      s = pass(s);
    }
    expect(types.has('dictation')).toBe(true);
    expect(types.has('listening')).toBe(true);
    expect(learningOutcomes(s, fresh).answers.every(a => a.question.type === 'typing')).toBe(true);
  });

  it('keeps a Phase 1 draft intact, including existing hints and the current prompt', () => {
    const legacy = beginLearning('a', [word, peer], false);
    const raw = JSON.stringify({ ...legacy, hinted: true });
    const draft = resumeLearning(JSON.parse(raw), new Set([word.id, peer.id]));
    expect(JSON.stringify(draft)).toBe(raw);
    expect(draft.adaptive).toBeUndefined();
    expect(draft.check).toEqual(legacy.check);
    expect(pass(draft).results).toHaveLength(0);
    expect(giveHint(draft).hintLevel).toBe(2);
  });

  it('uses local yesterday only when due, with no hint, extra review, or practice write', () => {
    const now = new Date(2026, 0, 1, 0, 5);
    const yesterday = { ...word, lastReviewedAt: new Date(2025, 11, 31, 23, 30).toISOString() };
    expect(isNextDayCheck(yesterday, now)).toBe(true);
    expect(isNextDayCheck({ ...yesterday, nextReviewAt: new Date(+now + 1).toISOString() }, now)).toBe(false);
    const s = beginLearning('a', [peer, yesterday], false, { now, profiles: weak('spelling') });
    expect(s.queue[0]).toMatchObject({ index: 1, round: 'yesterday', stage: 'recall' });
    expect(giveHint(s)).toBe(s);
    expect(learningOutcomes(pass(s), [peer, yesterday]).reviews).toHaveLength(1);
    const practice = beginLearning('a', [yesterday], true, { now });
    expect(practice.queue[0].round).not.toBe('yesterday');
    expect(learningOutcomes(pass(practice), [yesterday]).answers).toEqual([]);
  });

  it('bounds mixed sessions, protects every unsaved card, and reserves five first attempts for the challenge', () => {
    const words = Array.from({ length: 24 }, (_, i) => makeWord({ id: String(i), word: 'word' + i, status: 'new' }));
    for (const mode of ['pass', 'help', 'fail', 'mixed']) {
      let s = beginLearning('a', words, false, { audio: true });
      while (!s.finished) {
        expect(s.turn).toBeLessThan(words.length * (MAX_CHECKS + 1));
        if (!s.check) s = advance(s);
        else if (mode === 'fail' || (mode === 'mixed' && s.turn % 4 === 0)) s = advance(answerCheck(s, '', true));
        else s = pass(mode === 'help' ? giveHint(s) : s);
        s = JSON.parse(JSON.stringify(s));
      }
      expect(s.results).toHaveLength(words.length);
      const { answers, reviews } = learningOutcomes(s, words);
      expect(new Set(reviews.map(r => r.vocabularyId)).size).toBe(answers.length);
      const finals = answers.flatMap(a => a.adaptive!).filter(t => t.round === 'final');
      expect(finals.length).toBeLessThanOrEqual(5);
      if (mode === 'pass') expect(finals.length).toBe(5);
      expect(learningOutcomes(s, words.map(w => ({ ...w, lastReviewedAt: 'changed' }))).answers).toEqual([]);
    }
  });
});
