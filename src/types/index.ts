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
  createdAt: string;
  lastReviewedAt?: string;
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
}

export interface QuizResult {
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
