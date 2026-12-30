'use client';

import { useMessage } from '@/components/Appearance';
import { useLabel, useText } from '@/components/Appearance';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, Check, LockKeyhole, Trophy } from 'lucide-react';
import { Credits, XP_PER_LEVEL, XP_PER_WORD, learningProgress } from '@/lib/rewards';
import { StorageService } from '@/lib/storage';

/** Mount on the dashboard or after a confirmed save, never during a pending write. */
export function LearningRewards({ expanded = false }: { expanded?: boolean }) {
  const ui = useMessage();
  const t = useText();
  const translate = useLabel();
  const [credits, setCredits] = useState<Credits | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void StorageService.getLearningRewards().then(data => {
      if (active) setCredits(data);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [retry]);

  if (failed) return (
    <p className="text-sm text-slate-600">
      {ui("XP unavailable.")} <button type="button" className="min-h-11 font-semibold text-blue-700 underline"
        onClick={() => { setFailed(false); setRetry(value => value + 1); }}>{ui("Refresh XP")}</button>
    </p>
  );
  if (!credits) return <div aria-busy="true" aria-label={ui("Loading XP")} className="h-20 animate-pulse rounded-2xl bg-slate-100" />;

  const { level, xp, today, remaining, challenge, target, achievements } = learningProgress(credits);
  const complete = challenge === target;
  const unlocked = achievements.filter(item => item.unlocked).length;
  return (
    <section aria-label={translate("Learning rewards")} className={expanded
      ? 'rounded-2xl border border-slate-200 bg-white px-5 pt-5 text-left shadow-sm sm:px-6'
      : 'rounded-xl bg-blue-50 p-4 text-left'}>
      <div className={expanded && target ? 'grid items-center gap-5 lg:grid-cols-2 lg:gap-12' : 'space-y-3'}>
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-blue-700 text-white">
            <Trophy aria-hidden="true" className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 font-bold tabular-nums text-slate-900">
              <h3>{t('Level','Cấp')} {level}</h3>
              <span className="text-sm text-blue-800">{today} XP {t('today','hôm nay')}</span>
            </div>
            <div role="progressbar" aria-label={t('Level progress','Tiến độ lên cấp')} aria-valuemin={0} aria-valuemax={XP_PER_LEVEL}
              aria-valuenow={XP_PER_LEVEL - remaining} className="my-1.5 h-2 overflow-hidden rounded-full bg-blue-100">
              <div className="h-full rounded-full bg-blue-600" style={{ width: (100 - 100 * remaining / XP_PER_LEVEL) + '%' }} />
            </div>
            <p className="text-xs text-slate-600">{t(`${xp} XP total · ${remaining} XP to level ${level + 1}`, `Tổng ${xp} XP · Còn ${remaining} XP để lên cấp ${level + 1}`)}</p>
          </div>
        </div>
        {target > 0 && <div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm font-semibold text-slate-800">
            <span>{complete ? t('Daily challenge complete','Đã hoàn thành thử thách') : translate("Daily challenge")}</span>
            <span className="inline-flex items-center gap-1 text-emerald-800">
              {complete && <Check aria-hidden="true" size={16} />}{challenge}/{target} {t(target === 1 ? 'word' : 'words','từ')}
            </span>
          </div>
          <div className="my-1.5 flex gap-1.5" aria-hidden="true">
            {Array.from({ length: target }, (_, i) => (
              <span key={i} className={'h-2 flex-1 rounded-full ' + (i < challenge ? 'bg-emerald-600' : 'bg-slate-200')} />
            ))}
          </div>
          <p className="text-xs leading-5 text-slate-600">{t(`Earn ${XP_PER_WORD} XP per word once a day across flashcards and quizzes.`, `Mỗi từ được tính ${XP_PER_WORD} XP một lần mỗi ngày khi ôn thẻ hoặc làm bài kiểm tra.`)}</p>
        </div>}
      </div>
      {expanded && (
        <div className="mt-4 flex flex-col items-start justify-between gap-x-5 border-t border-slate-100 text-sm sm:flex-row">
          <details className="min-w-0 sm:flex-1">
            <summary className="cursor-pointer py-3 font-semibold text-blue-800">{t("Achievements","Thành tích")} · {unlocked}/{achievements.length} {t("unlocked","đã mở khóa")}</summary>
            <ul className="space-y-3 pb-4">
              {achievements.map(item => {
                const Icon = item.unlocked ? Award : LockKeyhole;
                return <li key={item.name} className="flex items-start gap-2 text-slate-600">
                  <Icon size={18} aria-hidden="true" className={item.unlocked ? 'shrink-0 text-amber-600' : 'shrink-0 text-slate-500'} />
                  <span><strong className="text-slate-800">{ui(item.name)}</strong> · {ui(item.goal)}
                    <span className="sr-only">{item.unlocked ? " " + ui("(unlocked)") : " " + ui("(locked)")}</span>
                  </span>
                </li>;
              })}
            </ul>
            <p className="pb-5 leading-6 text-slate-600">{ui("Rate a scheduled flashcard or answer a quiz question correctly without a hint. Extra practice, retry rounds and excluded questions earn no XP.")}</p>
          </details>
          {!complete && <Link className="inline-flex min-h-11 items-center font-semibold text-blue-700 underline underline-offset-4"
            href={'/quiz?format=typing&ids=' + credits.challenge_ids.join(',')}>
            {t('Quick check','Kiểm tra nhanh')} · {target - challenge} {t(target - challenge === 1 ? 'word' : 'words','từ')}
          </Link>}
        </div>
      )}
    </section>
  );
}
