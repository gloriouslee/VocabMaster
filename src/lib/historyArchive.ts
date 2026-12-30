import type { MistakeLog, QuizResult } from '@/types';
import { readTrials } from './adaptive';

export const MAX_HISTORY_BYTES = 64 * 1024 * 1024;
export interface HistoryArchive {
  format: 'linguadesk-history';
  version: 1;
  owner: string;
  exportedAt: string;
  quizzes: QuizResult[];
  mistakes: MistakeLog[];
}

export function historyArchive(owner:string, quizzes:QuizResult[], mistakes:MistakeLog[]): HistoryArchive {
  return {format:'linguadesk-history',version:1,owner,exportedAt:new Date().toISOString(),quizzes,mistakes};
}

function valid(value:unknown): asserts value {
  if (!value) throw Error('Invalid history file');
}
function date(s:unknown) {
  return typeof s === 'string' && Number.isFinite(Date.parse(s));
}
const str = (value:unknown) => typeof value === 'string';
const optional = (value:unknown) => value == null || str(value);
const count = (n:number) => Number.isSafeInteger(n) && n >= 0;
export function parseHistory(text:string, owner:string): HistoryArchive {
  valid(new TextEncoder().encode(text).byteLength <= MAX_HISTORY_BYTES);
  const raw:HistoryArchive = JSON.parse(text);
  valid(raw && raw.format === 'linguadesk-history' && raw.version === 1 && date(raw.exportedAt));
  valid(owner && raw.owner === owner);
  valid(Array.isArray(raw.quizzes) && Array.isArray(raw.mistakes));
  const ids = new Set<string>();
  const quizzes = raw.quizzes.map(q => {
    valid(q && str(q.id) && q.id && !ids.has(q.id) && date(q.createdAt));
    ids.add(q.id);
    valid(count(q.totalQuestions) && count(q.correctCount) && count(q.wrongCount) &&
      q.correctCount + q.wrongCount <= q.totalQuestions && Number.isFinite(q.scorePercent) &&
      q.scorePercent >= 0 && q.scorePercent <= 100);
    valid(optional(q.quizSource) && optional(q.quizFormat));
    valid(q.folderIds === undefined || (Array.isArray(q.folderIds) && q.folderIds.every(str)));
    valid(q.answers === undefined || Array.isArray(q.answers));
    const answers = q.answers?.map(a => {
      valid(a && str(a.vocabularyId) && str(a.mode) &&
        [a.correct,a.hinted,a.flagged].every(v => typeof v === 'boolean'));
      return {vocabularyId:a.vocabularyId, mode:a.mode, correct:a.correct,
        hinted:a.hinted,flagged:a.flagged,adaptive:readTrials(a.adaptive)};
    });
    return {id:q.id,createdAt:q.createdAt,totalQuestions:q.totalQuestions,correctCount:q.correctCount,
      wrongCount:q.wrongCount,scorePercent:q.scorePercent,quizSource:q.quizSource,quizFormat:q.quizFormat,
      folderIds:q.folderIds,answers};
  });
  ids.clear();
  const mistakes = raw.mistakes.map(m => {
    valid(m && str(m.id) && m.id && !ids.has(m.id) && date(m.createdAt));
    ids.add(m.id);
    valid([m.word,m.meaning,m.correctAnswer,m.userAnswer].every(str) && typeof m.resolved === 'boolean' &&
      (m.vocabularyId === null || str(m.vocabularyId)) && optional(m.questionType));
    return {id:m.id,createdAt:m.createdAt,word:m.word,meaning:m.meaning,vocabularyId:m.vocabularyId,
      correctAnswer:m.correctAnswer,userAnswer:m.userAnswer,resolved:m.resolved,questionType:m.questionType};
  });
  return {...historyArchive(owner,quizzes,mistakes),exportedAt:raw.exportedAt};
}

export function mergeHistory(old:HistoryArchive | undefined, incoming:HistoryArchive): HistoryArchive {
  valid(!old || old.owner === incoming.owner);
  const quizzes = new Map(old?.quizzes.map(q => [q.id,q]));
  const mistakes = new Map(old?.mistakes.map(m => [m.id,m]));
  for (const q of incoming.quizzes) if (!quizzes.has(q.id)) quizzes.set(q.id,q);
  for (const m of incoming.mistakes) {
    const prior = mistakes.get(m.id);
    if (!prior) mistakes.set(m.id,m);
    else if (m.resolved && !prior.resolved) mistakes.set(m.id,{...prior,resolved:true});
  }
  const latest = (a:{createdAt:string},b:{createdAt:string}) => Date.parse(b.createdAt)-Date.parse(a.createdAt);
  return {...incoming,quizzes:[...quizzes.values()].sort(latest),mistakes:[...mistakes.values()].sort(latest)};
}

// Keep restored history outside live rewards, schedules, quiz attempts and pending writes.
// The read and merge share one transaction so concurrent tabs cannot overwrite one another.
export function localHistory(owner:string, incoming?:HistoryArchive | 'clear') {
  return new Promise<HistoryArchive | undefined>((resolve,reject) => {
    const request = indexedDB.open('linguadesk-history',1);
    request.onupgradeneeded = () => request.result.createObjectStore('accounts');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('accounts',incoming ? 'readwrite' : 'readonly');
      const store = tx.objectStore('accounts');
      let result:HistoryArchive | undefined;
      tx.oncomplete = () => {db.close();resolve(result);};
      tx.onabort = () => {db.close();reject(tx.error);};
      if (incoming === 'clear') { store.delete(owner); return; }
      const read = store.get(owner);
      read.onsuccess = () => {
        result = read.result;
        if (result && result.owner !== owner) {tx.abort(); return;}
        if (incoming) {
          if (incoming.owner !== owner) {tx.abort(); return;}
          result = mergeHistory(result,incoming);
          store.put(result,owner);
        }
      };
    };
  });
}
