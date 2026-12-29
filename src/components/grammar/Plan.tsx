'use client';
import { useEffect, useState } from 'react';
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
  if (!grammarEnabled) return null;
  if (!home || (!home.hasSession && !home.count))
    return (
      <section className={panel + ' flex flex-col justify-center gap-3'}>
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <BookOpen size={21} className="text-blue-700" />
          Grammar
        </h2>
        <p className="text-sm leading-relaxed text-slate-600">
          Explore 48 topics and six lessons in Vietnamese with English examples.
        </p>
        <div className="flex flex-wrap gap-x-4">
          <Link className="study-secondary" href="/grammar">
            Explore grammar
          </Link>
          <Link className={link} href="/grammar/T03">
            Try a lesson
          </Link>
        </div>
      </section>
    );
  const goal = home.plan.subject === 'vocabulary' ? 0 : home.plan.goal;
  const count = Math.min(5, home.count);
  return (
    <section className={panel + ' flex flex-wrap items-center justify-between gap-4'}>
      <div>
        <h2 className="text-lg font-bold">Grammar · {home.due} due</h2>
        <p className="text-sm text-slate-600">
          {home.completed}
          {goal ? ' / ' + goal : ''} questions today · {home.credits * 5} XP
        </p>
        {!!goal && (
          <p className="mt-1 text-sm">
            Daily challenge · {Math.min(home.credits, count)}/{count} correct without hints
          </p>
        )}
      </div>
      <Link
        className="study-primary"
        href={practice + (home.hasSession ? '&resume=1' : home.due ? '&source=due' : '')}
      >
        {home.hasSession ? 'Resume grammar' : home.due ? 'Review grammar' : 'Practise grammar'}
      </Link>
      <Link className={link} href="/grammar">
        Browse lessons
      </Link>
    </section>
  );
}
export function GrammarPlan() {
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
          Daily subjects
          <select
            className={field}
            value={plan.subject}
            onChange={(e) => {
              setDraft({ ...plan, subject: e.target.value as Plan['subject'] });
              setSaved(false);
            }}
          >
            <option value="vocabulary">Vocabulary</option>
            <option value="grammar">Grammar</option>
            <option value="both">Both</option>
          </select>
        </label>
        {plan.subject !== 'vocabulary' && (
          <label className="text-sm font-semibold">
            Grammar questions per day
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
                  {n || 'Off'}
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
        {saved ? 'Plan saved' : 'Save subjects'}
      </button>
      <Notice message={warning} />
      {plan.subject !== 'vocabulary' && (
        <p className="text-sm text-slate-600">
          Grammar milestones · {Math.min(3, home.resolved)}/3 mistakes corrected on another day ·{' '}
          {Math.min(5, home.transfer)}/5 topics with a new question answered correctly on a later day.
        </p>
      )}
    </div>
  );
}
