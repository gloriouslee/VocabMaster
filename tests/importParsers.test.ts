import { describe, expect, it, vi } from 'vitest';
import {
  createFolderResolver,
  describePastedList,
  parseImportFile,
  parsePastedText,
  splitFolderPath,
  splitListCell,
} from '@/lib/excelCsvParser';
import { DEFAULT_LEVEL, normalizeLevel } from '@/lib/vocabDefaults';
import type { Folder } from '@/types';
import { makeWord } from './fixtures';

// The mock factory runs the first time anything imports 'xlsx', which lets the
// tests prove that CSV and text imports never pull the workbook library in.
const xlsxState = vi.hoisted(() => ({ loaded: false }));
vi.mock('xlsx', async (importOriginal) => {
  xlsxState.loaded = true;
  return importOriginal<typeof import('xlsx')>();
});

describe('normalizeLevel', () => {
  it('turns numbers and band spellings into "Band X.Y"', () => {
    expect(normalizeLevel('7')).toBe('Band 7.0');
    expect(normalizeLevel('band7')).toBe('Band 7.0');
    expect(normalizeLevel('Band 6.5')).toBe('Band 6.5');
    expect(normalizeLevel(' IELTS 6,5 ')).toBe('Band 6.5');
    expect(normalizeLevel('7.0+')).toBe('Band 7.0');
  });

  it('rounds to the nearest half band', () => {
    expect(normalizeLevel('6.7')).toBe('Band 6.5');
    expect(normalizeLevel('6.8')).toBe('Band 7.0');
  });

  it('maps CEFR levels', () => {
    expect(normalizeLevel('B2')).toBe('Band 6.0');
    expect(normalizeLevel('c1')).toBe('Band 7.5');
  });

  it('keeps unknown labels and leaves empty input empty', () => {
    expect(normalizeLevel('Advanced')).toBe('Advanced');
    expect(normalizeLevel('Band 6.0-7.0')).toBe('Band 6.0-7.0');
    expect(normalizeLevel('12')).toBe('12');
    expect(normalizeLevel('')).toBe('');
    expect(normalizeLevel(undefined)).toBe('');
    expect(DEFAULT_LEVEL).toBe('Band 6.5');
  });
});

describe('parsePastedText', () => {
  it('reads a Quizlet export (tab between term and definition)', () => {
    const { records, summary } = parsePastedText('mitigate\tgiảm nhẹ\nresilient\tkiên cường\n', []);
    expect(records.map((r) => [r.word, r.meaning, r.status])).toEqual([
      ['mitigate', 'giảm nhẹ', 'valid'],
      ['resilient', 'kiên cường', 'valid'],
    ]);
    expect(summary).toEqual({ format: 'quizlet', delimiter: 'tab', lineCount: 2 });
    expect(describePastedList(summary!)).toBe('Looks like a Quizlet export: 2 lines');
  });

  it('honours Anki directives, drops them and removes the tags column', () => {
    const text = [
      '#separator:tab',
      '#html:false',
      '#tags column:3',
      'mitigate\tgiảm nhẹ\tenvironment',
      'emission\tkhí thải\tenvironment',
    ].join('\n');
    const { records, summary } = parsePastedText(text, []);
    expect(records).toHaveLength(2);
    expect(records[0].word).toBe('mitigate');
    expect(records[0].meaning).toBe('giảm nhẹ');
    // The tag never leaks into the word type column.
    expect(records[0].wordType).toBe('other');
    expect(summary?.format).toBe('anki');
    expect(describePastedList(summary!)).toBe('Looks like an Anki export: 2 lines');
  });

  it('uses the header row when a spreadsheet paste includes one', () => {
    const text = 'Word\tVietnamese Meaning\tLevel\tFolder\nmitigate\tgiảm nhẹ\t7\tEnvironment / Climate';
    const { records, summary } = parsePastedText(text, []);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ word: 'mitigate', meaning: 'giảm nhẹ', level: 'Band 7.0', folderName: 'Environment / Climate' });
    expect(summary).toEqual({ format: 'sheets', delimiter: 'tab', lineCount: 1 });
  });

  it('tries delimiters in order: tab, " - ", ":", ";", ","', () => {
    expect(parsePastedText('mitigate - giảm nhẹ, làm dịu', []).records[0].meaning).toBe('giảm nhẹ, làm dịu');
    expect(parsePastedText('mitigate – giảm nhẹ', []).records[0].meaning).toBe('giảm nhẹ');
    expect(parsePastedText('mitigate: giảm nhẹ: làm dịu', []).records[0].meaning).toBe('giảm nhẹ: làm dịu');
    expect(parsePastedText('mitigate; giảm nhẹ', []).records[0].meaning).toBe('giảm nhẹ');
    const comma = parsePastedText('mitigate,giảm nhẹ\nemission,khí thải', []);
    expect(comma.records[1]).toMatchObject({ word: 'emission', meaning: 'khí thải' });
    expect(comma.summary?.format).toBe('text');
    expect(describePastedList(comma.summary!)).toBe('Looks like a plain list separated by “,”: 2 lines');
  });

  it('picks the separator present on at least half the lines', () => {
    const text = 'a - nghĩa a\nb - nghĩa b\nc, no dash here';
    const { records, summary } = parsePastedText(text, []);
    expect(summary?.delimiter).toBe(' - ');
    expect(records[2].status).toBe('invalid');
  });

  it('keeps quoted cells together', () => {
    const { records } = parsePastedText('mitigate,"giảm nhẹ, làm dịu bớt"', []);
    expect(records[0].meaning).toBe('giảm nhẹ, làm dịu bớt');
  });

  it('flags duplicates against the library and within the paste', () => {
    const existing = [makeWord({ id: '1', word: 'Mitigate' })];
    const { records } = parsePastedText('mitigate\tx\nemission\ty\nEmission\tz', existing);
    expect(records.map((r) => r.status)).toEqual(['duplicate', 'valid', 'duplicate']);
  });

  it('rejects empty input and lists without a separator', () => {
    expect(() => parsePastedText('\n\n', [])).toThrow(/at least one line/);
    expect(() => parsePastedText('mitigate\nemission', [])).toThrow(/separator/);
  });

  it('reads the optional content columns as "; "-separated lists', () => {
    const text = [
      'Word\tVietnamese Meaning\tCollocations\tWord family\tSynonyms\tNotes',
      'mitigate\tgiảm nhẹ\tmitigate the impact; mitigate risk;\tmitigation; mitigating\talleviate\tFrom my essay',
      'emission\tkhí thải\t\t\t\t',
    ].join('\n');
    const { records } = parsePastedText(text, []);
    expect(records[0]).toMatchObject({
      word: 'mitigate',
      collocations: ['mitigate the impact', 'mitigate risk'],
      wordFamily: ['mitigation', 'mitigating'],
      synonyms: ['alleviate'],
      notes: 'From my essay',
      status: 'valid',
    });
    expect(records[1]).toMatchObject({ word: 'emission', collocations: [], wordFamily: [], synonyms: [], notes: '' });
  });

  it('accepts Vietnamese headers for the content columns', () => {
    const { records } = parsePastedText('Từ\tNghĩa\tKết hợp từ\tHọ từ\tTừ đồng nghĩa\tGhi chú\nrain\tmưa\theavy rain\trainy\tdrizzle\tnote', []);
    expect(records[0]).toMatchObject({ collocations: ['heavy rain'], wordFamily: ['rainy'], synonyms: ['drizzle'], notes: 'note' });
  });
});

