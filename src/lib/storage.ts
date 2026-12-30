import { grammarEnabled } from '@/lib/grammar/api';
import { supabase } from '@/lib/supabase';
import type { Database, Json, Tables, TablesInsert, TablesUpdate } from '@/types/database';
import { DashboardWord, StudyWord, Folder, Vocabulary, QuizResult, MistakeLog, PlannedImportFolder, UserStats, WordType, VocabularyImportBatch, WeakWordStats, RetentionBucket, RetentionBucketName } from '@/types';
import { readTrials } from './adaptive';
import type { QuizAnswer } from './quizBuilder';
import { Rating } from './spacedRepetition';
import type { ReviewChange, TodayActivity } from './dailyPlan';
import { normalizeWord } from './normalizeWord';
import { DEFAULT_LEVEL } from './vocabDefaults';
import { Backup, orderFoldersParentFirst } from './backup';
import { searchRows, shareSearchRows } from './librarySearch';
import { STARTER_PACK } from './starterPack';
import { DAILY_CHALLENGE } from './rewards';

type FolderRow = Tables<'folders'>;
type VocabularyRow = Tables<'vocabularies'>;
type QuizResultRow = Tables<'quiz_results'>;
type MistakeRow = Tables<'mistake_logs'>;
type StudySessionRow = Tables<'study_sessions'>;
type VocabularyImportBatchRow = Tables<'vocabulary_import_batches'>;

function mapImportBatch(row: VocabularyImportBatchRow): VocabularyImportBatch {
  return { id: row.id, fileName: row.file_name, wordCount: row.word_count, createdAt: row.created_at, deletedAt: row.deleted_at };
}

export interface StudySession {
  id: string;
  vocabularyIds: string[];
  currentIndex: number;
  relearnFlags: boolean[];
  learningFlags?: boolean[];
  practiceOnly: boolean;
  ratingCounts: { forgot: number; hard: number; good: number; easy: number };
}

/**
 * What a quiz answer does to the word's schedule: 'good'/'hard' advance new or due words,
 * 'forgot' is a lapse, 'recheck' only brings the word back tomorrow (missed before it was due).
 */
export interface QuizReviewOutcome {
  vocabularyId: string;
  rating: 'good' | 'hard' | 'forgot' | 'recheck';
  /** Question format, e.g. 'typing'; productive formats count towards mastery. */
  cardMode?: string | null;
}

/** Fields a caller supplies when creating a word; progress and content extras are optional. */
export type VocabularyInput = Omit<
  Vocabulary,
  'id' | 'createdAt' | 'status' | 'nextReviewAt' | 'intervalDays' | 'repetitions' | 'easeFactor'
  | 'lapses' | 'suspendedAt' | 'productiveSuccesses' | 'notes' | 'collocations' | 'wordFamily' | 'synonyms'
> & Partial<Vocabulary>;

const MAX_LIST_ITEMS = 50;

/** Trimmed, non-empty, distinct entries; the database caps each list at 50. */
export function cleanTextList(values: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values || []) {
    const text = typeof value === 'string' ? value.trim() : '';
    const key = text.toLocaleLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length === MAX_LIST_ITEMS) break;
  }
  return result;
}

function mapStudySession(row: StudySessionRow): StudySession {
  const counts = row.rating_counts && typeof row.rating_counts === 'object' && !Array.isArray(row.rating_counts)
    ? row.rating_counts as Record<string, unknown>
    : {};
  const count = (key: keyof StudySession['ratingCounts']) => {
    const value = counts[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  };

  return {
    id: row.id,
    vocabularyIds: row.vocabulary_ids,
    currentIndex: row.current_index,
    relearnFlags: row.relearn_flags,
    learningFlags: row.learning_flags,
    practiceOnly: row.practice_only,
    ratingCounts: {
      forgot: count('forgot'),
      hard: count('hard'),
      good: count('good'),
      easy: count('easy'),
    },
  };
}

// PostgREST returns at most 1000 rows per request, so larger tables are read page by page.
const PAGE_SIZE = 1000;

async function fetchAll<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

// Count once, then request up to three pages concurrently in a stable order.
async function fetchLibrary<T>(page: (from: number, to: number) => PromiseLike<{
  data: T[] | null; error: { message: string } | null; count: number | null;
}>): Promise<T[]> {
  const first = await page(0, PAGE_SIZE - 1);
  if (first.error) throw first.error;
  const rows = first.data ?? [];
  if (first.count === null) return rows.length < PAGE_SIZE ? rows : fetchAll(page);
  const size = rows.length;
  if (!size) return rows;
  for (let offset = size; offset < first.count; offset += 3 * size) {
    const pages = [];
    for (let from = offset; from < Math.min(first.count, offset + 3 * size); from += size) {
      pages.push(page(from, from + size - 1));
    }
    for (const { data, error } of await Promise.all(pages)) {
      if (error) throw error;
      rows.push(...(data ?? []));
    }
  }
  return rows;
}

function chunk<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let start = 0; start < items.length; start += size) groups.push(items.slice(start, start + size));
  return groups;
}

