'use client';
import { useMessage, useLabel, useText } from '@/components/Appearance';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { grammarEnabled } from '@/lib/grammar/api';
import { Shell } from '@/components/layout/Shell';
const Practice = dynamic(() => import('./Practice'));
const Import = dynamic(() => import('./Import'));
const Repairs = dynamic(() => import('../weak/Repairs'));
const Errors = dynamic(() => import('./Errors'));
const paths = { quiz: '/quiz', import: '/import', 'weak-words': '/weak-words' };
type Area = keyof typeof paths;
export function Tabs({ area, active }: { area: Area; active: 'all' | 'vocabulary' | 'grammar' }) {
  const ui = useMessage();
  const translate = useLabel();
  const path = paths[area];
  const t = useText();
  const tabs = [
    ...(area === 'weak-words' ? [['all', t('All','Tất cả'), path]] : []),
    ['vocabulary', 'Vocabulary', area === 'quiz' ? '/study' : area === 'weak-words' ? path + '?subject=vocabulary' : path],
    [
      'grammar',
      area === 'quiz' ? 'Grammar' : area === 'import' ? 'Grammar exercises' : 'Grammar errors',
      path + '?subject=grammar',
    ],
  ];
  return (
    <nav
      aria-label={area === 'quiz' ? ui('Practice') : area === 'import' ? ui("Import type") : ui('Mistakes')}
      className="mx-auto mb-5 flex max-w-3xl rounded-xl border border-slate-200 bg-white p-1 text-center text-sm font-semibold"
    >
      {tabs.map(([key, label, href]) => (
        <Link
          key={key}
          href={href}
          aria-current={key === active ? 'page' : undefined}
          className={
            'flex min-h-11 flex-1 items-center justify-center rounded-lg px-1 text-xs sm:text-sm ' +
            (key === active ? 'bg-blue-100 text-blue-900' : 'text-slate-600 hover:bg-slate-50')
          }
        >
          {translate(label)}
        </Link>
      ))}
    </nav>
  );
}
function Switch({ area, children }: { area: Area; children: ReactNode }) {
  const params = useSearchParams();
  if (area === 'weak-words' && !params.has('subject')) return (
    <Shell><Tabs area={area} active="all" /><Repairs /></Shell>
  );
  if (params.get('subject') !== 'grammar') return children;
  if (area === 'quiz') return <Practice key={params.toString()} />;
  return (
    <Shell>
      <Tabs area={area} active="grammar" />
      {area === 'import' ? <Import /> : <Errors />}
    </Shell>
  );
}
export function Subject({ area, children }: { area: Area; children: ReactNode }) {
  const ui = useMessage();
  if (!grammarEnabled) return children;
  return (
    <Suspense fallback={<p className="p-6">{ui("Loading…")}</p>}>
      <Switch area={area}>{children}</Switch>
    </Suspense>
  );
}
