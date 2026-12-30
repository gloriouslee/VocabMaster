import { describe, it, expect } from 'vitest';
import { makeWord } from './fixtures';
import { STARTER_PACK } from '@/lib/starterPack';
import { exampleGap } from '@/lib/cards';
import { buildQuiz, dedupeWords } from '@/lib/quizBuilder';
import { previewQuiz, previewStats, quality, readingFor, weeklySkills, writingMatches } from '@/lib/content';
import type { QuizResult } from '@/types';

const words = STARTER_PACK.flatMap(t => t.words);
const bank = makeWord({id:'one',word:'bank',meaning:'ngân hàng'});
const other = makeWord({id:'two',word:'bank',meaning:'bờ sông',status:'mastered'});
describe('Content and context', () => {
  it.each(words)('provides usable IPA and two phrase prompts for $word', w => {
    expect(w.phonetic).toMatch(/^\/.+\/$/);
    expect(w.collocations).toHaveLength(2);
    expect(new Set(w.collocations).size).toBe(2);
    for (const example of w.collocations) expect(exampleGap({...w,example})).toBeTruthy();
    expect(quality([w])).toMatchObject({gaps:1,noIPA:0,phrases:1});
  });
  it.each(STARTER_PACK)('uses all eight targets once in $folder', ({words,folder}) => {
    const r = readingFor(words);
    expect(r.title).toBe(folder);
    expect(r.blanks).toHaveLength(8);
    expect(new Set(r.blanks.map(b => b.word.word)).size).toBe(8);
    for (const b of r.blanks) {
      expect(r.text.slice(b.start,b.start+b.answer.length)).toBe(b.answer);
      expect(writingMatches(r.text,b.word)).toBe(true);
    }
  });
  it('uses the actual span and rejects repeated cues', () => {
    const r = readingFor([{...bank,example:'  Two banks opened. '},{...other,example:'bank or bank'}]);
    expect(r.title).toBe('');
    expect(r.blanks.map(b=>b.answer)).toEqual(['banks']);
    expect(r.blanks[0].start).toBe(4);
    expect(writingMatches('bankruptcy',bank)).toBe(false);
    expect(writingMatches('A BANK.',bank)).toBe(true);
    expect(readingFor([bank]).blanks).toEqual([]);
  });
  it('flags differences within a batch and against existing words without mutating either', () => {
    const rows = [{...other,example:'My house.'},{...bank,example:'bank and bank'},bank];
    const saved = structuredClone(rows);
    expect(quality(rows)).toMatchObject({missing:1,mismatch:2,gaps:0,differences:['bank']});
    expect(quality([other],[bank]).differences).toEqual(['bank']);
    expect(rows).toEqual(saved);
  });
  it('keeps different senses and eliminates identical pairs and paused cards', () => {
    const rows = [bank,other,{...bank,word:' BANK '},{...other,meaning:'other',suspendedAt:'2026-01-01'}];
    expect(dedupeWords(rows)).toEqual([bank,other]);
    const quiz = buildQuiz(rows,{format:'typing',count:0,source:'random'}, new Map());
    expect(quiz.map(q => q.prompt).sort()).toEqual([bank.meaning,other.meaning].sort());
  });
  it('reports mastery using both meaning and spelling', () => {
    expect(previewStats([bank,other],[other])).toEqual({owned:1,mastered:1});
    expect(previewStats([bank],[other])).toEqual({owned:0,mastered:0});
  });
  it('offers up to five distinct words and falls back to typing for ambiguous choices', () => {
    expect(previewQuiz(words)).toHaveLength(5);
    expect(previewQuiz([bank,other])).toHaveLength(1);
    expect(previewQuiz([bank,{...bank,word:'branch'}])[0].options).toEqual(['bank']);
    expect(previewQuiz([])).toEqual([]);
  });
  it('counts trials once and omits flags, suspended and unknown words', () => {
    const answer = {mode:'typing',correct:true,hinted:false,flagged:false,vocabularyId:bank.id};
    const session: QuizResult = {id:'q',createdAt:'',totalQuestions:1,correctCount:1,wrongCount:0,scorePercent:100,
      answers:[answer,{...answer,hinted:true},{...answer,flagged:true},{...answer,vocabularyId:other.id},
        {...answer,vocabularyId:'missing'},{...answer,adaptive:[{skill:'phrase',outcome:'help'},{skill:'phrase',outcome:'miss'}]}]};
    const result = weeklySkills([session],[bank,{...other,suspendedAt:'2026-01-01'}]);
    expect(result).toEqual([['phrase',{correct:0,total:2,misses:new Set(['one'])}],
      ['recall',{correct:1,total:2,misses:new Set(['one'])}]]);
    expect(weeklySkills([],[])).toEqual([]);
  });
});
