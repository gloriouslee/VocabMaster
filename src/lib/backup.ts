import type { Folder, Vocabulary, VocabStatus, WordType } from '@/types';
import { normalizeWord } from './normalizeWord';

export const BACKUP_VERSION = 2;
export const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_BACKUP_WORDS = 50_000;
export const MAX_BACKUP_FOLDERS = 5_000;

export interface BackupFolder {
  id: string;
  name: string;
  parentId: string | null;
}

export interface BackupWord {
  word: string;
  meaning: string;
  wordType: WordType;
  phonetic: string;
  level: string;
  example: string;
  folderId: string | null;
  status: VocabStatus;
  nextReviewAt: string;
  intervalDays: number;
  repetitions: number;
  easeFactor: number;
  lastReviewedAt?: string;
  /** Added in phase 2; absent in older backups. */
  lapses?: number;
  /** Interval a lapsed card returns to once relearned (0 when no lapse is pending). */
  lapseIntervalDays?: number;
  productiveSuccesses?: number;
  suspendedAt?: string | null;
  notes?: string;
  collocations?: string[];
  wordFamily?: string[];
  synonyms?: string[];
}

export interface Backup {
  grammar?: import('@/types/database').Json;
  app: 'linguadesk' | 'vocabmaster';
  version: number;
  exportedAt: string;
  folders: BackupFolder[];
  vocabularies: BackupWord[];
}

const WORD_TYPES: WordType[] = ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'idiom', 'other'];
const STATUSES: VocabStatus[] = ['new', 'learning', 'mastered'];

