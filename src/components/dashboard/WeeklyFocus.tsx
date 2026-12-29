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
  useEffect(() => {
    let active = true;
    const start = new Date();
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    StorageService.getQuizResults(HISTORY_LIMIT).then(rows => {
      if (active) setResults(rows.filter(row => Date.parse(row.createdAt) >= start.getTime()));
    }).catch(() => { /* Optional report. The plan remains usable without history. */ });
    return () => { active = false; };
  }, []);
  if (!results?.length) return null;
  const profiles = profilesFor(results);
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
        <p className="text-sm text-slate-600">{profiles.size} {t('words checked across','từ được kiểm tra trong')} {results.length} {t('recent sessions and quizzes','phiên học và bài kiểm tra gần nhất')}</p>
      </div>
      {!!practice.length && <Link className="study-secondary" href={'/study?start=1&practice=1&ids=' + practice.join(',')}>
        {t('Practice weak words','Luyện từ còn yếu')} · {practice.length}
      </Link>}
    </div>
    {!!groups.size && <ul className="mt-3 flex flex-wrap gap-2">{Array.from(groups, ([skill, ids]) =>
      <li key={skill} className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800">
        {translate(skills[skill])} · <strong>{ids.length}</strong>
      </li>)}</ul>}
  </section>;
}
