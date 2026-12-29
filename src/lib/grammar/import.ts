import Papa from 'papaparse';
import { byCode } from './catalog';
import { clean, answerText, labels, type Exercise, type Release, type Revision } from './model';

export const columns = [
  'TopicCode',
  'Type',
  'Prompt',
  'Answer',
  'OptionA',
  'OptionB',
  'OptionC',
  'OptionD',
  'Alternatives',
  'Explanation',
  'ExerciseID',
];
const aliases: Record<string, string> = {
  question: 'Prompt',
  correctanswer: 'Answer',
  topic: 'TopicCode',
  id: 'ExerciseID',
  questiontype: 'Type',
  acceptedanswers: 'Alternatives',
};
const header = (s: string) => s.replace(/[\s_-]+/g, '').toLowerCase();
export type Table = { rows: string[][]; formulas: Map<number, string[]> };
export async function parseFile(name: string, bytes: ArrayBuffer): Promise<Table> {
  if (bytes.byteLength > 5 * 1024 * 1024) throw Error('Choose a file up to 5 MB.');
  const formulas = new Map<number, string[]>();
  let rows: string[][];
  if (/\.csv$/i.test(name)) {
    const parsed = Papa.parse<string[]>(new TextDecoder('utf-8', { fatal: true }).decode(bytes), {
      delimitersToGuess: [',', ';', '\t'],
    });
    if (parsed.errors.length) throw Error('Check CSV quotes and separators. ' + parsed.errors[0].message);
    rows = parsed.data;
  } else if (/\.xlsx$/i.test(name)) {
    const x = await import('xlsx');
    const book = x.read(bytes, { type: 'array', sheets: ['Exercises'], cellFormula: true });
    const sheet = book.Sheets.Exercises;
    if (!sheet)
      throw Error('Missing Exercises sheet. Use the grammar template, or choose Vocabulary for word lists.');
    const range = x.utils.decode_range(sheet['!ref'] || 'A1');
    if (range.e.r > 20000 || range.e.c > 100) throw Error('Remove unused columns or extra blank rows.');
    rows = x.utils.sheet_to_json<string[]>(sheet, {
      header: 1,
      raw: false,
      range: 0,
      blankrows: true,
      defval: '',
    });
    for (const key of Object.keys(sheet)) {
      if (!sheet[key].f && !sheet[key].F) continue;
      const { r, c } = x.utils.decode_cell(key);
      if (!r) throw Error('Replace formulas in the header with text.');
      formulas.set(r, [...(formulas.get(r) || []), rows[0][c] || x.utils.encode_col(c)]);
    }
  } else throw Error('Choose an XLSX or UTF-8 CSV file.');
  if (!rows.length) throw Error('Missing header row.');
  const count = rows.slice(1).filter((r, i) => formulas.has(i + 1) || r.some((x) => x.trim())).length;
  if (count > 1000) throw Error('Split the file into sets of up to 1,000 exercises.');
  if (!count) throw Error('Add exercises below the header. The Examples sheet is for reference only.');
  return { rows, formulas };
}
export function mapHeaders(row: string[]) {
  const mapped = row.map((s) => columns.find((col) => header(col) === header(s)) || aliases[header(s)] || '');
  if (!mapped.includes('Prompt') && row.some((s) => /^(meaning|word|vocabulary)$/i.test(s)))
    throw Error('This looks like a word list. Switch to Vocabulary.');
  return mapped;
}
export const fields = (q: Exercise) => [
  q.topic,
  q.type,
  q.prompt,
  q.answer,
  ...Array.from({ length: 4 }, (_, i) => q.options[i] || ''),
  q.alternatives.join(' || '),
  q.explanation,
  q.externalId,
];
const normalized = (v: string) => clean(v).toLowerCase();
const key = (q: Exercise) =>
  JSON.stringify([q.topic, q.type, normalized(q.prompt), q.options.map(normalized).sort()]);
const content = (q: Exercise) =>
  JSON.stringify([key(q), clean(answerText(q, q.answer)), q.alternatives.map(clean).sort(), clean(q.explanation)]);
