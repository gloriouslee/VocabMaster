import Papa from 'papaparse';
import {
  Folder,
  ImportParseResult,
  PastedListFormat,
  PastedListSummary,
  PlannedImportFolder,
  RawImportRecord,
  Vocabulary,
  WordType,
} from '@/types';
import { normalizeWord } from './normalizeWord';
import { normalizeLevel } from './vocabDefaults';

export const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 10_000;
/** Plain-text exports (Quizlet, Anki, tab-separated sheets) go through the pasted-list parser. */
export const TEXT_IMPORT_EXTENSIONS = ['.txt', '.tsv'];

/** Header aliases (English and Vietnamese) accepted for each column, compared case-insensitively. */
const COLUMN_KEYS = {
  word: ['word', 'tu', 'từ', 'term', 'vocabulary'],
  meaning: ['vietnamese meaning', 'meaning', 'nghia', 'nghĩa', 'definition', 'translation'],
  wordType: ['word type', 'type', 'loai tu', 'loại từ', 'pos', 'part of speech'],
  phonetic: ['phonetic', 'phien am', 'phiên âm', 'pronunciation'],
  level: ['level', 'band', 'trinh do', 'trình độ', 'cefr'],
  example: ['example sentence', 'example', 'vi du', 'ví dụ', 'sentence'],
  folder: ['folder', 'category', 'topic', 'danh muc', 'danh mục'],
  collocations: ['collocations', 'collocation', 'ket hop tu', 'kết hợp từ'],
  wordFamily: ['word family', 'family', 'ho tu', 'họ từ'],
  synonyms: ['synonyms', 'synonym', 'tu dong nghia', 'từ đồng nghĩa'],
  notes: ['notes', 'note', 'ghi chu', 'ghi chú'],
};
/** Column order assumed for lists without a header row; it mirrors the download template. */
const POSITIONAL_KEYS = ['word', 'vietnamese meaning', 'word type', 'phonetic', 'level', 'example sentence', 'folder', 'collocations', 'word family', 'synonyms', 'notes'];
/** Entries inside a list cell ("heavy rain; light rain") are separated by semicolons. */
export const LIST_CELL_SEPARATOR = '; ';

type ImportRow = Record<string, unknown>;

/** The optional content columns a row may carry besides the core fields. */
export interface ImportRecordContent {
  collocations: string[];
  wordFamily: string[];
  synonyms: string[];
  notes: string;
}

export type ParsedImportRecord = RawImportRecord & ImportRecordContent;

export interface ParsedImportResult extends ImportParseResult {
  records: ParsedImportRecord[];
}

/** Splits a "; "-separated cell into trimmed, non-empty entries. */
export function splitListCell(raw: string | undefined): string[] {
  return (raw || '').split(';').map((entry) => entry.trim()).filter(Boolean);
}

/** Maps English and Vietnamese part-of-speech names (and common abbreviations) to the app's word types. */
export function normalizeWordType(raw: string): WordType {
  const lower = raw.trim().toLowerCase();
  if (!lower) return 'other';
  if (/^(danh từ|danh tu|dt\b)/.test(lower)) return 'noun';
  if (/^(động từ|dong tu|đt\b)/.test(lower)) return 'verb';
  if (/^(tính từ|tinh tu|tt\b)/.test(lower)) return 'adjective';
  if (/^(trạng từ|trang tu|phó từ|pho tu|trt\b)/.test(lower)) return 'adverb';
  if (/^(cụm từ|cum tu)/.test(lower)) return 'phrase';
  if (/^(thành ngữ|thanh ngu)/.test(lower)) return 'idiom';
  if (lower.includes('phrase')) return 'phrase';
  if (lower.includes('idiom')) return 'idiom';
  if (lower.startsWith('adj')) return 'adjective';
  if (lower.startsWith('adv')) return 'adverb';
  if (lower.startsWith('n')) return 'noun';
  if (lower.startsWith('v')) return 'verb';
  return 'other';
}

