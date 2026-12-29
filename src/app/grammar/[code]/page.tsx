'use client';
import Link from 'next/link';
import { ArrowLeft, Check, BookOpen } from 'lucide-react';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/layout/Shell';
import { byCode, lessons } from '@/lib/grammar/catalog';
import { topicStats } from '@/lib/grammar/model';
import { grammar, grammarEnabled } from '@/lib/grammar/api';
import { link, panel, practice, upload, useAction, useGrammar, Notice } from '@/components/grammar/shared';
export default function Lesson({ params }: { params: { code: string } }) {
  const { data, error, refresh, loading } = useGrammar();
  const { busy, warning, run } = useAction();
  const code = params.code.toUpperCase(),
    t = byCode.get(code),
    lesson = lessons[code];
  if (!t || !grammarEnabled) notFound();
  const stats = topicStats(data, code);
  const sets = data.sets.filter((s) => data.items.some((q) => q.topic === code && q.sets.includes(s.id)));
  const href = practice + '&topic=' + code;
  const read = data.plan.readings.includes(code);
  return (
    <Shell>
      <div className="mx-auto max-w-5xl space-y-5">
        <Link href="/grammar" className={link}>
          <ArrowLeft size={17} />
          Grammar
        </Link>
        <header>
          <p className="font-semibold text-blue-700">
            {code} · {t.english}
          </p>
          <h1 lang="vi" className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            {t.title}
          </h1>
          <p lang="vi" className="mt-2 text-slate-600">
            {t.goal}
          </p>
        </header>
        <Notice message={error || warning} />
        <div className="grid items-start gap-5 xl:grid-cols-[1fr_18rem]">
          <article lang="vi" className={panel + ' space-y-5 leading-7'}>
            {lesson ? (
              <>
                <h2 className="flex items-center gap-2 text-lg font-bold">
                  <BookOpen size={20} className="text-blue-700" />
                  Cách dùng
                </h2>
                <p>{lesson.rule}</p>
                <div className="divide-y divide-blue-100 rounded-xl bg-blue-50 px-4">
                  {lesson.pair.map(([example, note]) => (
                    <div className="py-4" key={example}>
                      <p lang="en" className="font-semibold text-blue-950">
                        {example}
                      </p>
                      <p className="mt-1 text-sm leading-6 text-slate-700">{note}</p>
                    </div>
                  ))}
                </div>
                <h2 className="text-lg font-bold">Lỗi thường gặp</h2>
                <div lang="en">
                  <p className="text-rose-800">
                    <del>{lesson.mistake}</del>
                  </p>
                  <p className="mt-2 font-semibold text-emerald-800">{lesson.fix}</p>
                </div>
                <p>{lesson.note}</p>
                <Link className={link} href={'/grammar/' + lesson.next}>
                  Xem tiếp · {byCode.get(lesson.next)?.title}
                </Link>
              </>
            ) : (
              <>
                <h2 className="font-bold">Ví dụ</h2>
                <p lang="en" className="rounded-xl bg-blue-50 p-4 font-medium">
                  {t.example}
                </p>
                <p>Bài giảng chi tiết đang được biên soạn. Bạn vẫn có thể làm các bài tập đã xuất bản.</p>
              </>
            )}
            {t.prior.length > 0 && (
              <div>
                Gợi ý học trước
                {t.prior.map((p) => (
                  <Link key={p} href={'/grammar/' + p} className={link + ' ml-2'}>
                    {p} · {byCode.get(p)?.title}
                  </Link>
                ))}
              </div>
            )}
            {lesson && !error && (
              <button
                lang="en"
                disabled={busy || read || loading}
                className="study-secondary"
                onClick={() =>
                  run(async () => {
                    await grammar('read', { topic: code });
                    await refresh();
                  })
                }
              >
                <Check size={16} />
                {read ? 'Lesson read' : 'Mark as read'}
              </button>
            )}
          </article>
          <aside className={panel + ' space-y-3'}>
            <h2 className="text-lg font-bold">Practice</h2>
            {loading ? (
              'Loading…'
            ) : stats.total ? (
              <>
                <p className="text-sm">
                  {stats.status} · {stats.done}/{stats.total} tried
                </p>
                {stats.count > 0 && (
                  <p className="text-sm text-slate-600">
                    {stats.correct}/{stats.count} correct without hints on daily first attempts in 30 days.
                  </p>
                )}
                {stats.done > 0 && (
                  <p className="text-sm text-slate-600">
                    New questions after 7+ days ·{' '}
                    {stats.weekTotal
                      ? stats.weekCorrect + '/' + stats.weekTotal + ' correct independently'
                      : 'No qualifying attempts yet'}
                  </p>
                )}
                <Link href={href} className="study-primary w-full">
                  Practise {Math.min(5, stats.total)} {stats.total === 1 ? 'question' : 'questions'}
                </Link>
                {stats.total > 5 && (
                  <Link href={href + '&count=0'} className="study-secondary w-full">
                    All {stats.total} questions
                  </Link>
                )}
                {stats.errors > 0 && (
                  <Link href={href + '&source=weak'} className={link}>
                    Review weak points · {stats.errors} open
                  </Link>
                )}
                {sets.map((s) => (
                  <div key={s.id}>
                    <Link className={link + ' [overflow-wrap:anywhere]'} href={href + '&set=' + s.id}>
                      {s.title}
                    </Link>
                  </div>
                ))}
              </>
            ) : (
              <p className="text-sm text-slate-600">
                {error ? 'Practice unavailable.' : 'No exercises published yet.'}
              </p>
            )}
            {data.publisher && (
              <Link className={link} href={upload + '&topic=' + code}>
                Import for {code}
              </Link>
            )}
          </aside>
        </div>
      </div>
    </Shell>
  );
}