export function createBackup(folders: Folder[], vocabularies: Vocabulary[], now = new Date()): Backup {
  return {
    app: 'linguadesk',
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    folders: folders.map((folder) => ({ id: folder.id, name: folder.name, parentId: folder.parentId })),
    vocabularies: vocabularies.map((word) => ({
      word: word.word,
      meaning: word.meaning,
      wordType: word.wordType,
      phonetic: word.phonetic || '',
      level: word.level || '',
      example: word.example || '',
      folderId: word.folderId,
      status: word.status,
      nextReviewAt: word.nextReviewAt,
      intervalDays: word.intervalDays,
      repetitions: word.repetitions,
      easeFactor: word.easeFactor,
      lastReviewedAt: word.lastReviewedAt,
      lapses: word.lapses || 0,
      lapseIntervalDays: word.lapseIntervalDays || 0,
      productiveSuccesses: word.productiveSuccesses || 0,
      suspendedAt: word.suspendedAt || null,
      notes: word.notes || '',
      collocations: word.collocations || [],
      wordFamily: word.wordFamily || [],
      synonyms: word.synonyms || [],
    })),
  };
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isDate = (value: unknown): value is string => isText(value) && !Number.isNaN(Date.parse(value));
const count = (value: unknown) => (isNumber(value) ? Math.max(0, Math.round(value)) : 0);
/** Keeps the text entries of a list; anything else in an old or hand-edited file is dropped. */
const textList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter(isText).map((item) => item.trim()).filter(Boolean).slice(0, 50) : [];

export function previewBackupRestore(backup: Backup, currentFolders: Folder[], currentWords: Vocabulary[]) {
  const idMap = new Map<string, string>();
  const current = [...currentFolders];
  let foldersCreated = 0;
  for (const folder of orderFoldersParentFirst(backup.folders)) {
    const parentId = folder.parentId ? idMap.get(folder.parentId) ?? null : null;
    const existing = current.find((item) => item.parentId === parentId && item.name.toLocaleLowerCase() === folder.name.toLocaleLowerCase());
    if (existing) {
      idMap.set(folder.id, existing.id);
    } else {
      const syntheticId = `preview:${folder.id}`;
      current.push({ id: syntheticId, name: folder.name, parentId, createdAt: '', updatedAt: '' });
      idMap.set(folder.id, syntheticId);
      foldersCreated += 1;
    }
  }
  const keyOf = (word: string, folderId: string | null) => `${normalizeWord(word)}|${folderId ?? ''}`;
  const known = new Set(currentWords.map((word) => keyOf(word.word, word.folderId)));
  let added = 0;
  for (const word of backup.vocabularies) {
    const folderId = word.folderId ? idMap.get(word.folderId) ?? null : null;
    const key = keyOf(word.word, folderId);
    if (!known.has(key)) {
      known.add(key);
      added += 1;
    }
  }
  return { foldersCreated, added, skipped: backup.vocabularies.length - added };
}

/** Parses and validates a backup file; throws a readable error if it is not a LinguaDesk backup. */
export function parseBackup(text: string): Backup {
  if (new TextEncoder().encode(text).byteLength > MAX_BACKUP_FILE_BYTES) {
    throw new Error('This backup is larger than 25 MB. Export a smaller library or split the backup before restoring.');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const data = raw as Partial<Backup> | null;
  if (!data || (data.app !== 'vocabmaster' && data.app !== 'linguadesk') || !Array.isArray(data.folders) || !Array.isArray(data.vocabularies)) {
    throw new Error('This file is not a LinguaDesk backup.');
  }
  if (typeof data.version !== 'number' || data.version > BACKUP_VERSION) {
    throw new Error('This backup was created by a newer version of LinguaDesk.');
  }
  if (data.folders.length > MAX_BACKUP_FOLDERS || data.vocabularies.length > MAX_BACKUP_WORDS) {
    throw new Error(`Backups can contain up to ${MAX_BACKUP_FOLDERS.toLocaleString()} folders and ${MAX_BACKUP_WORDS.toLocaleString()} words.`);
  }

  const folders: BackupFolder[] = data.folders.flatMap((folder) =>
    folder && isText(folder.id) && isText(folder.name) && folder.name.trim()
      ? [{ id: folder.id, name: folder.name.trim(), parentId: isText(folder.parentId) ? folder.parentId : null }]
      : []);
  const folderIds = new Set(folders.map((folder) => folder.id));

  const vocabularies: BackupWord[] = data.vocabularies.flatMap((word) => {
    if (!word || !isText(word.word) || !word.word.trim() || !isText(word.meaning) || !word.meaning.trim()) return [];
    return [{
      word: word.word.trim(),
      meaning: word.meaning.trim(),
      wordType: WORD_TYPES.includes(word.wordType) ? word.wordType : 'other',
      phonetic: isText(word.phonetic) ? word.phonetic : '',
      level: isText(word.level) ? word.level : '',
      example: isText(word.example) ? word.example : '',
      folderId: isText(word.folderId) && folderIds.has(word.folderId) ? word.folderId : null,
      status: STATUSES.includes(word.status) ? word.status : 'new',
      nextReviewAt: isDate(word.nextReviewAt) ? word.nextReviewAt : new Date().toISOString(),
      intervalDays: count(word.intervalDays),
      repetitions: count(word.repetitions),
      easeFactor: isNumber(word.easeFactor) ? Math.min(5, Math.max(1, word.easeFactor)) : 2.5,
      lastReviewedAt: isDate(word.lastReviewedAt) ? word.lastReviewedAt : undefined,
      lapses: count(word.lapses),
      lapseIntervalDays: count(word.lapseIntervalDays),
      productiveSuccesses: count(word.productiveSuccesses),
      suspendedAt: isDate(word.suspendedAt) ? word.suspendedAt : null,
      notes: isText(word.notes) ? word.notes.trim().slice(0, 2000) : '',
      collocations: textList(word.collocations),
      wordFamily: textList(word.wordFamily),
      synonyms: textList(word.synonyms),
    }];
  });

  return { app: data.app, version: data.version, ...(data.version === 2 && data.grammar ? { grammar: data.grammar } : {}), exportedAt: isText(data.exportedAt) ? data.exportedAt : '', folders, vocabularies };
}

/** Orders folders so every parent comes before its children (cycles and missing parents become roots). */
export function orderFoldersParentFirst(folders: BackupFolder[]): BackupFolder[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const ordered: BackupFolder[] = [];
  const placed = new Set<string>();
  const seen = new Set<string>();
  const visit = (folder: BackupFolder) => {
    if (seen.has(folder.id)) return;
    seen.add(folder.id);
    const parent = folder.parentId ? byId.get(folder.parentId) : undefined;
    if (parent) visit(parent);
    ordered.push(parent && placed.has(parent.id) ? folder : { ...folder, parentId: null });
    placed.add(folder.id);
  };
  folders.forEach(visit);
  return ordered;
}
