'use client';
import { useMessage } from '@/components/Appearance';
import { useText } from '@/components/Appearance';
import Link from 'next/link';
import { useState } from 'react';
import { BookOpen, ChevronRight, Check, Search } from 'lucide-react';
import { Shell } from '@/components/layout/Shell';
import { topics, groups, fold } from '@/lib/grammar/catalog';
import { topicStats } from '@/lib/grammar/model';
import { field, link, practice, upload, useGrammar, Notice } from '@/components/grammar/shared';
import { grammarEnabled } from '@/lib/grammar/api';
export default function Grammar() {
  const ui = useMessage();
  const text = useText();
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
        <Link href="/">{ui("Back home")}</Link>
      </Shell>
    );
  return (
    <Shell>
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{text('Grammar','Ngữ pháp')}</h1>
            <p className="mt-1 text-slate-600">
              {topics.length} {text("lessons","bài học")} · {groups.length} {text("units","nhóm")}
              {!loading && !error && ' · ' + data.plan.readings.length + '/' + topics.length + text(' read',' đã đọc')}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {data.publisher && (
              <Link href={upload} className={link}>
                {ui("Manage sets")}
              </Link>
            )}
            {data.items.length > 0 && (
              <Link className="study-primary" href={practice}>
                {data.active ? text('Resume practice','Tiếp tục luyện tập') : text('Practise grammar','Luyện ngữ pháp')}
              </Link>
            )}
          </div>
        </header>
        <Notice message={error === 'Could not load grammar practice.' ? text(error, 'Không tải được bài luyện tập. Bạn vẫn có thể đọc các bài học.') : error} />
        <div className="grid gap-2 grid-cols-2 lg:grid-cols-[2fr_1.25fr_1fr]">
          <label className="relative col-span-full lg:col-span-1">
            <Search size={18} className="absolute top-[17px] pointer-events-none left-3 text-slate-500" />
            <input
              aria-label={text('Search topics','Tìm chủ đề')} type="search" id="topic-search"
              className={field + ' pl-10'}
              value={search}
              placeholder={text('Search topics or codes','Tìm chủ đề hoặc mã bài')}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select aria-label={text('Unit','Nhóm bài')} value={group} className={field} onChange={(e) => setGroup(e.target.value)}>
            <option value="">{text('All units','Mọi nhóm')}</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
          <select
            aria-label={text('Topic status','Trạng thái bài học')}
            value={status}
            className={field}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">{text('All topics','Tất cả')}</option>
            <option value="unread" disabled={loading || !!error}>{text('Unread lessons','Chưa đọc')}</option>
            <option value="has">{text('With exercises','Có bài tập')}</option>
            <option value="due">{text('Due for review','Đến hạn ôn')}</option>
            <option value="started">{text('In progress','Đang học')}</option>
          </select>
        </div>
        {(group || status || search) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span role="status">{list.length ? list.length + ' / ' + topics.length + text(' lessons',' bài học') : text('No matching topics.', 'Không tìm thấy bài phù hợp.')}</span>
            <button className={link} onClick={() => {
              setStatus('');
              setGroup('');
              setSearch('');
              document.getElementById('topic-search')?.focus();
            }}>{text('Clear filters','Xóa bộ lọc')}</button>
          </div>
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
                            <Check size={14} /> {text('Read','Đã đọc')}
                          </span>
                        ) : (
                          <strong className="text-blue-700">{text('Full lesson','Bài học đầy đủ')}</strong>
                        )}
                        {!loading && !error && (
                          <span className="ml-2 sm:ml-0 sm:block">
                            {t.total
                              ? t.done +
                                '/' +
                                t.total +
                                text(' practised',' đã luyện') +
                                (t.due ? ' · ' + t.due + text(' due',' đến hạn') : t.next ? text(' · Next ',' · Lần tới ') + t.next : '')
                              : text('No exercises yet','Chưa có bài tập')}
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