export async function parseImportFile(
  file: File,
  existingVocabularies: Vocabulary[]
): Promise<ParsedImportResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('This file is larger than 20 MB. Split it into smaller files and try again.');
  }
  const fileName = file.name.toLowerCase();
  let rows: ImportRow[] = [];

  if (fileName.endsWith('.csv')) {
    rows = await parseCsv(file);
  } else if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
    rows = await parseExcel(file);
  } else if (TEXT_IMPORT_EXTENSIONS.some((extension) => fileName.endsWith(extension))) {
    return parsePastedText(await file.text(), existingVocabularies);
  } else {
    throw new Error('Unsupported file format. Please upload a .csv, .xlsx, .txt or .tsv file.');
  }

  assertRowLimit(rows.length);
  return { records: buildRecords(rows, existingVocabularies), summary: null };
}

/** Separators tried in order; the first one present on at least half of the lines wins. */
const DELIMITERS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'tab', pattern: /\t/ },
  { label: ' - ', pattern: /\s[-–—]\s/ },
  { label: ':', pattern: /:/ },
  { label: ';', pattern: /;/ },
  { label: ',', pattern: /,/ },
];
/** Anki's "#separator:" directive values. */
const ANKI_SEPARATORS: Record<string, string> = { tab: 'tab', comma: ',', semicolon: ';', colon: ':', pipe: '|', space: 'space' };

/**
 * Parses a pasted list (Quizlet or Anki export, Google Sheets cells, or a hand-written
 * "word - meaning" list). Lines starting with # are Anki directives and are honoured
 * for the separator and tags column, then dropped. A recognised header row switches
 * to named columns; otherwise columns follow the template order.
 */
export function parsePastedText(text: string, existingVocabularies: Vocabulary[]): ParsedImportResult {
  let forcedDelimiter: string | null = null;
  let tagsColumn: number | null = null;
  let sawDirective = false;
  const lines: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      sawDirective = true;
      const separator = /^#separator:\s*(.+)$/i.exec(line);
      if (separator) forcedDelimiter = ANKI_SEPARATORS[separator[1].trim().toLowerCase()] ?? separator[1].trim();
      const tags = /^#tags column:\s*(\d+)$/i.exec(line);
      if (tags) tagsColumn = Number(tags[1]) - 1;
      continue;
    }
    lines.push(line);
  }
  if (lines.length === 0) {
    throw new Error('Paste at least one line in the form "word<tab>meaning" or "word - meaning".');
  }
  assertRowLimit(lines.length);

  const delimiterLabel = forcedDelimiter ?? detectDelimiter(lines);
  if (!delimiterLabel) {
    throw new Error('Could not find a separator between word and meaning. Put a tab, " - ", ":", ";" or "," on each line.');
  }

  let cellRows = lines.map((line) => splitLine(line, delimiterLabel));
  if (tagsColumn !== null) {
    cellRows = cellRows.map((cells) => cells.filter((_, index) => index !== tagsColumn));
  }

  const header = cellRows[0];
  const hasHeader = looksLikeHeader(header);
  const dataRows = hasHeader ? cellRows.slice(1) : cellRows;
  const keys = hasHeader ? header.map((cell) => cell.trim()) : POSITIONAL_KEYS;
  const rows: ImportRow[] = dataRows.map((cells) => {
    const row: ImportRow = {};
    keys.forEach((key, index) => { if (key) row[key] = cells[index] ?? ''; });
    return row;
  });

  let format: PastedListFormat = 'text';
  if (sawDirective) format = 'anki';
  else if (hasHeader) format = 'sheets';
  else if (delimiterLabel === 'tab') format = 'quizlet';

  return {
    records: buildRecords(rows, existingVocabularies),
    summary: { format, delimiter: delimiterLabel, lineCount: rows.length },
  };
}

