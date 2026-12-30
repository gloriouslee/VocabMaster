import { afterEach,describe,it,expect,vi } from 'vitest';
import { historyArchive,mergeHistory,parseHistory } from '@/lib/historyArchive';
import { included } from '@/lib/reliability';
import { clearSearchRows, matchesLibraryWord,searchRows,shareSearchRows,topMatches } from '@/lib/librarySearch';
import { makeWord } from './fixtures';

const quiz = {id:'quiz',createdAt:'2026-12-20',totalQuestions:2,correctCount:1,wrongCount:1,scorePercent:50,
  answers:[{vocabularyId:'a',mode:'typing',correct:false,flagged:false,hinted:false}]};
const mistake = {id:'m',word:'bank',meaning:'ngân hàng',createdAt:'2026-12-19',vocabularyId:'a',
  correctAnswer:'bank',userAnswer:'bonk',resolved:false};
const original = historyArchive('alice',[quiz],[mistake]);
describe('Personal history',()=>{
  it('round trips and keeps restored quizzes separate from scheduling',()=>{
    const file=JSON.stringify({...original,attemptId:'not part of archive',xp:123});
    expect(parseHistory(file,'alice')).toEqual(original);
    expect(parseHistory(file,'alice')).not.toHaveProperty('xp');
  });
  it.each([
    {version:2},{owner:'bob'},{format:'wrong'},{quizzes:[quiz,quiz]},
    {quizzes:[{...quiz,totalQuestions:0}]},{quizzes:[{...quiz,scorePercent:101}]},
    {quizzes:[{...quiz,answers:[{}]}]},{mistakes:[{...mistake,resolved:1}]},
    {mistakes:[{...mistake,createdAt:'bad'}]},{mistakes:[mistake,mistake]},
  ])('rejects invalid or foreign files %j', changes=>{
    expect(()=>parseHistory(JSON.stringify({...original,...changes}),'alice')).toThrow();
  });
  it('merges by id without reverting resolutions or replacing current scores',()=>{
    const resolved=historyArchive('alice',[{...quiz,scorePercent:0}],[{...mistake,resolved:true}]);
    const merged=mergeHistory(original,resolved);
    expect(merged.quizzes).toEqual([quiz]);
    expect(merged.mistakes).toEqual([{...mistake,resolved:true}]);
    expect(mergeHistory(merged,original).mistakes).toEqual(merged.mistakes);
    expect(original.mistakes[0].resolved).toBe(false);
    expect(()=>mergeHistory(merged,{...original,owner:'bob'})).toThrow();
  });
});

describe('Pilot rollout',()=>{
  it.each([['0',0,false],['5',4,true],['5',5,false],['100',99,true],['101',20,false],['off',0,false],
    ['1.5',1,false],['-1',0,false]] as const)('rollout %s bucket %i',(rate,bucket,expected)=>{
    expect(included(rate,bucket)).toBe(expected);
  });
});
describe('Large libraries',()=>{
  afterEach(()=>{clearSearchRows();vi.restoreAllMocks();});
  it('ranks late prefixes before partial matches and caps output in 50,000 rows',()=>{
    const first=makeWord({id:'0',word:'rebank',meaning:'ngân hàng'});
    const last=makeWord({id:'last',word:'BANK'});
    const rows=Array.from({length:49999},(_,i)=>({...first,id:String(i)}));
    const matches=topMatches([...rows,last],'bank',6);
    expect(matches.map(w=>w.id)).toEqual(['last','0','1','2','3','4']);
    expect(matchesLibraryWord(first,'ngan hang')).toBe(true);
    expect(matchesLibraryWord({...first,meaning:'bờ sông'},'ngan hang')).toBe(false);
  });
  it('shares only within one account for at most 15 seconds',async()=>{
    const now=vi.spyOn(Date,'now').mockReturnValue(1000);
    const rows=Promise.resolve([makeWord({id:'word'})]);
    shareSearchRows('alice',rows);
    expect(searchRows('bob')).toBeUndefined();
    expect(searchRows('alice')).toBe(rows);
    now.mockReturnValue(16000);
    expect(searchRows('alice')).toBeUndefined();
    await shareSearchRows('alice',Promise.reject(Error('offline'))).catch(()=>{});
    expect(searchRows('alice')).toBeUndefined();
  });
});
