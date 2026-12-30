'use client';
import { useMessage } from '@/components/Appearance';
import Link from 'next/link';
import { useState } from 'react';
import { topics } from '@/lib/grammar/catalog';
import { field, link, panel, practice, Notice, useGrammar } from './shared';
export default function Errors() {
  const ui = useMessage();
  const { data, error, loading } = useGrammar();
  const [set, setSet] = useState('');
  const scope = data.items.filter((q) => !set || q.sets.includes(set));
  const issues = scope.filter((q) => q.mistake || q.flagged);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold">{ui("Grammar errors")}</h1>
      <p className="text-slate-600">
        {ui("Answer independently on a later day to clear a mistake. Flagged questions stay marked for review.")}
      </p>
      <select aria-label={ui("Exercise set")} className={field} value={set} onChange={(e) => setSet(e.target.value)}>
        <option value="">{ui("All sets")}</option>
        {data.sets.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title}
          </option>
        ))}
      </select>
      <Notice message={error} />
      {loading
        ? ui("Loading…")
        : !error &&
          !issues.length && (
            <p className={panel}>
              {scope.some((q) => q.last)
                ? ui("No open mistakes in this selection.")
                : ui("No practice yet in this selection.")}{' '}
              <Link className={link} href={practice}>
                {ui("Practise grammar")}
              </Link>
            </p>
          )}
      {topics.map((t) => {
        const items = issues.filter((q) => q.topic === t.code);
        return items.length ? (
          <section className={panel} key={t.code}>
            <Link href={'/grammar/' + t.code} className={link}>
              {t.code} · {t.english}
            </Link>
            {items.map((q) => (
              <p key={q.id} className="whitespace-pre-wrap border-t py-3 [overflow-wrap:anywhere]">
                {q.prompt}
                {q.flagged && <strong className="ml-2 text-sm text-amber-800">{ui("Flagged")}</strong>}
              </p>
            ))}
            <Link
              className="study-primary"
              href={
                practice +
                '&topic=' +
                t.code +
                '&set=' +
                set +
                (items.some((q) => q.mistake) ? '&source=errors' : '')
              }
            >
              {ui("Practise topic")}
            </Link>
          </section>
        ) : null;
      })}
    </div>
  );
}
