import { useEffect, useState } from 'react';
import { useModalBehavior } from '@/components/common/useModalBehavior';
import { focusFor, HISTORY_LIMIT, profilesFor, skills, type Profile, type Skill } from '@/lib/adaptive';
import { StorageService } from '@/lib/storage';
import type { DashboardWord } from '@/types';

const keys = Object.keys(skills) as Skill[];

export function WordSkills({ word, words, onClose }: { word: DashboardWord; words: DashboardWord[]; onClose: () => void }) {
  const ref = useModalBehavior<HTMLDivElement>(onClose);
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    StorageService.getQuizResults(HISTORY_LIMIT).then(history => {
      if (active) setProfile(profilesFor(history).get(word.id) ?? {});
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [word.id]);
  const focus = profile && focusFor(profile, keys);
  const peers = new Set(Object.values(profile ?? {}).flat().map(t => t.peer).filter(Boolean));
  const confused = words.filter(w => peers.has(w.id) && !w.suspendedAt);

  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-labelledby="skill-title" ref={ref} tabIndex={-1}
      className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-5 text-sm shadow-xl outline-none [overflow-wrap:anywhere]"
      onClick={e => e.stopPropagation()}>
      <header>
        <p className="font-semibold text-blue-700">Word skills</p>
        <h2 id="skill-title" className="text-2xl font-bold">{word.word}</h2>
        <p>{word.meaning}</p>
      </header>
      {error ? <p role="alert">Could not load recent history. Reopen to retry.</p> : !profile ?
        <p role="status">Loading skills…</p> : <>
        <p className="text-xs leading-5 text-slate-600">Independent answers in the last 8 checks per skill, from your {HISTORY_LIMIT} most recent sessions and quizzes.</p>
        <dl className="space-y-3">{keys.map(skill => {
          const recent = profile[skill] ?? [];
          const passed = recent.filter(t => t.outcome === 'pass').length;
          return <div key={skill} className="flex items-center justify-between gap-3">
            <dt className="font-medium">{skills[skill]}</dt>
            <dd className="flex items-center gap-3 text-slate-600">{recent.length ?
              <><div aria-hidden className="h-2 w-16 rounded-full bg-slate-100 sm:w-32">
                <div className="h-full rounded-full bg-blue-600" style={{ width: passed * 100 / recent.length + '%' }} />
              </div>{passed} / {recent.length}</> : 'Not tested'}</dd>
          </div>;
        })}</dl>
        {focus && <p className="rounded-xl bg-blue-50 p-3 font-semibold text-blue-900">Suggested focus · {skills[focus]}</p>}
        {confused.length > 0 && <div><b>Mixed up with</b>
          {confused.map(w => <p key={w.id}>{w.word} · {w.meaning}</p>)}
        </div>}
      </>}
      <button type="button" className="study-secondary w-full" onClick={onClose}>Close</button>
    </div>
  </div>;
}
