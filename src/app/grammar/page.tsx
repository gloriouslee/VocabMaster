'use client';
import Link from 'next/link';
import { useState } from 'react';
import { BookOpen, ChevronRight, Check, Search } from 'lucide-react';
import { Shell } from '@/components/layout/Shell';
import { topics, groups, fold } from '@/lib/grammar/catalog';
import { topicStats } from '@/lib/grammar/model';
import { field, link, practice, upload, useGrammar, Notice } from '@/components/grammar/shared';
import { grammarEnabled } from '@/lib/grammar/api';
export default function Grammar() {
  const { data, error, loading } = useGrammar();
  const [search, setSearch] = useState(''),
    [group, setGroup] = useState(''),
    [status, setStatus] = useState('');
  const list = topics
    .filter(
      (t) =>
        (!group || t.group === group) &&
        fold([t.title, t.code, t.english].join(' ')).includes(fold(search.trim())),
    )
    .map((t) => ({ ...t, ...topicStats(data, t.code) }))
    .filter(
      (t) =>
        !status ||
        (status === 'unread'
          ? !data.plan.readings.includes(t.code)
          : status === 'due'
            ? t.due
            : status === 'started'
              ? t.done
              : t.total),
    );
  if (!grammarEnabled)
    return (
      <Shell>
        <Link href="/">Back home</Link>
      </Shell>
    );
  return (
    <Shell>
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Grammar</h1>
            <p className="mt-1 text-slate-600">
              {topics.length} lessons · {groups.length} units
              {!loading && !error && ' · ' + data.plan.readings.length + '/' + topics.length + ' read'}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {data.publisher && (
              <Link href={upload} className={link}>
                Manage sets
              </Link>
            )}
            {data.items.length > 0 && (
              <Link className="study-primary" href={practice}>
                {data.active ? 'Resume practice' : 'Practise grammar'}
              </Link>
            )}
          </div>
        </header>
        <Notice message={error} />
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[2fr_1.25fr_1fr]">
          <label className="relative col-span-full lg:col-span-1">
            <Search size={18} className="absolute top-[17px] left-3 text-slate-500" />
            <input
              aria-label="Search topics"
              className={field + ' pl-10'}
              value={search}
              placeholder="Search topics or codes"
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select aria-label="Unit" value={group} className={field} onChange={(e) => setGroup(e.target.value)}>
            <option value="">All units</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <select
            aria-label="Topic status"
            value={status}
            className={field}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All topics</option>
            <option value="unread" disabled={loading || !!error}>Unread lessons</option>
            <option value="has">With exercises</option>
            <option value="due">Due for review</option>
            <option value="started">In progress</option>
          </select>
        </div>
        {!list.length && (
          <p>
            No matching topics.{' '}
            <button
              className={link}
              onClick={() => {
                setStatus('');
                setGroup('');
                setSearch('');
              }}
            >
              Clear filters
            </button>
          </p>
        )}
        {groups.map((g) => {
          const unit = list.filter((t) => t.group === g);
          return unit.length ? (
            <section key={g} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <h2 className="flex items-center gap-3 bg-slate-100 px-4 py-3 font-bold text-slate-800 sm:px-6">
                <BookOpen size={18} className="shrink-0 text-blue-700" />
                {g}
              </h2>
              <ul className="divide-y divide-slate-100">
                {unit.map((t) => (
                  <li key={t.code}>
                    <Link
                      className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 p-4 hover:bg-blue-50 focus-visible:outline-offset-[-3px] sm:grid-cols-[auto_1fr_auto_auto] sm:px-6"
                      href={'/grammar/' + t.code}
                    >
                      <span className="self-start pt-0.5 text-sm font-bold text-blue-700">{t.code}</span>
                      <div>
                        <h3 lang="vi" className="font-semibold">
                          {t.title}
                        </h3>
                        <p className="mt-0.5 text-sm text-slate-600">{t.english}</p>
                      </div>
                      <div className="col-start-2 text-xs leading-5 text-slate-600 sm:col-start-auto sm:text-right">
                        {data.plan.readings.includes(t.code) ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <Check size={14} /> Read
                          </span>
                        ) : (
                          <strong className="text-blue-700">Full lesson</strong>
                        )}
                        {!loading && !error && (
                          <span className="ml-2 sm:ml-0 sm:block">
                            {t.total
                              ? t.done +
                                '/' +
                                t.total +
                                ' practised' +
                                (t.due ? ' · ' + t.due + ' due' : t.next ? ' · Next ' + t.next : '')
                              : 'No exercises yet'}
                          </span>
                        )}
                      </div>
                      <ChevronRight
                        size={17}
                        className="col-start-3 row-start-1 text-slate-400 sm:col-start-auto sm:row-start-auto"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null;
        })}
      </div>
    </Shell>
  );
}
