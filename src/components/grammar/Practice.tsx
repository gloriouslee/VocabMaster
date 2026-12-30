'use client';
import { useMessage } from '@/components/Appearance';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Pause, Lightbulb, BookOpen } from 'lucide-react';
import { Shell } from '@/components/layout/Shell';
import { PageHeader } from '@/components/layout/PageHeader';
import { LearningRewards } from '@/components/common/LearningRewards';
import { STUDY_ACTIVITY_EVENT } from '@/lib/events';
import { grammar } from '@/lib/grammar/api';
import { topics, byCode } from '@/lib/grammar/catalog';
import { lessons } from '@/lib/grammar/lessons';
import {
  type Feedback,
  type Session,
  type Question,
  selectItems,
  pool,
  labels,
  answerText,
  matches,
} from '@/lib/grammar/model';
import { shuffle } from '@/lib/shuffle';
import { Tabs } from './Navigation';
import { field, panel, link, upload, Notice, useGrammar, useAction } from './shared';

function Explanation({ q }: { q: Feedback }) {
  const ui = useMessage();
  return (
    <div
      className={
        'space-y-2 rounded-xl p-4 text-sm [overflow-wrap:anywhere] ' +
        (q.excluded ? 'bg-slate-100' : q.correct ? 'bg-emerald-50 text-emerald-950' : 'bg-amber-50 text-amber-950')
      }
    >
      <strong>
        {q.excluded
          ? ui("Excluded")
          : q.correct
            ? q.hinted
              ? ui("Correct with a hint")
              : ui("Correct")
            : q.type === 'rewrite'
              ? 'Chưa khớp đáp án đã nhập'
              : ui("Review this answer")}
      </strong>
      <p>{ui("Your answer ·")} {answerText(q, q.response) || ui("No answer")}</p>
      <p>{ui("Accepted ·")} {[answerText(q, q.answer), ...q.alternatives].join(' / ')}</p>
      {q.explanation && (
        <p lang="vi" className="whitespace-pre-wrap">
          {q.explanation}
        </p>
      )}
      <Link className={link} href={'/grammar/' + q.topic} target="_blank" rel="noopener">
        {ui("Review")} {q.topic} · {byCode.get(q.topic)?.english}
      </Link>
    </div>
  );
}
function Prompt({
  q,
  busy,
  answer,
  hint,
}: {
  q: Question;
  busy: boolean;
  answer: (value: string, excluded: boolean) => void;
  hint: () => void;
}) {
  const ui = useMessage();
  const [value, setValue] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const topic = byCode.get(q.topic);
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim() && !busy) answer(value, false);
      }}
    >
      <p className="text-sm font-semibold text-blue-700">
        {q.topic} · {ui(labels[q.type])}
      </p>
      <h1 id="prompt" className="whitespace-pre-wrap text-xl font-semibold leading-relaxed sm:text-2xl">
        {q.prompt}
      </h1>
      {q.type === 'mcq' ? (
        <fieldset disabled={busy} className="min-w-0 space-y-2" aria-labelledby="prompt">
          {q.order.map((letter, i) => (
            <label
              key={letter}
              className={
                'flex cursor-pointer items-center gap-3 rounded-xl border p-3 ' +
                (value === letter ? 'border-blue-600 bg-blue-50' : 'border-slate-200 hover:bg-slate-50')
              }
            >
              <input
                type="radio"
                ref={i === 0 ? input : undefined}
                name="choice"
                checked={value === letter}
                onChange={() => setValue(letter)}
              />
              <span>{q.options['ABCD'.indexOf(letter)]}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <label className="block text-sm text-slate-600">
          {q.type === 'gap'
            ? ui("Enter only the missing words. Case is ignored.")
            : ui("Enter the full sentence. Case and punctuation matter.")}
          <input
            ref={input}
            aria-label={ui("Your answer")}
            disabled={busy}
            className={field}
            value={value}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={10000}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
      )}
      {q.hinted ? (
        <p lang="vi" className="rounded-xl bg-blue-50 p-4 text-sm">
          {lessons[q.topic]?.rule || topic?.goal}
        </p>
      ) : (
        <button type="button" disabled={busy} onClick={hint} className={link}>
          <Lightbulb size={16} />
          {ui("Show hint · no XP")}
        </button>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button className="study-primary" disabled={busy || !value.trim()}>
          {ui("Submit answer")}
        </button>
        <button type="button" className="study-secondary" disabled={busy} onClick={() => answer('', false)}>
          {ui("I don’t know")}
        </button>
        <button
          type="button"
          className="min-h-11 text-sm font-semibold text-slate-600"
          disabled={busy}
          onClick={() => answer(value, true)}
        >
          {ui("Exclude question")}
        </button>
      </div>
    </form>
  );
}
export default function Practice() {
  const ui = useMessage();
  const params = useSearchParams();
  const { data, loading, error, refresh } = useGrammar();
  const { busy, run, warning } = useAction();
  const [codes, setCodes] = useState(Array.from(new Set(params.getAll('topic').filter((c) => byCode.has(c)))));
  const [set, setSet] = useState(params.get('set') || '');
  const [source, setSource] = useState(params.get('source') || 'all');
  const [mode, setMode] = useState<Session['mode']>('scheduled');
  const initialCount = Number(params.get('count') || 5);
  const [count, setCount] = useState([0, 5, 10, 20].includes(initialCount) ? initialCount : 5);
  const [s, setSession] = useState<Session | null>(null);
  const [results, setResults] = useState<Feedback[]>([]);
  const [retry, setRetry] = useState<Feedback[]>([]);
  const [marked, setMarked] = useState<string[]>([]);
  const [attempt, setAttempt] = useState('');
  const [sessionMode, setSessionMode] = useState<Session['mode']>('scheduled');
  const [redo, setRedo] = useState<Feedback[]>([]);
  const pending = useRef('');
  const items = pool(data, codes, set, source);
  const size = Math.min(count || items.length, items.length);
  const options = data.sets.filter(
    (r) => !codes.length || data.items.some((q) => q.sets.includes(r.id) && codes.includes(q.topic)),
  );
  const due = items.filter((q) => q.due && q.due <= data.today).length;
  const scored = results.filter((r) => !r.excluded);
  const misses = scored.filter((r) => !r.correct);
  const right = scored.filter((r) => r.correct);
  const hinted = right.filter((r) => r.hinted).length;
  const focus = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    focus.current?.focus();
  }, [s?.index, s?.feedback, results]);
  function open(session: Session) {
    setSession(session);
    setSessionMode(session.mode);
    setAttempt(session.id);
    setResults([]);
    setRedo([]);
    setRetry([]);
    setMarked([]);
  }
  const autoResume = useRef(false);
  const resumeId = params.get('resume') === '1' ? data.active?.id : undefined;
  useEffect(() => {
    if (resumeId && !autoResume.current) {
      autoResume.current = true;
      void run(async () => open(await grammar('resume', { id: resumeId })));
    }
  }, [resumeId, run]);
  function start() {
    void run(async () => {
      pending.current ||= crypto.randomUUID();
      const next = await grammar('begin', {
        id: pending.current,
        mode,
        versions: selectItems(items, data.today, count).map((x) => x.version),
      });
      pending.current = '';
      open(next);
    });
  }
  function beginRetry() {
    setRetry(misses);
    setRedo([]);
    setSession({
      id: 'retry',
      mode: 'scheduled',
      index: 0,
      feedback: null,
      questions: misses.map((r) => ({
        ...r,
        order: shuffle(Array.from('ABCD'.slice(0, r.options.length))),
        hinted: false,
      })),
    });
  }
  function finish(session: Session) {
    void run(async () => {
      if (!retry.length) {
        const result = await grammar('finish', { id: session.id });
        setResults(result);
        window.dispatchEvent(new Event(STUDY_ACTIVITY_EVENT));
        void refresh();
      }
      setSession(null);
      setRetry([]);
    });
  }
  function pause() {
    setSession(null);
    setRetry([]);
    if (!retry.length) void refresh();
  }
  if (s) {
    const { id, index, questions, feedback } = s;
    const q = questions[index];
    const done = index === questions.length;
    const isRetry = !!retry.length;
    const submit = (response: string, excluded: boolean) =>
      run(async () => {
        let report: Feedback;
        if (isRetry) {
          const original = retry[index];
          report = { ...original, response, excluded, hinted: q.hinted, correct: matches(original, response) };
          setRedo([...redo, report]);
        } else report = await grammar('answer', { id, index, response, excluded });
        setSession({ ...s, index: index + 1, feedback: s.mode === 'scheduled' ? report : null });
      });
    return (
      <Shell hideMobileNav>
        <div className="mx-auto max-w-2xl space-y-4 [overflow-wrap:anywhere]">
          <header className="flex items-center justify-between gap-3 text-sm font-semibold">
            <span>
              {isRetry ? ui("Retry · no XP") : s.mode === 'quick' ? ui("Quick check") : ui("Scheduled review")} · {index}/
              {questions.length}
            </span>
            <button className="study-secondary" disabled={busy} onClick={pause}>
              <Pause size={16} />
              {isRetry ? ui("Exit") : ui("Pause")}
            </button>
          </header>
          <progress
            aria-label={ui("Answered")}
            className="block h-2 w-full accent-blue-600"
            max={questions.length}
            value={index}
          />
          <Notice message={warning} />
          <section className={panel + ' space-y-5'}>
            {feedback && (
              <>
                <h1 className="text-lg font-semibold">{feedback.prompt}</h1>
                <Explanation q={feedback} />
              </>
            )}
            {done ? (
              <button ref={focus} disabled={busy} className="study-primary" onClick={() => finish(s)}>
                {busy ? ui("Saving…") : ui("View results")}
              </button>
            ) : feedback ? (
              <button ref={focus} className="study-primary" onClick={() => setSession({ ...s, feedback: null })}>
                {ui("Next question")}
              </button>
            ) : (
              <Prompt
                key={index}
                q={q}
                busy={busy}
                answer={submit}
                hint={() =>
                  run(async () => {
                    if (!isRetry) await grammar('hint', { id, index });
                    setSession({
                      ...s,
                      questions: questions.map((v, i) => (i === index ? { ...v, hinted: true } : v)),
                    });
                  })
                }
              />
            )}
          </section>
        </div>
      </Shell>
    );
  }
  if (results.length)
    return (
      <Shell>
        <div className="mx-auto max-w-3xl space-y-4 [overflow-wrap:anywhere]">
          <section className={panel + ' space-y-3'}>
            <h1 className="text-2xl font-bold">
              {scored.length
                ? ui("Grammar results ·") + " " + right.length + '/' + scored.length
                : ui("All questions excluded")}
            </h1>
            {scored.length ? (
              <>
                <p>
                  {right.length - hinted} {ui("independent ·")} {hinted} {ui("with hints ·")} {results.length - scored.length}{' '}
                  {ui("excluded ·")} {marked.length} {ui("flagged")}
                </p>
                <p className="text-sm text-slate-600">
                  {sessionMode === 'quick'
                    ? ui("Your review dates stayed the same.")
                    : ui("Your review schedule was updated.")}{' '}
                  {ui("Earn 5 XP per independent correct answer, once per question per day.")}
                </p>
              </>
            ) : (
              <p>{ui("No score, XP or review changes saved.")}</p>
            )}
            {redo.length > 0 && (
              <p className="font-semibold text-blue-700">
                {ui("Retry ·")} {redo.filter((r) => r.correct && !r.excluded).length}/
                {redo.filter((r) => !r.excluded).length} {ui("correct · original score unchanged")}
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              {misses.length > 0 && (
                <button className="study-primary" onClick={beginRetry}>
                  {ui("Retry missed ·")} {misses.length}
                </button>
              )}
              <button
                className="study-secondary"
                onClick={() => {
                  setResults([]);
                  void refresh();
                }}
              >
                {ui("New practice")}
              </button>
            </div>
          </section>
          <Notice message={warning} />
          {scored.length > 0 && <LearningRewards />}
          {results.map((r) => (
            <section className={panel + ' space-y-2'} key={r.version}>
              <h2 className="font-semibold">{r.prompt}</h2>
              <Explanation q={r} />
              {!r.excluded && !r.correct && (
                <button
                  disabled={busy || marked.includes(r.version)}
                  className={link}
                  onClick={() =>
                    run(async () => {
                      await grammar('flag', { id: attempt, version: r.version });
                      setMarked([...marked, r.version]);
                    })
                  }
                >
                  {marked.includes(r.version) ? ui("Flagged for review") : ui("Flag for review")}
                </button>
              )}
            </section>
          ))}
        </div>
      </Shell>
    );
  return (
    <Shell>
      <div className="mx-auto max-w-3xl space-y-5">
        <Tabs area="quiz" active="grammar" />
        <PageHeader
          title={ui("Grammar practice")}
          icon={BookOpen}
          description={ui("Choose a topic or practise across published sets.")}
        />
        <Notice message={error || warning} />
        {loading ? (
          <p>{ui("Loading questions…")}</p>
        ) : (
          <>
            {data.active && (
              <div className={panel + ' flex flex-wrap items-center gap-3'}>
                <strong className="mr-auto">
                  {ui("Paused ·")} {data.active.answered}/{data.active.count} {ui("answered")}
                </strong>
                <button
                  className="study-primary"
                  disabled={busy}
                  onClick={() => run(async () => open(await grammar('resume', { id: data.active?.id })))}
                >
                  {ui("Resume")}
                </button>
                <button
                  className={link}
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(ui('Discard this unfinished session and its answers?')))
                      void run(async () => {
                        await grammar('discard', { id: data.active?.id });
                        await refresh();
                      });
                  }}
                >
                  {ui("Discard")}
                </button>
              </div>
            )}
            {!data.items.length ? (
              <div className={panel}>
                <p>
                  {data.publisher
                    ? ui("Import your first set, then publish it to start.")
                    : ui("No exercises available yet. You can read the lessons or switch to vocabulary.")}
                </p>
                <Link className={link} href={data.publisher ? upload : '/grammar'}>
                  {data.publisher ? ui("Import exercises") : ui("Browse lessons")}
                </Link>
              </div>
            ) : (
              <fieldset className={panel + ' min-w-0 space-y-5 text-sm font-semibold'} disabled={busy}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    {ui("Topics")}
                    <select
                      className={field}
                      value=""
                      onChange={(e) => {
                        setCodes(e.target.value ? [...codes, e.target.value] : []);
                        setSet('');
                      }}
                    >
                      <option value="">{codes.length ? ui("Add another topic") : ui("All topics")}</option>
                      {topics
                        .filter((t) => !codes.includes(t.code) && data.items.some((q) => q.topic === t.code))
                        .map((t) => (
                          <option key={t.code} value={t.code}>
                            {t.code} · {t.english}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    {ui("Exercise set")}
                    <select className={field} value={set} onChange={(e) => setSet(e.target.value)}>
                      <option value="">{ui("All sets")}</option>
                      {options.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {codes.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {codes.map((c) => (
                      <button
                        key={c}
                        className="study-secondary"
                        onClick={() => setCodes(codes.filter((code) => code !== c))}
                      >
                        {c} · {byCode.get(c)?.english} ×
                      </button>
                    ))}
                  </div>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    {ui("Questions")}
                    <select className={field} value={source} onChange={(e) => setSource(e.target.value)}>
                      <option value="all">{ui("All · due first")}</option>
                      <option value="due">{ui("Due today or earlier")}</option>
                      <option value="errors">{ui("Open mistakes")}</option>
                      <option value="weak">{ui("Weak topics · new contexts")}</option>
                    </select>
                  </label>
                  <label>
                    {ui("Session length")}
                    <select className={field} value={count} onChange={(e) => setCount(Number(e.target.value))}>
                      {[5, 10, 20, 0].map((n) => (
                        <option value={n} key={n}>
                          {n || ui("All")}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {(['scheduled', 'quick'] as const).map((m) => (
                  <label
                    key={m}
                    className={
                      'flex cursor-pointer items-start gap-3 rounded-xl border p-4 ' +
                      (mode === m ? 'border-blue-600 bg-blue-50' : 'border-slate-200')
                    }
                  >
                    <input
                      type="radio"
                      name="mode"
                      className="mt-1"
                      checked={mode === m}
                      onChange={() => setMode(m)}
                    />
                    <span>
                      {m === 'quick' ? ui("Quick check") : ui("Scheduled review")}
                      <span className="mt-1 block font-normal text-slate-600">
                        {m === 'quick'
                          ? ui("See answers at the end. Keep review dates unchanged.")
                          : ui("Get feedback after each answer. Update review dates on completion.")}
                      </span>
                    </span>
                  </label>
                ))}
                {size ? (
                  <>
                    <p>
                      {items.length} {ui("available ·")} {due} {ui("due")}
                      {items.every((i) => i.last) ? " " + ui("· Revisiting previous questions") : ''}
                    </p>
                    {!data.active && (
                      <button className="study-primary w-full" onClick={start}>
                        {ui("Start ·")} {size} {size === 1 ? ui("question") : ui("questions")}
                      </button>
                    )}
                  </>
                ) : (
                  <p>
                    {ui("No questions match.")}{' '}
                    <button
                      className={link}
                      onClick={() => {
                        setCodes([]);
                        setSet('');
                        setSource('all');
                      }}
                    >
                      {ui("Show all questions")}
                    </button>
                  </p>
                )}
              </fieldset>
            )}
          </>
        )}
      </div>
    </Shell>
  );
}