/** One-line hint such as "Looks like a Quizlet export: 42 lines" for the preview step. */
export function describePastedList(summary: PastedListSummary): string {
  const count = `${summary.lineCount} ${summary.lineCount === 1 ? 'line' : 'lines'}`;
  switch (summary.format) {
    case 'quizlet': return `Looks like a Quizlet export: ${count}`;
    case 'anki': return `Looks like an Anki export: ${count}`;
    case 'sheets': return `Looks like a spreadsheet paste with a header row: ${count}`;
    default: return `Looks like a plain list separated by “${summary.delimiter}”: ${count}`;
  }
}

function detectDelimiter(lines: string[]): string | null {
  const needed = Math.ceil(lines.length / 2);
  for (const delimiter of DELIMITERS) {
    const hits = lines.filter((line) => delimiter.pattern.test(line)).length;
    if (hits >= needed) return delimiter.label;
  }
  return null;
}

function splitLine(line: string, delimiter: string): string[] {
  // Word and meaning only: split at the first dash or colon so meanings may contain them.
  if (delimiter === ' - ') {
    const match = /\s[-–—]\s/.exec(line);
    return match ? [line.slice(0, match.index), line.slice(match.index + match[0].length)] : [line];
  }
  if (delimiter === ':') {
    const index = line.indexOf(':');
    return index === -1 ? [line] : [line.slice(0, index), line.slice(index + 1)];
  }
  const char = delimiter === 'tab' ? '\t' : delimiter === 'space' ? ' ' : delimiter;
  // Quoted cells (Anki, CSV) go through Papa one line at a time so a stray quote never swallows the next line.
  const cells = line.includes('"')
    ? (Papa.parse<string[]>(line, { delimiter: char, header: false }).data[0] ?? [line])
    : line.split(char);
  return cells.map((cell) => cell.trim());
}

/** A header row names at least the word and meaning columns. */
function looksLikeHeader(cells: string[]): boolean {
  const lower = cells.map((cell) => cell.trim().toLowerCase());
  const hasWord = lower.some((cell) => COLUMN_KEYS.word.includes(cell));
  const hasMeaning = lower.some((cell) => COLUMN_KEYS.meaning.includes(cell));
  return hasWord && hasMeaning;
}

function assertRowLimit(count: number): void {
  if (count > MAX_IMPORT_ROWS) {
    throw new Error(`This file has ${count.toLocaleString()} rows. Import up to ${MAX_IMPORT_ROWS.toLocaleString()} rows at a time.`);
  }
}

function buildRecords(rows: ImportRow[], existingVocabularies: Vocabulary[]): ParsedImportRecord[] {
  const existingWordSet = new Set(
    existingVocabularies.map((v) => normalizeWord(v.word))
  );
  const seenInBatch = new Set<string>();
  const stamp = Date.now();

  return rows.map((row, index) => {
    const word = getRowValue(row, COLUMN_KEYS.word)?.trim() || '';
    const meaning = getRowValue(row, COLUMN_KEYS.meaning)?.trim() || '';
    const rawWordType = getRowValue(row, COLUMN_KEYS.wordType)?.trim() || '';
    const phonetic = getRowValue(row, COLUMN_KEYS.phonetic)?.trim() || '';
    const level = normalizeLevel(getRowValue(row, COLUMN_KEYS.level));
    const example = getRowValue(row, COLUMN_KEYS.example)?.trim() || '';
    const folderName = getRowValue(row, COLUMN_KEYS.folder)?.trim() || '';
    const collocations = splitListCell(getRowValue(row, COLUMN_KEYS.collocations));
    const wordFamily = splitListCell(getRowValue(row, COLUMN_KEYS.wordFamily));
    const synonyms = splitListCell(getRowValue(row, COLUMN_KEYS.synonyms));
    const notes = getRowValue(row, COLUMN_KEYS.notes)?.trim() || '';

    const errors: string[] = [];

    if (!word) errors.push('Missing required field: Word');
    if (!meaning) errors.push('Missing required field: Vietnamese Meaning');
    // Word type is optional in many source lists; use a neutral fallback instead of rejecting the row.
    let normalizedWordType: WordType = 'other';
    if (rawWordType) {
      normalizedWordType = normalizeWordType(rawWordType);
    }

    const lowerWord = normalizeWord(word);
    let status: 'valid' | 'duplicate' | 'invalid' = 'valid';

    if (errors.length > 0) {
      status = 'invalid';
    } else if (existingWordSet.has(lowerWord) || seenInBatch.has(lowerWord)) {
      status = 'duplicate';
      errors.push('Duplicate word detected in library or batch');
    }

    if (word && errors.length === 0) {
      seenInBatch.add(lowerWord);
    }

    return {
      id: `import-${index}-${stamp}`,
      word,
      meaning,
      wordType: normalizedWordType,
      phonetic,
      level,
      example,
      folderName,
      collocations,
      wordFamily,
      synonyms,
      notes,
      status,
      validationErrors: errors,
    };
  });
}

