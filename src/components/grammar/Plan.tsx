'use client';
import { useMessage } from '@/components/Appearance';
import { useEffect, useState } from 'react';
import { useText } from '@/components/Appearance';
import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import { grammar, grammarEnabled, errorText } from '@/lib/grammar/api';
import type { Home, Plan } from '@/lib/grammar/model';
import { link, panel, practice, field, Notice, useAction } from './shared';

export function useHome() {
  const [home, setHome] = useState<Home>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (grammarEnabled)
      void grammar('home')
        .then(setHome)
        .catch((e) => setError(errorText(e)));
  }, []);
  return { home, error };
}
export function GrammarToday({ home, noWords = false }: { home?: Home; noWords?: boolean }) {
  const t = useText();
  if (!grammarEnabled) return null;
  if (!home || (!home.hasSession && !home.count))
    return (
      <section className={panel + ' flex flex-col justify-center gap-3'}>
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <BookOpen size={21} className="text-blue-700" />
          {t('Grammar','Ngữ pháp')}
        </h2>
        <p className="text-sm leading-relaxed text-slate-600">
          {t('Explore 48 grammar lessons in Vietnamese with English examples.', 'Khám phá 48 bài ngữ pháp bằng tiếng Việt kèm ví dụ tiếng Anh.')}
        </p>
        <div className="flex flex-wrap gap-x-4">
          <Link className="study-secondary" href="/grammar">
            {t('Explore grammar','Khám phá ngữ pháp')}
          </Link>
          <Link className={link} href="/grammar/T03">
            {t('Try a lesson','Học thử')}
          </Link>
        </div>
      </section>
    );
  const goal = home.plan.subject === 'vocabulary' ? 0 : home.plan.goal;
  const count = Math.min(5, home.count);
  return (
    <section className={panel + ' flex flex-wrap items-center justify-between gap-4'}>
      <div>
        <h2 className="text-lg font-bold">{t('Grammar','Ngữ pháp')} · {home.due} {t('due','đến hạn')}</h2>
        <p className="text-sm text-slate-600">
          {home.completed}
          {goal ? ' / ' + goal : ''} {t('questions today','câu hôm nay')} · {home.credits * 5} XP
        </p>
        {!!goal && (
          <p className="mt-1 text-sm">
            {t('Daily challenge','Thử thách ngày')} · {Math.min(home.credits, count)}/{count} {t('correct without hints','câu tự trả lời đúng')}
          </p>
        )}
      </div>
      <Link
        className="study-primary"
        href={practice + (home.hasSession ? '&resume=1' : home.due ? '&source=due' : '')}
      >
        {home.hasSession ? t('Resume grammar','Tiếp tục ngữ pháp') : home.due ? t('Review grammar','Ôn ngữ pháp') : t('Practise grammar','Luyện ngữ pháp')}
      </Link>
      <Link className={link} href="/grammar">
        {t('Browse lessons','Xem bài học')}
      </Link>
    </section>
  );
}
export function GrammarPlan() {
  const ui = useMessage();
  const { home, error } = useHome();
  const { run, busy, warning } = useAction();
  const [draft, setDraft] = useState<Plan>();
  const [saved, setSaved] = useState(false);
  const plan = draft || home?.plan;
  if (!plan || !home) return <Notice message={error} />;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold">
          {ui("Daily subjects")}
          <select
            className={field}
            value={plan.subject}
            onChange={(e) => {
              setDraft({ ...plan, subject: e.target.value as Plan['subject'] });
              setSaved(false);
            }}
          >
            <option value="vocabulary">{ui("Vocabulary")}</option>
            <option value="grammar">{ui("Grammar")}</option>
            <option value="both">{ui("Both")}</option>
          </select>
        </label>
        {plan.subject !== 'vocabulary' && (
          <label className="text-sm font-semibold">
            {ui("Grammar questions per day")}
            <select
              className={field}
              value={plan.goal}
              onChange={(e) => {
                setDraft({ ...plan, goal: Number(e.target.value) });
                setSaved(false);
              }}
            >
              {[0, 5, 10, 20].map((n) => (
                <option value={n} key={n}>
                  {n || ui("Off")}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <button
        className="study-secondary"
        disabled={busy || !draft || saved}
        onClick={() =>
          run(async () => {
            await grammar('plan', plan);
            setSaved(true);
          })
        }
      >
        {saved ? ui("Plan saved") : ui("Save subjects")}
      </button>
      <Notice message={warning} />
      {plan.subject !== 'vocabulary' && (
        <p className="text-sm text-slate-600">
          {ui("Grammar milestones ·")} {Math.min(3, home.resolved)}{ui("/3 mistakes corrected on another day ·")}{' '}
          {Math.min(5, home.transfer)}{ui("/5 topics with a new question answered correctly on a later day.")}
        </p>
      )}
    </div>
  );
}
