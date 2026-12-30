import { describe, expect, it } from 'vitest';
import { category, insights, spellingGap } from '@/lib/repairs';
import { checks } from '@/lib/grammar/checks';
import { lessons } from '@/lib/grammar/lessons';
import { topics } from '@/lib/grammar/catalog';
import { makeWord } from './fixtures';
import type { MistakeLog, QuizResult } from '@/types';

const mistake: MistakeLog = { id:'m', word:'mitigate', vocabularyId:'a', meaning:'reduce',
  userAnswer:'mitigete', correctAnswer:'mitigate', createdAt:'', resolved:false, questionType:'typing' };
const words = [makeWord({id:'a'}), makeWord({id:'b'}), makeWord({id:'c', suspendedAt:'yesterday'})];
const answer = { mode:'cloze', vocabularyId:'a', correct:true, hinted:false, flagged:false };
const result: QuizResult = {id:'r', createdAt:'', scorePercent:0,totalQuestions:1,correctCount:0,wrongCount:1};

describe('Grammar and repairs', () => {
  it.each(topics)('provides two distinct checks for $code', ({code}) => {
    const [prompt, correct, distractor, rationale, lemma] = checks[code];
    expect(prompt.split('___')).toHaveLength(2);
    expect(correct).not.toBe(distractor);
    expect(lemma).toMatch(/^[a-z]+$/);
    expect(rationale.length).toBeGreaterThan(10);
    expect(lessons[code].fix).not.toBe(lessons[code].mistake);
  });
  it('targets a single wrong letter and keeps three unique options', () => {
    expect(spellingGap(mistake)).toEqual({prompt:'mitig_te', letter:'a', options:['a','e','i']});
    expect(category(mistake)).toBe('spelling');
  });
  it.each(['mitigate','mitigates','mistake','mitig-te',''])('avoids guessing about %s', userAnswer => {
    expect(spellingGap({...mistake,userAnswer})).toBeUndefined();
  });
  it('keeps old, listening and multiple choice errors separate', () => {
    expect(category({...mistake,questionType:null})).toBe('other');
    expect(category({...mistake,questionType:'listening'})).toBe('listening');
    expect(category({...mistake,questionType:'mcq'})).toBe('meaning');
  });
  it('counts independent application once and merges reciprocal confusions without changing input', () => {
    const history: QuizResult[] = [{...result, answers:[answer,{...answer,hinted:true},{...answer,flagged:true},
      {...answer, adaptive:[{skill:'phrase',outcome:'help'},{skill:'context',outcome:'miss',peer:'b'}]},
      {...answer,vocabularyId:'b',adaptive:[{skill:'meaning',outcome:'miss',peer:'a'},
        {skill:'meaning',outcome:'miss',peer:'c'},{skill:'meaning',outcome:'miss',peer:'gone'}]}]}];
    const original = structuredClone(history);
    expect(insights(words,history)).toEqual({passed:1,attempts:4,pairs:[{left:words[0],right:words[1],count:2}]});
    expect(history).toEqual(original);
  });
  it('ignores missing details and history beyond the latest 100 sessions', () => {
    expect(insights(words,[...Array(100).fill(result), {...result,answers:[answer]}]).attempts).toBe(0);
  });
});