function getRowValue(row: ImportRow, keys: string[]): string | undefined {
  const rowKeys = Object.keys(row);
  for (const k of keys) {
    const matchKey = rowKeys.find(
      (rk) => rk.toLowerCase().trim() === k.toLowerCase().trim()
    );
    if (matchKey && row[matchKey] !== undefined && row[matchKey] !== null) {
      return String(row[matchKey]);
    }
  }
  return undefined;
}

/** Splits "Environment / Climate" into its folder segments, ignoring blank ones. */
export function splitFolderPath(raw: string): string[] {
  return raw.split('/').map((segment) => segment.trim()).filter(Boolean);
}

/**
 * Resolves folder columns against the learner's folder tree. "Parent / Child" paths
 * reuse existing folders level by level and plan the missing ones, parents before
 * children, so the import RPC can insert them in order. A bare name still matches a
 * folder at any depth, as it did before nested paths were supported.
 */
export function createFolderResolver(
  existingFolders: Folder[],
  makeId: () => string = () => crypto.randomUUID(),
): { resolve: (folderColumn: string) => string | null; created: PlannedImportFolder[] } {
  const byId = new Map(existingFolders.map((folder) => [folder.id, folder]));
  const byPath = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const folder of existingFolders) {
    const segments: string[] = [];
    const seen = new Set<string>();
    let current: Folder | undefined = folder;
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      segments.unshift(normalizeWord(current.name));
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    byPath.set(segments.join(' / '), folder.id);
    byName.set(normalizeWord(folder.name), folder.id);
  }
  const created: PlannedImportFolder[] = [];

  const resolve = (folderColumn: string): string | null => {
    const segments = splitFolderPath(folderColumn);
    if (segments.length === 0) return null;
    const fullPath = segments.map(normalizeWord).join(' / ');
    const exact = byPath.get(fullPath);
    if (exact) return exact;
    if (segments.length === 1) {
      const anyDepth = byName.get(normalizeWord(segments[0]));
      if (anyDepth) return anyDepth;
    }

    let parentId: string | null = null;
    let path = '';
    for (const segment of segments) {
      path = path ? `${path} / ${normalizeWord(segment)}` : normalizeWord(segment);
      let id = byPath.get(path);
      if (!id) {
        id = makeId();
        byPath.set(path, id);
        created.push({ id, name: segment, parentId });
      }
      parentId = id;
    }
    return parentId;
  };

  return { resolve, created };
}

async function parseCsv(file: File): Promise<ImportRow[]> {
  // Parsing the text (not the File) keeps this usable where FileReader is missing, e.g. in tests.
  const text = await file.text();
  return new Promise((resolve, reject) => {
    Papa.parse<ImportRow>(text, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => resolve(results.data),
      error: (error: Error) => reject(error),
    });
  });
}

async function parseExcel(file: File): Promise<ImportRow[]> {
  // xlsx is a large dependency; load it only when a workbook actually arrives.
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json<ImportRow>(worksheet);
}