function client() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set the public URL and publishable key.');
  }
  return supabase;
}

async function currentUserId(): Promise<string> {
  // The cached session answers without a network round trip; row-level security still
  // validates the token on every query, so a stale id can only ever return nothing.
  const { data, error } = await client().auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error('Please sign in to access your study data.');
  return data.session.user.id;
}

function mapFolder(row: FolderRow): Folder {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type DashboardRow = Pick<VocabularyRow,
  'id' | 'folder_id' | 'word' | 'meaning' | 'word_type' | 'phonetic' | 'level' | 'example' |
  'status' | 'next_review_at' | 'interval_days' | 'repetitions' | 'ease_factor' | 'suspended_at' | 'created_at'>;

function mapDashboardWord(row: DashboardRow): DashboardWord {
  return {
    id: row.id,
    folderId: row.folder_id,
    word: row.word,
    meaning: row.meaning,
    wordType: row.word_type as WordType,
    phonetic: row.phonetic,
    level: row.level,
    example: row.example,
    status: row.status,
    nextReviewAt: row.next_review_at,
    intervalDays: row.interval_days,
    repetitions: row.repetitions,
    easeFactor: row.ease_factor,
    suspendedAt: row.suspended_at,
    createdAt: row.created_at,
  };
}

function mapVocabulary(row: VocabularyRow): Vocabulary {
  return {
    ...mapDashboardWord(row),
    importBatchId: row.import_batch_id,
    lapses: row.lapses,
    productiveSuccesses: row.productive_successes,
    lapseIntervalDays: row.lapse_interval_days,
    notes: row.notes,
    collocations: row.collocations,
    wordFamily: row.word_family,
    synonyms: row.synonyms,
    lastReviewedAt: row.last_reviewed_at || undefined,
  };
}

function mapQuizResult(row: QuizResultRow, folderIds: string[] = []): QuizResult {
  return {
    id: row.id,
    createdAt: row.created_at,
    scorePercent: row.score_percent,
    totalQuestions: row.total_questions,
    correctCount: row.correct_count,
    wrongCount: row.wrong_count,
    folderIds,
    quizSource: row.quiz_source,
    quizFormat: row.quiz_format,
    answers: Array.isArray(row.answer_details) ? row.answer_details.flatMap(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)
        || typeof item.mode !== 'string' || typeof item.vocabulary_id !== 'string') return [];
      return [{
        mode: item.mode, vocabularyId: item.vocabulary_id, correct: item.correct === true,
        adaptive: readTrials(item.adaptive),
        hinted: item.hinted === true, flagged: item.flagged === true,
      }];
    }) : [],
  };
}

function mapMistake(row: MistakeRow): MistakeLog {
  return {
    id: row.id,
    vocabularyId: row.vocabulary_id,
    word: row.word,
    meaning: row.meaning,
    userAnswer: row.user_answer,
    correctAnswer: row.correct_answer,
    createdAt: row.created_at,
    resolved: row.resolved,
    questionType: row.question_type,
  };
}

type ActivityRow = Database['public']['Functions']['activity_summary']['Returns'][number];

/** Calendar day (YYYY-MM-DD) in the learner's local timezone, so "today" rolls over at local midnight. */
function localDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function dayKey(isoDate: string): string {
  return localDayKey(new Date(isoDate));
}

function previousDay(date: string): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

