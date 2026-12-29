import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as x from 'xlsx';
import { columns, mapHeaders, parseFile, preview, type Table } from '@/lib/grammar/import';
import { topics, groups, byCode } from '@/lib/grammar/catalog';
import { lessons } from '@/lib/grammar/lessons';
import { matches, selectItems, type Item, type Revision, type Release } from '@/lib/grammar/model';
const file = readFileSync('public/Grammar-Import-v1.xlsx');
const book = x.read(file);
const examples = x.utils.sheet_to_json<string[]>(book.Sheets.Examples, { header: 1, blankrows: false });
const rows = (lines: string[][]) => preview({ rows: [columns, ...lines], formulas: new Map() }, columns, '', []);
it('provides a complete lesson for every import topic', () => {
  expect(Object.keys(lessons).sort()).toEqual(topics.map((t) => t.code).sort());
  for (const { code } of topics) {
    const { rule, pair, mistake, fix, note } = lessons[code];
    expect(new Set(pair.map(([example]) => example.trim())).size, code).toBeGreaterThanOrEqual(2);
    for (const text of [rule, ...pair.flat(), mistake, fix, note]) {
      expect(text.trim(), code).not.toBe('');
    }
    expect(fix.trim(), code).not.toEqual(mistake.trim());
  }
});
it('matches the Topics sheet and reads Exercises only, ignoring Examples and Guide', async () => {
  expect(topics.length).toBe(48);
  expect(byCode.size).toBe(48);
  expect(groups).toHaveLength(8);
  for (const t of topics) for (const code of t.prior) expect(byCode.has(code)).toBe(true);
  await expect(parseFile('empty.xlsx', Uint8Array.from(file).buffer)).rejects.toThrow('Examples');
  const wb = x.utils.book_new();
  x.utils.book_append_sheet(wb, book.Sheets.Examples, 'Exercises');
  x.utils.book_append_sheet(wb, book.Sheets.Examples, 'Examples');
  const table = await parseFile('data.xlsx', x.write(wb, { type: 'array', bookType: 'xlsx' }));
  const test = preview(table, mapHeaders(table.rows[0]), '', []);
  expect(test.map((r) => r.kind)).toEqual(Array(4).fill('new'));
  const [mcq, gap, correct, rewrite] = test.map((r) => r.exercise);
  expect(matches(mcq, 'B')).toBe(true);
  expect(matches(gap, ' FINISHED ')).toBe(true);
  expect(matches(gap, 'have finished')).toBe(false);
  expect(matches(correct, 'she enjoys reading at night.')).toBe(false);
  expect(matches(rewrite, 'We played outside despite the rain.')).toBe(true);
  expect(matches(rewrite, 'Despite the rain we played outside.')).toBe(false);
  expect(matches({ ...rewrite, answer: 'It’s mine.' }, "It's mine.")).toBe(true);
  wb.Sheets.Exercises.D2 = { t: 'n', f: '1+1', v: 2 };
  const bad = await parseFile('data.xlsx', x.write(wb, { type: 'array', bookType: 'xlsx' }));
  expect(preview(bad, columns, '', [])[0].errors.join()).toMatch(/Answer.*formula/);
});
it('maps aliases, respects explicit topic codes, keeps line breaks and rejects ambiguous answers', async () => {
  const csv = 'TopicCode,Type,Question,Correct Answer\r\n,gap,"Tôi,\n___",went\r\nZZZ,gap,___,go';
  const table = await parseFile('test.csv', new TextEncoder().encode(csv).buffer as ArrayBuffer);
  const res = preview(table, mapHeaders(table.rows[0]), 'T03', []);
  expect(res[0].exercise).toMatchObject({ topic: 'T03', prompt: 'Tôi,\n___' });
  expect(res[1].errors[0]).toContain('TopicCode');
  const invalid = rows([
    ['S01', 'mcq', 'a', 'D', 'one', 'two'],
    ['S02', 'gap', '___ and ___', 'x'],
    ['T03', 'mcq', 'a', 'A', 'a', '', 'b'],
    ['T03', 'mcq', 'b', 'B', 'a', 'A'],
  ]);
  expect(invalid.every((r) => r.kind === 'error')).toBe(true);
  const sample = examples[1],
    other = sample.map((v, i) => (i === 3 ? 'A' : v));
  expect(rows([sample, other]).map((r) => r.kind)).toEqual(['error', 'error']);
  expect(rows([sample, sample]).map((r) => r.kind)).toEqual(['new', 'duplicate']);
  const current: Revision = { ...rows([sample])[0].exercise, live: 'x', version: 'x', base: null, previous: null };
  const sets: Release[] = [{ id: 's', status: 'published', title: 'x', rows: [current] }];
  const withoutId: Table = { rows: [columns, other.slice(0, 10)], formulas: new Map() };
  expect(preview(withoutId, columns, '', sets)[0].kind).toBe('conflict');
});
it('handles a thousand rows and caps selection without repeating', async () => {
  const csv =
    'Type,Prompt,Answer\n' +
    Array.from({ length: 1000 }, (_, i) => 'gap,Question ' + i + ' ___,answer').join('\n');
  const parse = (s: string) => parseFile('set.csv', new TextEncoder().encode(s).buffer as ArrayBuffer);
  const table = await parse(csv);
  expect(preview(table, table.rows[0], 'T03', [])).toHaveLength(1000);
  await expect(parse(csv + '\ngap,___,x')).rejects.toThrow('1,000');
  const items = [
    { id: 'new', last: null, due: null },
    { id: 'old', last: '2025-12-11', due: '2026-01-01' },
  ] as Item[];
  expect(selectItems(items, '2026-01-01', 5).map((i) => i.id)).toEqual(['old', 'new']);
});