describe('splitListCell', () => {
  it('splits on semicolons and drops blanks', () => {
    expect(splitListCell('a; b ;;c')).toEqual(['a', 'b', 'c']);
    expect(splitListCell('')).toEqual([]);
    expect(splitListCell(undefined)).toEqual([]);
  });
});

describe('parseImportFile', () => {
  it('parses CSV without loading xlsx', async () => {
    const csv = '﻿Word,Vietnamese Meaning,Level,Collocations,Notes\nmitigate,"giảm nhẹ, làm dịu",band 7,"mitigate the impact; mitigate risk",my note\n';
    const file = new File([csv], 'words.csv', { type: 'text/csv' });
    const { records, summary } = await parseImportFile(file, []);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ word: 'mitigate', meaning: 'giảm nhẹ, làm dịu', level: 'Band 7.0', status: 'valid', collocations: ['mitigate the impact', 'mitigate risk'], notes: 'my note', synonyms: [] });
    expect(summary).toBeNull();
    expect(xlsxState.loaded).toBe(false);
  });

  it('routes .txt and .tsv files through the pasted-list parser', async () => {
    const file = new File(['mitigate\tgiảm nhẹ\n'], 'quizlet.txt', { type: 'text/plain' });
    const { records, summary } = await parseImportFile(file, []);
    expect(records[0].word).toBe('mitigate');
    expect(summary?.format).toBe('quizlet');
    expect(xlsxState.loaded).toBe(false);
  });

  it('rejects unknown extensions', async () => {
    await expect(parseImportFile(new File(['x'], 'words.pdf'), [])).rejects.toThrow(/Unsupported/);
  });

  it('loads xlsx only for workbooks', async () => {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet([['Word', 'Vietnamese Meaning'], ['mitigate', 'giảm nhẹ']]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Sheet1');
    const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const file = new File([bytes], 'words.xlsx');
    const { records } = await parseImportFile(file, []);
    expect(records[0]).toMatchObject({ word: 'mitigate', meaning: 'giảm nhẹ' });
    expect(xlsxState.loaded).toBe(true);
  });
});

describe('folder paths', () => {
  const folders: Folder[] = [
    { id: 'env', name: 'Environment', parentId: null, createdAt: '' },
    { id: 'climate', name: 'Climate', parentId: 'env', createdAt: '' },
    { id: 'edu', name: 'Education', parentId: null, createdAt: '' },
  ];
  const ids = () => { let n = 0; return () => `new-${++n}`; };

  it('splits "Parent / Child" paths', () => {
    expect(splitFolderPath(' Environment / Climate ')).toEqual(['Environment', 'Climate']);
    expect(splitFolderPath('/ Solo /')).toEqual(['Solo']);
    expect(splitFolderPath('   ')).toEqual([]);
  });

  it('reuses existing folders by path and by bare name at any depth', () => {
    const resolver = createFolderResolver(folders, ids());
    expect(resolver.resolve('environment / climate')).toBe('climate');
    expect(resolver.resolve('Climate')).toBe('climate');
    expect(resolver.resolve('Education')).toBe('edu');
    expect(resolver.created).toEqual([]);
  });

  it('plans missing levels under the matching parent, parents first', () => {
    const resolver = createFolderResolver(folders, ids());
    expect(resolver.resolve('Environment / Energy')).toBe('new-1');
    expect(resolver.resolve('Health / Diet / Sugar')).toBe('new-4');
    // A second row with the same path reuses the planned folder.
    expect(resolver.resolve('health / diet')).toBe('new-3');
    expect(resolver.created).toEqual([
      { id: 'new-1', name: 'Energy', parentId: 'env' },
      { id: 'new-2', name: 'Health', parentId: null },
      { id: 'new-3', name: 'Diet', parentId: 'new-2' },
      { id: 'new-4', name: 'Sugar', parentId: 'new-3' },
    ]);
  });

  it('returns null for an empty folder column', () => {
    expect(createFolderResolver(folders, ids()).resolve(' / ')).toBeNull();
  });
});