// Compatibility for installations still running the previous schema.
async function legacyActivity(userId: string): Promise<ActivityRow> {
  const now = new Date();
  const today = localDayKey(now);
  const [logs, quizzes, due] = await Promise.all([
    fetchAll((from, to) => client().from('review_logs').select('reviewed_at,vocabulary_id,source')
      .eq('user_id', userId).eq('relearn', false).order('id').range(from, to)),
    fetchAll((from, to) => client().from('quiz_results').select('created_at,total_questions')
      .eq('user_id', userId).order('id').range(from, to)),
    client().from('vocabularies').select('id', { count: 'exact', head: true })
      .eq('user_id', userId).neq('status', 'new').is('suspended_at', null).lte('next_review_at', now.toISOString()),
  ]);
  if (due.error) throw due.error;
  const dates = new Set<string>();
  const seen = new Set<string>();
  const reviewed = new Set<string>();
  let answers = 0;
  let reviews = 0;
  for (const log of logs) {
    const day = dayKey(log.reviewed_at);
    dates.add(day);
    if (day < today) seen.add(log.vocabulary_id);
    if (day === today) {
      reviewed.add(log.vocabulary_id);
      reviews++;
      if (log.source === 'study') answers++;
    }
  }
  for (const quiz of quizzes) {
    const day = dayKey(quiz.created_at);
    dates.add(day);
    if (day === today) answers += quiz.total_questions;
  }
  const sorted = [...dates].sort().reverse();
  let run = 0;
  let best = 0;
  let current = 0;
  for (const [i, date] of sorted.entries()) {
    run = i && date === previousDay(sorted[i - 1]) ? run + 1 : 1;
    best = Math.max(best, run);
    if (run === i + 1 && sorted[0] >= previousDay(today)) current = run;
  }
  return {
    current_streak: current, best_streak: best, last_active_date: sorted[0] ?? today,
    answers_today: answers, reviews_today: reviews, due_now: due.count ?? 0,
    new_today: [...reviewed].filter((id) => !seen.has(id)).length,
  };
}

// The page and Shell mount together. Share only the overlapping request for this
// account, so returning to a screen after a write always reads fresh totals.
const activityRequests = new Map<string, Promise<ActivityRow>>();

async function activitySummary(): Promise<ActivityRow> {
  const userId = await currentUserId();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const key = userId + '/' + zone;
  const pending = activityRequests.get(key);
  if (pending) return pending;
  const args = { p_timezone: zone };
  const request = Promise.resolve(client().rpc(grammarEnabled ? 'activity_summary_v2' : 'activity_summary', args).single())
    .then(result => {
      const missing = result.error?.code === 'PGRST202' || result.error?.code === '42883';
      if (grammarEnabled && (missing || (!result.error && result.data?.answers_today == null))) {
        return client().rpc('activity_summary', args).single();
      }
      return result;
    })
    .then(({ data, error }) => {
      if (error?.code === 'PGRST202' || error?.code === '42883') return legacyActivity(userId);
      if (error) throw error;
      return data;
    })
    .finally(() => activityRequests.delete(key));
  activityRequests.set(key, request);
  return request;
}

function mapVocabularyInput(vocab: VocabularyInput, userId: string): TablesInsert<'vocabularies'> {
  return {
    user_id: userId,
    word: vocab.word.trim(),
    meaning: vocab.meaning.trim(),
    word_type: (vocab.wordType || 'noun') as Database['public']['Enums']['word_type'],
    phonetic: vocab.phonetic?.trim() || '',
    level: vocab.level?.trim() || DEFAULT_LEVEL,
    example: vocab.example?.trim() || '',
    notes: vocab.notes?.trim() || '',
    collocations: cleanTextList(vocab.collocations),
    word_family: cleanTextList(vocab.wordFamily),
    synonyms: cleanTextList(vocab.synonyms),
    folder_id: vocab.folderId || null,
    status: vocab.status || 'new',
    next_review_at: vocab.nextReviewAt || new Date().toISOString(),
    interval_days: vocab.intervalDays || 0,
    repetitions: vocab.repetitions || 0,
    ease_factor: vocab.easeFactor || 2.5,
    lapses: vocab.lapses || 0,
    lapse_interval_days: vocab.lapseIntervalDays || 0,
    productive_successes: vocab.productiveSuccesses || 0,
    suspended_at: vocab.suspendedAt || null,
    last_reviewed_at: vocab.lastReviewedAt || null,
  };
}