export type Preview = {
  line: number;
  values: string[];
  exercise: Exercise;
  existing?: Revision;
  kind: 'new' | 'duplicate' | 'conflict' | 'error';
  errors: string[];
  local?: boolean;
};
export function preview(table: Table, headers: string[], fallback: string, releases: Release[]) {
  for (const h of ['Type', 'Prompt', 'Answer']) if (!headers.includes(h)) throw Error('Map the ' + h + ' column.');
  const used = headers.filter(Boolean);
  if (used.length !== new Set(used).size) throw Error('Map each column only once.');
  const known = new Map<string, Revision>(),
    byKey = new Map<string, Revision>();
  for (const release of releases)
    for (const row of release.rows) {
      if (row.version === row.live || !known.has(row.externalId)) known.set(row.externalId, row);
      if (row.version === row.live || (!row.live && !byKey.has(key(row)))) byKey.set(key(row), row);
    }
  const file = new Map<string, Preview>();
  const result: Preview[] = [];
  table.rows.slice(1).forEach((values, index) => {
    const line = index + 2;
    const errors = (table.formulas.get(line - 1) || []).map((h) => h + ' · replace the formula with text');
    if (!errors.length && !values.some((x) => x.trim())) return;
    const get = (h: string) => (values[headers.indexOf(h)] || '').normalize('NFC').trim();
    const type = get('Type').toLowerCase() as Exercise['type'];
    const topic = (get('TopicCode') || fallback).toUpperCase();
    const prompt = get('Prompt'),
      answer = get('Answer'),
      id = get('ExerciseID');
    const options = columns.slice(4, 8).map(get);
    while (options.length && !options.at(-1)) options.pop();
    const alternatives = get('Alternatives')
      .split('||')
      .map((x) => x.trim())
      .filter(Boolean);
    if (!byCode.has(topic)) errors.push('TopicCode · choose a valid code');
    if (!Object.hasOwn(labels, type)) errors.push('Type · use mcq, gap, correct or rewrite');
    if (!prompt) errors.push('Prompt · add a question');
    if (!answer) errors.push('Answer · enter a solution');
    if (id.length > 150) errors.push('ExerciseID · limit to 150 characters');
    if (type === 'mcq') {
      if (options.length < 2 || options.includes(''))
        errors.push('Option' + ('ABCD'[options.indexOf('')] || 'B') + ' · provide 2–4 consecutive choices');
      if (new Set(options.map(normalized)).size !== options.length) errors.push('Options · remove duplicates');
      if (!/^[A-D]$/i.test(answer) || 'ABCD'.indexOf(answer.toUpperCase()) >= options.length)
        errors.push('Answer · choose an existing letter');
      if (alternatives.length) errors.push('Alternatives · clear for multiple choice');
    } else if (options.length) errors.push('Options · clear for typed answers');
    if (type === 'gap' && (prompt.match(/___/g)?.length !== 1 || prompt.includes('____')))
      errors.push('Prompt · use exactly one ___');
    const exercise: Exercise = {
      topic,
      type,
      prompt,
      answer: type === 'mcq' ? answer.toUpperCase() : answer,
      options,
      alternatives,
      explanation: get('Explanation'),
      externalId: id,
    };
    const match = id ? known.get(id) : byKey.get(key(exercise));
    const existing = match ? known.get(match.externalId) : undefined;
    const item: Preview = {
      line,
      values,
      exercise,
      existing,
      errors,
      kind: errors.length
        ? 'error'
        : !existing
          ? 'new'
          : content(existing) === content(exercise)
            ? 'duplicate'
            : 'conflict',
    };
    if (existing) exercise.externalId = existing.externalId;
    const identity = exercise.externalId ? 'id:' + exercise.externalId : key(exercise);
    const first = file.get(identity);
    if (first) {
      item.local = true;
      if (content(first.exercise) !== content(exercise)) {
        for (const entry of [first, item]) {
          entry.kind = 'error';
          entry.errors.push('ExerciseID · conflicting rows in this file');
        }
      } else if (!errors.length) item.kind = 'duplicate';
    } else file.set(identity, item);
    result.push(item);
  });
  return result;
}
export function csv(name: string, rows: string[][]) {
  const data = Papa.unparse(rows, { escapeFormulae: /^\s*[=+\-@\t\r]/ });
  const url = URL.createObjectURL(new Blob(['\ufeff', data], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
