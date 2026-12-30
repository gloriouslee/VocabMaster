'use client';
import { useMessage } from '@/components/Appearance';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import sample from '@/lib/grammar/sample.json';
import { topics } from '@/lib/grammar/catalog';
import { grammar, errorText } from '@/lib/grammar/api';
import { answerText, labels, matches, type Exercise, type Release } from '@/lib/grammar/model';
import {
  columns,
  parseFile,
  mapHeaders,
  preview,
  csv,
  fields,
  type Table,
  type Preview,
} from '@/lib/grammar/import';
import { field, link, Notice, panel, practice, useAction, useGrammar } from './shared';

function Example({ q }: { q: Exercise }) {
  const ui = useMessage();
  const [response, setResponse] = useState('');
  const [checked, setChecked] = useState(false);
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm [overflow-wrap:anywhere]">
      <p className="text-slate-600">
        {q.topic} · {ui(labels[q.type])}
      </p>
      <p className="whitespace-pre-wrap text-base font-medium">{q.prompt}</p>
      {q.type === 'mcq' ? (
        q.options.map((x, i) => (
          <button
            type="button"
            key={i}
            className={
              'block w-full text-left rounded-lg border p-3 ' +
              (response === 'ABCD'[i] ? 'bg-blue-100 border-blue-600' : 'bg-white')
            }
            aria-pressed={response === 'ABCD'[i]}
            onClick={() => {
              setResponse('ABCD'[i]);
              setChecked(false);
            }}
          >
            {'ABCD'[i]} · {x}
          </button>
        ))
      ) : (
        <input
          aria-label={ui("Try a sample answer")}
          className={field}
          placeholder={ui("Type your answer")}
          value={response}
          onChange={(e) => {
            setResponse(e.target.value);
            setChecked(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && response.trim()) setChecked(true);
          }}
        />
      )}
      <button type="button" className={link} disabled={!response.trim()} onClick={() => setChecked(true)}>
        {ui("Check answer")}
      </button>
      {checked && (
        <p role="status" className="font-semibold">
          {matches(q, response) ? ui("Correct") : ui("No match for this answer")}
        </p>
      )}
      <details>
        <summary className="cursor-pointer font-semibold text-blue-700">{ui("Answer & explanation")}</summary>
        <p>{[answerText(q, q.answer), ...q.alternatives].join(' / ')}</p>
        <p>{q.explanation}</p>
      </details>
    </div>
  );
}
export default function Import() {
  const ui = useMessage();
  const params = useSearchParams();
  const { data, error, loading } = useGrammar(),
    { run, busy, warning } = useAction();
  const [sets, setSets] = useState<Release[]>([]),
    [ready, setReady] = useState(false);
  const [table, setTable] = useState<Table>(),
    [headers, setHeaders] = useState<string[]>([]);
  const [fileIndex, setFileIndex] = useState(0);
  const [source, setSource] = useState(''),
    [title, setTitle] = useState(''),
    [topic, setTopic] = useState(params.get('topic') || '');
  const [partial, setPartial] = useState(false),
    [choices, setChoices] = useState<Record<number, string>>({});
  const [request, setRequest] = useState(''),
    [notice, setNotice] = useState(''),
    [loadError, setLoadError] = useState('');
  const [expanded, setExpanded] = useState(''),
    [page, setPage] = useState(0);
  const [limit, setLimit] = useState(25);
  useEffect(() => {
    if (data.publisher)
      void grammar('editor')
        .then((s) => {
          setSets(s);
          setReady(true);
        })
        .catch((e) => setLoadError(errorText(e)));
  }, [data.publisher]);
  function reset() {
    setChoices({});
    setPage(0);
    setPartial(false);
    setRequest(crypto.randomUUID());
    setNotice('');
  }
  const check = useMemo(() => {
    try {
      return { rows: table ? preview(table, headers, topic, sets) : [], issue: '' };
    } catch (e) {
      return { rows: [], issue: errorText(e) };
    }
  }, [sets, headers, topic, table]);
  const rows = check.rows,
    errors = rows.filter((r) => r.kind === 'error'),
    conflicts = rows.filter((r) => r.kind === 'conflict');
  const accepted = rows.filter(
    (r) => r.kind === 'new' || (r.kind === 'conflict' && choices[r.line] === 'replace'),
  );
  const duplicates = rows.filter((r) => r.kind === 'duplicate');
  const counts = new Map<string, number>();
  rows.forEach((r) => counts.set(r.exercise.topic, (counts.get(r.exercise.topic) || 0) + 1));
  function save() {
    void run(async () => {
      // Link duplicates in a mixed set without creating extra learner identities.
      const linked = duplicates.filter((r) => !r.local && r.existing?.live === r.existing?.version);
      const payload = [...accepted, ...linked].map((r: Preview) => {
        const q = r.kind === 'duplicate' && r.existing ? r.existing : r.exercise;
        const { externalId, type, options, answer, alternatives, topic, prompt, explanation } = q;
        return {
          externalId: externalId || crypto.randomUUID(),
          topic,
          prompt,
          type,
          options,
          answer,
          alternatives,
          explanation,
          base: r.existing?.live || null,
          replace: choices[r.line] === 'replace',
        };
      });
      const id = await grammar('import', { id: request, title: title.trim(), source, rows: payload });
      setSets(await grammar('editor'));
      setExpanded(id);
      setLimit(25);
      setFileIndex((i) => i + 1);
      setTable(undefined);
      setNotice(ui("Draft saved. Review the questions before publishing."));
    });
  }
  function change(s: Release, op: 'archive' | 'publish') {
    const message =
      op === 'publish'
        ? ui("Publish to all signed-in learners? Updated IDs will also change in existing sets.")
        : ui("Remove this release? Earlier published versions will become available again where applicable. Learner history stays intact.");
    if (!window.confirm(message)) return;
    void run(async () => {
      await grammar(op, { id: s.id });
      setSets(await grammar('editor'));
      reset();
      setNotice(op === 'publish' ? ui("Published to all learners.") : ui("Release removed."));
    });
  }
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        icon={FileSpreadsheet}
        title={ui("Grammar exercises")}
        description={ui("Use the Exercises sheet or a UTF-8 CSV. One row per question, up to 1,000 questions and 5 MB.")}
      >
        <a className="study-secondary" href="/Grammar-Import-v1.xlsx" download>
          <Download size={16} />
          {ui("Excel template")}
        </a>
        <button className={link} onClick={() => csv('Grammar-Import', [columns])}>
          {ui("CSV template")}
        </button>
      </PageHeader>
      <Notice message={warning || error || loadError} />
      {notice && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-900">
          {notice}
        </p>
      )}
      {loading ? (
        ui("Loading…")
      ) : !data.publisher ? (
        <section className={panel}>
          {ui("Only publishers can upload exercises.")}{' '}
          <Link className={link} href="/grammar">
            {ui("See published topics")}
          </Link>
        </section>
      ) : (
        <>
          <fieldset disabled={busy || !ready} className={panel + ' min-w-0 space-y-4 text-sm font-semibold'}>
            {!table && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-blue-50 p-4">
                <div>
                  <p>{ui("Try all four question types")}</p>
                  <p className="mt-1 font-normal text-slate-600">
                    {ui("Check sample answers here before saving a draft. Only published sets reach learners.")}
                  </p>
                </div>
                <button
                  type="button"
                  className="study-secondary"
                  onClick={() => {
                    reset();
                    setHeaders(sample[0]);
                    setSource('LinguaDesk sample.csv');
                    setTitle(ui('English grammar · Sample set'));
                    setTable({ rows: sample, formulas: new Map() });
                  }}
                >
                  {ui("Load sample set")}
                </button>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <label>
                {ui("Default topic for blank cells")}
                <select
                  className={field}
                  value={topic}
                  onChange={(e) => {
                    setTopic(e.target.value);
                    reset();
                  }}
                >
                  <option value="">{ui("Use file codes")}</option>
                  {topics.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.code} · {t.english}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {ui("Excel or CSV file")}
                <input
                  key={fileIndex}
                  type="file"
                  accept=".xlsx,.csv"
                  className={field + ' text-sm'}
                  onChange={(e) => {
                    const file = e.target.files?.[0];

                    if (!file) return;
                    setTable(undefined);
                    reset();
                    void run(async () => {
                      if (file.size > 5242880) throw Error('Choose a file up to 5 MB.');
                      const next = await parseFile(file.name, await file.arrayBuffer());
                      setHeaders(mapHeaders(next.rows[0]));
                      setTable(next);
                      setSource(file.name);
                      setTitle(file.name.replace(/\.[^.]+$/, ''));
                    });
                  }}
                />
              </label>
            </div>
            {table && (
              <p className="break-all font-normal text-slate-600">
                {ui("Previewing")} {source}
                {source.toLowerCase().endsWith('.xlsx') ? " " + ui("· Exercises") : ''}
              </p>
            )}
            <details className="font-normal">
              <summary className={link + ' cursor-pointer'}>{ui("Question formats and update rules")}</summary>
              <p>
                {ui("For mcq, fill A–B, A–C or A–D and enter one letter. For gap, use one ___ and enter only the missing words. For correct and rewrite, give the full sentence with exact case and punctuation.")}
              </p>
              <p className="mt-2">
                {ui("Separate alternatives with ||. Reuse ExerciseID when updating a prompt. Without an ID, changing a prompt may create another question. Export your set to keep assigned IDs.")}
              </p>
            </details>
            {table && (
              <>
                <label className="block">
                  {ui("Set title")}
                  <input
                    className={field}
                    value={title}
                    maxLength={150}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <details open={!!check.issue}>
                  <summary className="cursor-pointer py-2 text-blue-700">{ui("Map columns")}</summary>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {table.rows[0].map((h, i) => (
                      <label key={i} className="[overflow-wrap:anywhere]">
                        {h || ui("Column") + " " + (i + 1)}
                        <select
                          className={field}
                          value={headers[i]}
                          onChange={(e) => {
                            setHeaders(headers.map((a, j) => (j === i ? e.target.value : a)));
                            reset();
                          }}
                        >
                          <option value="">{ui("Ignore")}</option>
                          {columns.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </details>
                <Notice message={check.issue} />
                <p>
                  {accepted.filter((r) => r.kind === 'new').length} {ui("new ·")} {duplicates.length} {ui("duplicates ·")}{' '}
                  {conflicts.length} {ui("conflicts ·")} {errors.length} {ui("errors")}
                </p>
                <p className="font-normal text-slate-600 [overflow-wrap:anywhere]">
                  {Array.from(counts, ([key, n]) => (key || ui("No code")) + ' × ' + n).join(' · ')}
                </p>
                {rows.slice(page * 25, page * 25 + 25).map((r) => (
                  <details className="border-t pt-2" key={r.line} open={r.kind === 'conflict'}>
                    <summary className="cursor-pointer py-2 [overflow-wrap:anywhere]">
                      {ui("Row")} {r.line} · {ui(r.kind)} · {r.exercise.prompt.slice(0, 90)}
                    </summary>
                    <div className="grid gap-2 font-normal sm:grid-cols-2">
                      {r.existing && (
                        <div>
                          {ui("Current")}
                          <Example q={r.existing} />
                        </div>
                      )}
                      <div>
                        {ui("File")}
                        <Example key={JSON.stringify(r.exercise)} q={r.exercise} />
                      </div>
                    </div>
                    {r.kind === 'conflict' && (
                      <label>
                        {ui("Choose a version")}
                        <select
                          className={field}
                          value={choices[r.line] || ''}
                          onChange={(e) => setChoices({ ...choices, [r.line]: e.target.value })}
                        >
                          <option value="">{ui("Choose…")}</option>
                          <option value="keep">{ui("Keep existing and skip row")}</option>
                          <option value="replace">{ui("Use file in new release")}</option>
                        </select>
                      </label>
                    )}
                  </details>
                ))}
                {rows.length > 25 && (
                  <div className="flex flex-wrap items-center gap-3">
                    <button className="study-secondary" disabled={!page} onClick={() => setPage(page - 1)}>
                      {ui("Previous")}
                    </button>
                    {page + 1} / {Math.ceil(rows.length / 25)}
                    <button
                      className="study-secondary"
                      disabled={(page + 1) * 25 >= rows.length}
                      onClick={() => setPage(page + 1)}
                    >
                      {ui("Next")}
                    </button>
                  </div>
                )}
                {!!errors.length && (
                  <>
                    <div className="max-h-48 overflow-auto font-normal text-rose-800">
                      {errors.map((r) => (
                        <p key={r.line}>
                          {ui("Row")} {r.line} · {r.errors.map(error => ui(error)).join(' / ')}
                        </p>
                      ))}
                    </div>
                    <button
                      className={link}
                      onClick={() =>
                        csv('Rejected', [
                          [...table.rows[0], 'Row', 'Reason'],
                          ...errors.map((r) => [...r.values, String(r.line), r.errors.map(error => ui(error)).join(' / ')]),
                        ])
                      }
                    >
                      {ui("Download rejected rows")}
                    </button>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={partial} onChange={(e) => setPartial(e.target.checked)} />
                      {ui("Import valid rows only")}
                    </label>
                  </>
                )}
                <button
                  className="study-primary"
                  disabled={
                    !title.trim() ||
                    !accepted.length ||
                    (!!errors.length && !partial) ||
                    conflicts.some((r) => !choices[r.line])
                  }
                  onClick={save}
                >
                  {busy ? ui("Saving…") : ui("Save draft")}
                </button>
                {duplicates.length === rows.length && !!rows.length && (
                  <p>{ui("These exercises already exist. No changes to save.")}</p>
                )}
              </>
            )}
          </fieldset>
          <h2 className="text-lg font-bold">{ui("Your releases")}</h2>
          {sets.map((s) => (
            <section className={panel + ' space-y-3'} key={s.id}>
              <h3 className="font-bold [overflow-wrap:anywhere]">
                {s.title} · {ui(s.status)} · {s.rows.length}
              </h3>
              <div className="flex flex-wrap gap-3">
                <button
                  className="study-secondary"
                  onClick={() => {
                    setLimit(25);
                    setExpanded(expanded === s.id ? '' : s.id);
                  }}
                >
                  {ui("Preview")}
                </button>
                {s.status === 'draft' ? (
                  <button className="study-primary" disabled={busy} onClick={() => change(s, 'publish')}>
                    {ui("Publish")}
                  </button>
                ) : (
                  <Link className="study-primary" href={practice + '&set=' + s.id}>
                    {ui("Practise set")}
                  </Link>
                )}
                <button className={link} onClick={() => csv(s.title, [columns, ...s.rows.map(fields)])}>
                  {ui("Export with IDs")}
                </button>
                <button
                  disabled={busy}
                  className="min-h-11 text-sm font-semibold text-rose-700"
                  onClick={() => change(s, 'archive')}
                >
                  {s.status === 'draft' ? ui("Discard draft") : ui("Archive release")}
                </button>
              </div>

              {expanded === s.id &&
                s.rows.slice(0, limit).map((q) => (
                  <div key={q.version} className="space-y-2">
                    <Example q={q} />
                    {q.previous && (
                      <details>
                        <summary className={link + ' cursor-pointer'}>
                          {q.live === q.version ? ui("Previous version before this release") : ui("Earlier revision")}
                        </summary>
                        <Example q={q.previous} />
                      </details>
                    )}
                  </div>
                ))}
              {expanded === s.id && s.rows.length > limit && (
                <button className={link} onClick={() => setLimit(limit + 25)}>
                  {ui("Show more ·")} {limit}/{s.rows.length}
                </button>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