export const StorageService = {
  currentUserId,
  async moveWords(ids: string[], folderId: string) {
    const owner = await currentUserId();
    if (!ids.length || ids.length > 40) throw Error('Select 1–40 words.');
    const folder = await client().from('folders').select('id').eq('id', folderId).eq('user_id', owner).single();
    if (folder.error) throw folder.error;
    const { data, error } = await client().from('vocabularies').update({ folder_id: folderId })
      .eq('user_id', owner).in('id', ids).select('id');
    if (error) throw error;
    return data.map(item => item.id);
  },

  async getFolders(): Promise<Folder[]> {
    const userId = await currentUserId();
    const { data, error } = await client().from('folders').select('*').eq('user_id', userId).order('name');
    if (error) throw error;
    return data.map(mapFolder);
  },

  async saveFolder(folder: Omit<Folder, 'id' | 'createdAt' | 'updatedAt'>): Promise<Folder> {
    const userId = await currentUserId();
    const row: TablesInsert<'folders'> = {
      user_id: userId,
      name: folder.name.trim(),
      parent_id: folder.parentId,
    };
    const { data, error } = await client().from('folders').insert(row).select('*').single();
    if (error) throw error;
    return mapFolder(data);
  },

  async renameFolder(id: string, newName: string): Promise<void> {
    const userId = await currentUserId();
    const { error } = await client().from('folders').update({ name: newName.trim() }).eq('id', id).eq('user_id', userId);
    if (error) throw error;
  },

  async deleteFolder(id: string): Promise<void> {
    const userId = await currentUserId();
    const { error } = await client().from('folders').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
  },

  async findLessonWord(lemma: string) {
    const userId = await currentUserId();
    const { data, error } = await client().from('vocabularies').select('id,word,meaning,example')
      .eq('user_id', userId).is('suspended_at', null).ilike('word', lemma).limit(1);
    if (error) throw new Error(error.message);
    return data?.[0];
  },

  async getSearchWords(): Promise<DashboardWord[]> {
    const owner = await currentUserId();
    const rows = await (searchRows(owner) ?? this.getDashboardWords());
    if (owner !== await currentUserId()) throw Error('Account changed');
    return rows;
  },

  async getDashboardWords(): Promise<DashboardWord[]> {
    const userId = await currentUserId();
    const columns = 'id,folder_id,word,meaning,word_type,phonetic,level,example,status,next_review_at,interval_days,repetitions,ease_factor,suspended_at,created_at';
    return shareSearchRows(userId, fetchLibrary((from, to) =>
      client().from('vocabularies').select(columns, from === 0 ? { count: 'exact' } : {})
        .eq('user_id', userId).order('created_at', { ascending: false }).order('id').range(from, to))
      .then(rows => rows.map(mapDashboardWord)));
  },

  async getStudyWords(): Promise<StudyWord[]> {
    const userId = await currentUserId();
    const columns = 'id,folder_id,status,suspended_at,next_review_at,interval_days,ease_factor,lapses,created_at,last_reviewed_at';
    const rows = await fetchLibrary((from, to) =>
      client().from('vocabularies').select(columns, from === 0 ? { count: 'exact' } : {})
        .eq('user_id', userId).order('created_at', { ascending: false }).order('id').range(from, to));
    return rows.map(row => ({
      id: row.id, folderId: row.folder_id, status: row.status, suspendedAt: row.suspended_at,
      nextReviewAt: row.next_review_at, intervalDays: row.interval_days, easeFactor: row.ease_factor,
      lapses: row.lapses, createdAt: row.created_at, lastReviewedAt: row.last_reviewed_at || undefined,
    }));
  },

  async getWordDetails(ids: string[]): Promise<Vocabulary[]> {
    if (!ids.length) return [];
    const userId = await currentUserId();
    const words = new Map<string, Vocabulary>();
    for (const group of chunk(chunk([...new Set(ids)], 80), 3)) {
      const pages = await Promise.all(group.map(batch =>
        client().from('vocabularies').select('*').eq('user_id', userId).in('id', batch)));
      for (const { data, error } of pages) {
        if (error) throw error;
        for (const row of data ?? []) words.set(row.id, mapVocabulary(row));
      }
    }
    return ids.flatMap(id => words.get(id) ?? []);
  },

  async getVocabularies(): Promise<Vocabulary[]> {
    const userId = await currentUserId();
    const rows = await fetchLibrary((from, to) =>
      client().from('vocabularies').select('*', from === 0 ? { count: 'exact' } : {})
        .eq('user_id', userId).order('created_at', { ascending: false }).order('id').range(from, to));
    return rows.map(mapVocabulary);
  },

  async addVocabulary(vocab: VocabularyInput): Promise<Vocabulary> {
    const userId = await currentUserId();
    const { data, error } = await client().from('vocabularies').insert(mapVocabularyInput(vocab, userId)).select('*').single();
    if (error) throw error;
    return mapVocabulary(data as VocabularyRow);
  },

  async bulkAddVocabularies(items: VocabularyInput[]): Promise<Vocabulary[]> {
    if (items.length === 0) return [];
    const userId = await currentUserId();
    const rows = items.map((item) => mapVocabularyInput(item, userId));
    const { data, error } = await client().from('vocabularies').insert(rows).select('*');
    if (error) throw error;
    return data.map(mapVocabulary);
  },

  async getVocabularyImportBatches(): Promise<VocabularyImportBatch[]> {
    const userId = await currentUserId();
    const rows = await fetchAll((from, to) => client().from('vocabulary_import_batches')
      .select('*').eq('user_id', userId).order('created_at', { ascending: false }).range(from, to));
    return rows.map(mapImportBatch);
  },

  async createVocabularyImportBatch(
    fileName: string,
    items: VocabularyInput[],
    createdFolders: PlannedImportFolder[] = [],
  ): Promise<VocabularyImportBatch> {
    const userId = await currentUserId();
    const rows = items.map((item) => {
      const { user_id: _userId, ...row } = mapVocabularyInput(item, userId);
      return row;
    });
    // The RPC reads snake_case keys and inserts folders in array order, so parents must come before children.
    const folderRows = createdFolders.map(({ id, name, parentId }) => ({ id, name, parent_id: parentId }));
    const { data, error } = await client().rpc('create_vocabulary_import_batch', {
      p_file_name: fileName,
      p_vocabulary_rows: rows as unknown as Database['public']['Functions']['create_vocabulary_import_batch']['Args']['p_vocabulary_rows'],
      p_created_folders: folderRows as unknown as Json,
    });
    if (error) throw error;
    return mapImportBatch(data);
  },

  async deleteVocabularyImportBatch(id: string): Promise<{ wordsDeleted: number; wordsPreserved: number; foldersDeleted: number }> {
    const { data, error } = await client().rpc('delete_vocabulary_import_batch', { p_batch_id: id });
    if (error) throw error;
    const result = data as { words_deleted?: unknown; words_preserved?: unknown; folders_deleted?: unknown };
    return {
      wordsDeleted: typeof result.words_deleted === 'number' ? result.words_deleted : 0,
      wordsPreserved: typeof result.words_preserved === 'number' ? result.words_preserved : 0,
      foldersDeleted: typeof result.folders_deleted === 'number' ? result.folders_deleted : 0,
    };
  },

  async updateVocabulary(id: string, updates: Partial<Vocabulary>): Promise<Vocabulary | null> {
    const userId = await currentUserId();
    const row: TablesUpdate<'vocabularies'> = {};
    if (updates.folderId !== undefined) row.folder_id = updates.folderId;
    if (updates.word !== undefined) row.word = updates.word.trim();
    if (updates.meaning !== undefined) row.meaning = updates.meaning.trim();
    if (updates.wordType !== undefined) row.word_type = updates.wordType as Database['public']['Enums']['word_type'];
    if (updates.phonetic !== undefined) row.phonetic = updates.phonetic;
    if (updates.level !== undefined) row.level = updates.level;
    if (updates.example !== undefined) row.example = updates.example;
    if (updates.notes !== undefined) row.notes = updates.notes.trim();
    if (updates.collocations !== undefined) row.collocations = cleanTextList(updates.collocations);
    if (updates.wordFamily !== undefined) row.word_family = cleanTextList(updates.wordFamily);
    if (updates.synonyms !== undefined) row.synonyms = cleanTextList(updates.synonyms);
    if (updates.suspendedAt !== undefined) row.suspended_at = updates.suspendedAt;
    if (updates.status !== undefined) row.status = updates.status;
    if (updates.nextReviewAt !== undefined) row.next_review_at = updates.nextReviewAt;
    if (updates.intervalDays !== undefined) row.interval_days = updates.intervalDays;
    if (updates.repetitions !== undefined) row.repetitions = updates.repetitions;
    if (updates.easeFactor !== undefined) row.ease_factor = updates.easeFactor;
    if (updates.lastReviewedAt !== undefined) row.last_reviewed_at = updates.lastReviewedAt;
    const { data, error } = await client().from('vocabularies').update(row).eq('id', id).eq('user_id', userId).select('*').maybeSingle();
    if (error) throw error;
    return data ? mapVocabulary(data) : null;
  },

  async deleteVocabulary(id: string): Promise<void> {
    const userId = await currentUserId();
    const { error } = await client().from('vocabularies').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
  },

  /** Rates a card outside a saved session; `cardMode` says which side was shown (e.g. 'typing'). */
  async recordReview(id: string, rating: Rating, cardMode?: string | null): Promise<Vocabulary> {
    const { data, error } = await client().rpc('record_vocabulary_review', {
      p_vocabulary_id: id,
      p_rating: rating,
      p_card_mode: cardMode ?? null,
    });
    if (error) throw error;
    return mapVocabulary(data as VocabularyRow);
  },

  /** Pauses a leech (or resumes it); paused cards are left out of study queues and due counts. */
  async setVocabularySuspended(id: string, suspended: boolean): Promise<Vocabulary> {
    const { data, error } = await client().rpc('set_vocabulary_suspended', { p_vocabulary_id: id, p_suspended: suspended });
    if (error) throw error;
    return mapVocabulary(data as VocabularyRow);
  },

  /** Recent lapses, the Good streak since the last one and open quiz mistakes, for words that have any. */
  async getWeakWordStats(): Promise<Map<string, WeakWordStats>> {
    const { data, error } = await client().rpc('weak_word_stats');
    if (error) throw error;
    return new Map((data || []).map((row) => [row.vocabulary_id, {
      recentLapses: row.recent_lapses,
      goodStreakSinceLapse: row.good_streak_since_lapse,
      openMistakes: row.open_mistakes,
    }]));
  },

  /** Recall rate of scheduled reviews by interval bucket, shortest first. */
  async getDelayedReviews(start: Date) {
    const userId = await currentUserId();
    return fetchAll((from,to) => client().from('review_logs').select('vocabulary_id,rating')
      .eq('user_id', userId).eq('relearn',false).gte('elapsed_days',7)
      .gte('reviewed_at',start.toISOString()).order('id').range(from,to));
  },

  async getRetentionSummary(): Promise<RetentionBucket[]> {
    const { data, error } = await client().rpc('review_retention_summary');
    if (error) throw error;
    return (data || []).map((row) => ({ bucket: row.bucket as RetentionBucketName, reviews: row.reviews, remembered: row.remembered }));
  },

  /** Number of already-studied cards that are due for review right now; paused leeches are not. */
  async getDueCount(): Promise<number> {
    return (await activitySummary()).due_now;
  },

  async getTodayActivity(): Promise<TodayActivity> {
    const summary = await activitySummary();
    return { reviewsToday: summary.reviews_today, newToday: summary.new_today };
  },

  async rescheduleReviews(changes: ReviewChange[]): Promise<void> {
    if (!changes.length) return;
    const { error } = await client().rpc('reschedule_reviews', { p_changes: changes });
    if (error?.code === 'PGRST202' || error?.code === '42883') {
      throw new Error('Rescheduling requires a server update. Your review dates are unchanged.');
    }
    if (error) throw new Error(error.message);
  },

  /** Adds the built-in starter words (skipping any word already in the library). */
  async importStarterPack(): Promise<{ added: number; skipped: number }> {
    const [folders, words] = await Promise.all([this.getFolders(), this.getVocabularies()]);
    const known = new Set(words.map((word) => normalizeWord(word.word)));
    let added = 0;
    let skipped = 0;
    for (const topic of STARTER_PACK) {
      const fresh = topic.words.filter((word) => !known.has(normalizeWord(word.word)));
      skipped += topic.words.length - fresh.length;
      if (fresh.length === 0) continue;
      const existing = folders.find((folder) => folder.parentId === null && folder.name.toLocaleLowerCase() === topic.folder.toLocaleLowerCase());
      const folder = existing || await this.saveFolder({ name: topic.folder, parentId: null });
      await this.bulkAddVocabularies(fresh.map((word) => ({ ...word, folderId: folder.id })));
      fresh.forEach((word) => known.add(normalizeWord(word.word)));
      added += fresh.length;
    }
    return { added, skipped };
  },

  /** Restores a backup file additively: folders are matched by name and words already present are skipped. */
  async restoreBackup(backup: Backup): Promise<{ foldersCreated: number; added: number; skipped: number }> {
    const [folders, words] = await Promise.all([this.getFolders(), this.getVocabularies()]);
    const idMap = new Map<string, string>();
    let foldersCreated = 0;
    const current = [...folders];
    for (const folder of orderFoldersParentFirst(backup.folders)) {
      const parentId = folder.parentId ? idMap.get(folder.parentId) ?? null : null;
      const existing = current.find((item) => item.parentId === parentId && item.name.toLocaleLowerCase() === folder.name.toLocaleLowerCase());
      if (existing) {
        idMap.set(folder.id, existing.id);
        continue;
      }
      const created = await this.saveFolder({ name: folder.name, parentId });
      current.push(created);
      idMap.set(folder.id, created.id);
      foldersCreated += 1;
    }

    const keyOf = (word: string, folderId: string | null) => `${normalizeWord(word)}|${folderId ?? ''}`;
    const known = new Set(words.map((word) => keyOf(word.word, word.folderId)));
    const fresh = backup.vocabularies
      .map((word) => ({ ...word, folderId: word.folderId ? idMap.get(word.folderId) ?? null : null }))
      .filter((word) => {
        const key = keyOf(word.word, word.folderId);
        if (known.has(key)) return false;
        known.add(key);
        return true;
      });
    for (const group of chunk(fresh, 200)) await this.bulkAddVocabularies(group);
    return { foldersCreated, added: fresh.length, skipped: backup.vocabularies.length - fresh.length };
  },

  async getActiveStudySession(): Promise<StudySession | null> {
    const userId = await currentUserId();
    const { data, error } = await client()
      .from('study_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data ? mapStudySession(data) : null;
  },

  async startStudySession(vocabularyIds: string[], practiceOnly = false): Promise<StudySession> {
    const { data, error } = await client().rpc('start_study_session', {
      p_vocabulary_ids: vocabularyIds,
      p_practice_only: practiceOnly,
    });
    if (error) throw error;
    return mapStudySession(data);
  },

  async resumeStudySession(id: string, vocabularyIds: string[], relearnFlags: boolean[], learningFlags?: boolean[]): Promise<StudySession> {
    const userId = await currentUserId();
    const { data, error } = await client()
      .from('study_sessions')
      .update({ vocabulary_ids: vocabularyIds, relearn_flags: relearnFlags, learning_flags: learningFlags, current_index: 0 })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .single();
    if (error) throw error;
    return mapStudySession(data);
  },

  async recordStudySessionReview(sessionId: string, vocabularyId: string, rating: Rating, expectedIndex: number, cardMode?: string | null): Promise<StudySession> {
    const { data, error } = await client().rpc('record_study_session_review', {
      p_session_id: sessionId,
      p_expected_index: expectedIndex,
      p_vocabulary_id: vocabularyId,
      p_rating: rating,
      p_card_mode: cardMode ?? null,
    });
    if (error) throw error;
    return mapStudySession(data);
  },

  async deleteStudySession(id: string): Promise<void> {
    const userId = await currentUserId();
    const { error } = await client()
      .from('study_sessions')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
  },

  async getQuizResults(limit?: number): Promise<QuizResult[]> {
    const userId = await currentUserId();
    if (limit) {
      const { data, error } = await client().from('quiz_results')
        .select('*,quiz_result_folders(folder_id)').eq('user_id', userId)
        .order('created_at', { ascending: false }).order('id').limit(limit);
      if (error) throw error;
      return data.map(row => mapQuizResult(row, row.quiz_result_folders.map(scope => scope.folder_id)));
    }
    const [resultRows, scopeRows] = await Promise.all([
      fetchAll((from, to) =>
        client().from('quiz_results').select('*').eq('user_id', userId).order('created_at', { ascending: false }).order('id').range(from, to)),
      fetchAll((from, to) =>
        client().from('quiz_result_folders').select('quiz_result_id,folder_id').eq('user_id', userId).order('quiz_result_id').order('folder_id').range(from, to)),
    ]);
    const results = { data: resultRows };
    const folderIds = new Map<string, string[]>();
    for (const scope of scopeRows) {
      folderIds.set(scope.quiz_result_id, [...(folderIds.get(scope.quiz_result_id) || []), scope.folder_id]);
    }
    return results.data.map((row) => mapQuizResult(row, folderIds.get(row.id) || []));
  },

  async savedAttemptSize(id: string): Promise<number> {
    const userId = await currentUserId();
    const { data, error } = await client().from('quiz_results').select('total_questions')
      .eq('attempt_id', id).eq('user_id', userId).maybeSingle();
    if (error) throw new Error(error.message);
    return data?.total_questions ?? 0;
  },

  async saveQuizResult(
    attemptId: string,
    result: Pick<QuizResult, 'quizSource' | 'quizFormat' | 'folderIds'>,
    answers: QuizAnswer[],
    reviews: QuizReviewOutcome[],
  ): Promise<QuizResult> {
    const { data, error } = await client().rpc('save_quiz_once', {
      p_attempt_id: attemptId,
      p_quiz_source: result.quizSource || 'random',
      p_quiz_format: result.quizFormat || 'mixed',
      p_folder_ids: result.folderIds || [],
      p_answers: answers.map(({ question, selectedAnswer, isCorrect, hinted, flagged, adaptive }) => ({
        ...(adaptive?.length ? { adaptive: readTrials(adaptive) } : {}),
        vocabulary_id: question.vocab.id, mode: question.type, correct: isCorrect,
        hinted: Boolean(hinted), flagged: Boolean(flagged),
        response: selectedAnswer, answer: question.correctAnswer,
      })),
      p_reviews: reviews.map((review) => ({ vocabulary_id: review.vocabularyId, rating: review.rating, card_mode: review.cardMode ?? null })),
    });
    if (error) throw new Error(error.message);
    return mapQuizResult(data, result.folderIds || []);
  },

  async getMistakeHistory(): Promise<MistakeLog[]> {
    const userId = await currentUserId();
    const rows = await fetchAll((from,to) => client().from('mistake_logs').select('*')
      .eq('user_id',userId).order('created_at',{ascending:false}).order('id').range(from,to));
    return rows.map(mapMistake);
  },

  async getMistakeLogs(): Promise<MistakeLog[]> {
    const userId = await currentUserId();
    const rows = await fetchAll((from, to) =>
      client().from('mistake_logs').select('*').eq('user_id', userId).eq('resolved', false).order('created_at', { ascending: false }).order('id').range(from, to));
    return rows.map(mapMistake);
  },

  async addMistakeLog(log: Omit<MistakeLog, 'id' | 'createdAt' | 'resolved'>): Promise<MistakeLog> {
    const userId = await currentUserId();
    const row: TablesInsert<'mistake_logs'> = {
      user_id: userId,
      vocabulary_id: log.vocabularyId || null,
      word: log.word,
      meaning: log.meaning,
      user_answer: log.userAnswer,
      correct_answer: log.correctAnswer,
    };
    const { data, error } = await client().from('mistake_logs').insert(row).select('*').single();
    if (error) throw error;
    return mapMistake(data);
  },

  async resolveMistakeLog(id: string): Promise<void> {
    const userId = await currentUserId();
    const { error } = await client().from('mistake_logs').update({ resolved: true }).eq('id', id).eq('user_id', userId);
    if (error) throw error;
  },

  async getLearningRewards() {
    const args = { p_goal: DAILY_CHALLENGE, p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' };
    if (grammarEnabled) {
      const res = await client().rpc('learning_rewards_v2', args).single();
      if (res.data?.total_credits != null) return res.data;
    }
    const { data, error } = await client().rpc('learning_rewards', args).single();
    if (error) throw error;
    return data;
  },

  async getUserStats(): Promise<UserStats> {
    const summary = await activitySummary();
    return {
      currentStreak: summary.current_streak,
      bestStreak: summary.best_streak,
      lastActiveDate: summary.last_active_date,
      wordsStudiedToday: summary.answers_today,
      reviewsCompletedToday: summary.reviews_today,
    };
  },
};
