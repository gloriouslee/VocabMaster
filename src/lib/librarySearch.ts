import type { DashboardWord } from '@/types';
import { looseKey } from './normalizeWord';

// Library rows are replaced on edit. A weak key lets old pages be collected.
const fields = new WeakMap<DashboardWord,string>();
export function matchesLibraryWord(row: DashboardWord, query: string) {
  if (!query) return true;
  let value = fields.get(row);
  if (value === undefined) {
    value = looseKey([row.word,row.meaning,row.example,row.phonetic,row.level,row.wordType].join('\u0000'));
    fields.set(row,value);
  }
  return value.includes(query);
}

export function topMatches(rows: DashboardWord[], query: string, limit: number) {
  const prefix: DashboardWord[] = [], other: DashboardWord[] = [];
  if (!query || limit <= 0) return prefix;
  for (const row of rows) {
    if (looseKey(row.word).startsWith(query)) {
      prefix.push(row);
      if (prefix.length === limit) break;
    } else if (other.length < limit && matchesLibraryWord(row,query)) other.push(row);
  }
  return prefix.concat(other.slice(0,limit-prefix.length));
}

// Share the latest dashboard request only with search. Scheduling and edits always read fresh data.
let snapshot: { owner:string; at:number; rows:Promise<DashboardWord[]> } | undefined;
export function shareSearchRows(owner:string, rows:Promise<DashboardWord[]>) {
  snapshot = {owner,at:Date.now(),rows};
  void rows.catch(() => { if (snapshot?.rows === rows) snapshot = undefined; });
  return rows;
}
export function searchRows(owner:string) {
  if (snapshot?.owner === owner && Date.now()-snapshot.at < 15000) return snapshot.rows;
}
export function clearSearchRows() { snapshot = undefined; }
