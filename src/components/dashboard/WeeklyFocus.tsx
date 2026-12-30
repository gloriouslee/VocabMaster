import { ContextPractice } from '@/components/study/ContextPractice';
import { weeklySkills } from '@/lib/content';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useLabel, useText } from '@/components/Appearance';
import { HISTORY_LIMIT, profilesFor, focusFor, skills, type Skill } from '@/lib/adaptive';
import { StorageService } from '@/lib/storage';
import type { DashboardWord, QuizResult } from '@/types';

export function WeeklyFocus({ words }: { words: DashboardWord[] }) {
  const t = useText();
  const translate = useLabel();
  const [results, setResults] = useState<QuizResult[]>();
  const [delayed, setDelayed] = useState<Awaited<ReturnType<typeof StorageService.getDelayedReviews>>>();
  useEffect(() => {
    let active = true;
    const start = new Date();
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    StorageService.getDelayedReviews(start).then(rows => {
      if (active) setDelayed(rows);
    }).catch(() => { /* Historical data is optional. */ });
    StorageService.getQuizResults(HISTORY_LIMIT).then(rows => {
      if (active) setResults(rows.filter(row => Date.parse(row.createdAt) >= start.getTime()));
    }).catch(() => { /* Optional report. The plan remains usable without history. */ });
    return () => { active = false; };
  }, []);
  if (!results?.length && !delayed?.length) return null;
  const profiles = profilesFor(results ?? []);
  const summary = weeklySkills(results ?? [],words);
  const reviewed = new Set(delayed?.map(row => row.vocabulary_id));
  const active = words.filter(w => !w.suspendedAt && (profiles.has(w.id) || reviewed.has(w.id)));
  const remembered = delayed?.filter(row => row.rating !== 'forgot').length;
  const priorities = summary.find(([,numbers]) => numbers.misses.size);
  const focus = priorities && active.filter(w => priorities[1].misses.has(w.id)).slice(0,5);
  const groups = new Map<Skill, string[]>();
  const available = Object.keys(skills) as Skill[];
  for (const word of words) {
    if (word.suspendedAt) continue;
    const profile = profiles.get(word.id);
    const skill = profile && focusFor(profile, available);
    if (!skill) continue;
    const ids = groups.get(skill) ?? [];
    ids.push(word.id);
    groups.set(skill, ids);
  }
  const practice = Array.from(groups.values()).flat().slice(0, 40);
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-lg font-bold">{t('Last 7 days','7 ngày qua')}</h2>
        {!!results?.length && <p className="text-sm text-slate-600">{profiles.size} {t('words checked across','từ được kiểm tra trong')} {results.length} {t('recent sessions and quizzes','phiên học và bài kiểm tra gần nhất')}</p>}
      </div>
      {!!practice.length && <Link className="study-secondary" href={'/study?start=1&practice=1&ids=' + practice.join(',')}>
        {t('Practice weak words','Luyện từ còn yếu')} · {practice.length}
      </Link>}
    </div>
    {!!groups.size && <ul className="mt-3 flex flex-wrap gap-2">{Array.from(groups, ([skill, ids]) =>
      <li key={skill} className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800">
        {translate(skills[skill])} · <strong>{ids.length}</strong>
      </li>)}</ul>}
    {!!delayed?.length && <p className="mt-4 rounded-xl bg-blue-50 p-3 text-sm">
      {t('After a gap of at least 7 days, you remembered','Sau ít nhất 7 ngày, bạn nhớ được')}{' '}
      <strong>{remembered}/{delayed.length}</strong> {t('reviews','lượt ôn')} · {reviewed.size} {t('distinct words','từ khác nhau')}
    </p>}
    {!!summary.length && <details className="mt-3 border-t border-slate-200">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold text-blue-800">
        {t('Your skill report','Báo cáo kỹ năng của bạn')}
      </summary>
      <p className="mb-3 text-sm text-slate-600">{t('Correct without help / recorded attempts for active words, up to 100 recent sessions. Flagged answers are excluded.',
        'Số lần đúng không gợi ý / lượt thử đã ghi cho từ đang học trong tối đa 100 phiên gần nhất. Bỏ qua câu đã đánh dấu.')}</p>
      <div className="grid gap-3 sm:grid-cols-2">{summary.map(([skill,n]) => <div key={skill}>
        <p className="flex justify-between gap-3 text-sm font-semibold"><span>{translate(skills[skill])}</span>
          <span>{n.correct}/{n.total} · {Math.round(100*n.correct/n.total)}%</span></p>
        <progress aria-label={translate(skills[skill])} className="h-2 w-full accent-blue-700" value={n.correct} max={n.total} />
      </div>)}</div>
      {priorities && !!focus?.length && <div className="mt-4 rounded-xl bg-slate-50 p-4 [overflow-wrap:anywhere]">
        <p className="font-semibold">{t('Try next','Gợi ý luyện tiếp')} · {translate(skills[priorities[0]])}</p>
        <p className="my-2 text-sm">{focus.map(w => w.word).join(' · ')}</p>
        <Link className="study-secondary" href={'/study?start=1&practice=1&ids=' + focus.map(w => w.id).join(',')}>
          {t('Practise these words','Luyện những từ này')}
        </Link>
      </div>}
    </details>}
    {!!active.length && <div className="mt-4"><ContextPractice words={active} /></div>}
  </section>;
}
