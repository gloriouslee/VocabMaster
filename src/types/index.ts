export type VocabStatus = 'new' | 'learning' | 'mastered';

export type WordType = 'noun' | 'verb' | 'adjective' | 'adverb' | 'phrase' | 'idiom' | 'other';

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface Vocabulary {
  id: string;
  importBatchId?: string | null;
  folderId: string | null;
  word: string;
  meaning: string; // Vietnamese meaning
  wordType: WordType;
  phonetic?: string;
  level?: string; // e.g. B2, C1, Band 6.5, Band 7.5
  example?: string;
  status: VocabStatus;
  nextReviewAt: string; // ISO date string
  intervalDays: number;
  repetitions: number;
  easeFactor: number;
  /** Times a scheduled card was forgotten in flashcards (quiz misses live in mistake logs). */
  lapses: number;
  /** Set when the card is paused as a leech; paused cards leave every queue until resumed. */
  suspendedAt: string | null;
  /** Good/Easy answers given on a productive card side (reverse, cloze, typing, dictation). */
  productiveSuccesses: number;
  /** Interval a lapsed card returns to once relearned; 0 when no lapse is pending. */
  lapseIntervalDays?: number;
  notes: string;
  collocations: string[];
  wordFamily: string[];
  synonyms: string[];
  createdAt: string;
  lastReviewedAt?: string;
}

/** Columns needed for the study plan, progress and word of the day. */
export type DashboardWord = Pick<Vocabulary,
  'id' | 'folderId' | 'word' | 'meaning' | 'wordType' | 'phonetic' | 'level' | 'example' |
  'status' | 'nextReviewAt' | 'intervalDays' | 'repetitions' | 'easeFactor' | 'suspendedAt' | 'createdAt'>;

export type StudyWord = Pick<Vocabulary, 'id' | 'folderId' | 'status' | 'suspendedAt' | 'nextReviewAt' |
  'intervalDays' | 'easeFactor' | 'lapses' | 'createdAt' | 'lastReviewedAt'>;

/** Per-word signals behind the Weak Words list (RPC `weak_word_stats`). */
export interface WeakWordStats {
  /** Flashcard lapses in the last 60 days. */
  recentLapses: number;
  /** Good/Easy answers since the last lapse (all of them when the word never lapsed). */
  goodStreakSinceLapse: number;
  /** Quiz mistakes not yet resolved by a flashcard success. */
  openMistakes: number;
}

export type RetentionBucketName = '1-3' | '4-10' | '11-30' | '31+';

/** Recall rate of scheduled reviews grouped by the interval they were scheduled at. */
export interface RetentionBucket {
  bucket: RetentionBucketName;
  reviews: number;
  remembered: number;
}

export interface VocabularyImportBatch {
  id: string;
  fileName: string;
  wordCount: number;
  createdAt: string;
  deletedAt: string | null;
}

export interface ReviewLog {
  id: string;
  vocabularyId: string;
  rating: 'forgot' | 'hard' | 'good' | 'easy';
  reviewedAt: string;
  /** Context recorded since phase 2; null on older rows. */
  intervalBefore?: number | null;
  easeBefore?: number | null;
  elapsedDays?: number | null;
  scheduledInterval?: number | null;
  cardMode?: string | null;
  /** True for same-session repeats of a Forgot card; these do not count as extra daily reviews. */
  relearn?: boolean;
}

export interface QuizResult {
  answers?: { mode: string; correct: boolean; hinted: boolean; flagged: boolean; adaptive?: import('@/lib/adaptive').Trial[]; vocabularyId: string }[];
  id: string;
  createdAt: string;
  scorePercent: number;
  totalQuestions: number;
  correctCount: number;
  wrongCount: number;
  folderIds?: string[];
  quizSource?: string | null;
  quizFormat?: string | null;
}

export interface MistakeLog {
  questionType?: string | null;
  id: string;
  vocabularyId: string | null;
  word: string;
  meaning: string;
  userAnswer: string;
  correctAnswer: string;
  createdAt: string;
  resolved: boolean;
}

export interface UserStats {
  currentStreak: number;
  bestStreak: number;
  lastActiveDate: string; // YYYY-MM-DD
  wordsStudiedToday: number;
  reviewsCompletedToday: number;
}

export interface RawImportRecord {
  id: string;
  word: string;
  meaning: string;
  wordType: string;
  phonetic?: string;
  level?: string;
  example?: string;
  /** Folder column as written in the source; "Parent / Child" paths create nested folders. */
  folderName?: string;
  /** Optional content columns; "; "-separated cells in the source. */
  collocations?: string[];
  wordFamily?: string[];
  synonyms?: string[];
  notes?: string;
  status: 'valid' | 'duplicate' | 'invalid';
  validationErrors: string[];
}

/** Where a pasted or text-file list most likely came from, used only for the hint shown to the learner. */
export type PastedListFormat = 'quizlet' | 'anki' | 'sheets' | 'text';

export interface PastedListSummary {
  format: PastedListFormat;
  /** Human-readable name of the separator found between word and meaning, e.g. "tab" or " - ". */
  delimiter: string;
  /** Data lines after dropping blanks, comments and a header row. */
  lineCount: number;
}

export interface ImportParseResult {
  records: RawImportRecord[];
  /** Present when the input was pasted text or a .txt/.tsv file. */
  summary: PastedListSummary | null;
}

/** A folder the import will create; parentId points at an existing folder or an earlier planned one. */
export interface PlannedImportFolder {
  id: string;
  name: string;
  parentId: string | null;
}
