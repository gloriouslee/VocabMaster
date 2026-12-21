import { DashboardWord, Folder, Vocabulary } from '@/types';
import { getFolderScopeIds } from './folderScope';
import { MASTERED_INTERVAL_DAYS } from './spacedRepetition';

export interface MasteryCounts {
  /** Words scheduled MASTERED_INTERVAL_DAYS or more ahead: the learner recognises them reliably. */
  recognise: number;
  /** Words with status 'mastered': recognised *and* produced from memory enough times to use them. */
  canUse: number;
}

/** A word the learner recognises on sight: it has earned a long interval, whether or not it is mastered yet. */
export function isRecognised(word: Pick<Vocabulary, 'intervalDays' | 'status'>): boolean {
  return word.status !== 'new' && (word.intervalDays || 0) >= MASTERED_INTERVAL_DAYS;
}

/**
 * The two halves of "mastered": recognising a word (a 21-day interval) and being able to
 * use it (status 'mastered', which also needs productive successes). `canUse` never exceeds `recognise`.
 */
export function masteryCounts(words: DashboardWord[]): MasteryCounts {
  let recognise = 0;
  let canUse = 0;
  for (const word of words) {
    if (word.status === 'mastered' || isRecognised(word)) recognise += 1;
    if (word.status === 'mastered') canUse += 1;
  }
  return { recognise, canUse };
}

export interface TopicProgress {
  /** Top-level folder id, or null for words that are not in any folder. */
  id: string | null;
  name: string;
  total: number;
  newCount: number;
  learning: number;
  mastered: number;
  /** Reviews due right now (suspended cards excluded). */
  due: number;
  /** Share of words mastered, 0-100. */
  masteryPercent: number;
}

export const UNFILED_TOPIC_NAME = 'No topic';

/**
 * Mastery per topic, where a topic is a top-level folder together with every
 * folder nested under it. Weakest topics come first (lowest mastery, then most
 * due), so the dashboard leads with where practice pays off most. Words outside
 * any folder are grouped under a null-id "No topic" row at the end.
 */
export function topicProgress(folders: Folder[], words: DashboardWord[], now = Date.now()): TopicProgress[] {
  const known = new Set(folders.map((folder) => folder.id));
  // A folder whose parent no longer exists is treated as a topic of its own.
  const topics = folders.filter((folder) => !folder.parentId || !known.has(folder.parentId));
  const topicByFolder = new Map<string, TopicProgress>();
  const rows: TopicProgress[] = [];
  for (const topic of topics) {
    const row = empty(topic.id, topic.name);
    rows.push(row);
    for (const id of getFolderScopeIds(folders, topic.id)) topicByFolder.set(id, row);
  }
  const unfiled = empty(null, UNFILED_TOPIC_NAME);

  for (const word of words) {
    const row = (word.folderId && topicByFolder.get(word.folderId)) || unfiled;
    row.total += 1;
    if (word.status === 'new') row.newCount += 1;
    else if (word.status === 'mastered') row.mastered += 1;
    else row.learning += 1;
    if (word.status !== 'new' && !word.suspendedAt && new Date(word.nextReviewAt).getTime() <= now) row.due += 1;
  }

  const result = rows.filter((row) => row.total > 0);
  for (const row of result) row.masteryPercent = Math.round((row.mastered / row.total) * 100);
  result.sort((a, b) => a.masteryPercent - b.masteryPercent || b.due - a.due || b.total - a.total || a.name.localeCompare(b.name));
  if (unfiled.total > 0) {
    unfiled.masteryPercent = Math.round((unfiled.mastered / unfiled.total) * 100);
    result.push(unfiled);
  }
  return result;
}

function empty(id: string | null, name: string): TopicProgress {
  return { id, name, total: 0, newCount: 0, learning: 0, mastered: 0, due: 0, masteryPercent: 0 };
}
