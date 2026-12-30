import { useMessage } from '@/components/Appearance';
import { checks } from '@/lib/grammar/checks';
import { grammarEnabled } from '@/lib/grammar/api';
import { byCode } from '@/lib/grammar/catalog';
import { useLabel } from '@/components/Appearance';
import Link from 'next/link';
import { speak } from '@/lib/speech';
import type { Vocabulary } from '@/types';
import { useEffect, useState } from 'react';
import { useModalBehavior } from '@/components/common/useModalBehavior';
import { focusFor, HISTORY_LIMIT, profilesFor, skills, type Profile, type Skill } from '@/lib/adaptive';
import { StorageService } from '@/lib/storage';
import type { DashboardWord } from '@/types';

const keys = Object.keys(skills) as Skill[];

export function WordSkills({ word, words, onClose }: { word: DashboardWord; words: DashboardWord[]; onClose: () => void }) {
  const ui = useMessage();
  const translate = useLabel();
  const ref = useModalBehavior<HTMLDivElement>(onClose);
  const [detail, setDetail] = useState<Vocabulary>();
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    StorageService.getWordDetails([word.id]).then(rows => {
      if (active) setDetail(rows.find(row => row.id === word.id));
    }).catch(() => { if (active) setError(true); });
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
        <p className="font-semibold text-blue-700">{translate("Word skills")}</p>
        <h2 id="skill-title" className="text-2xl font-bold">{word.word}</h2>
        <p>{word.meaning}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button className="study-secondary" onClick={() => void speak(word.word)}>{translate("Listen")} {word.phonetic}</button>
          {!word.suspendedAt && <Link className="study-primary" href={'/study?start=1&practice=1&ids=' + word.id}>{translate("Practice")}</Link>}
        </div>
        {word.example && <p className="mt-3 rounded-xl bg-blue-50 p-3">{word.example}</p>}
        {grammarEnabled && !word.suspendedAt && Object.entries(checks).map(([code, check]) =>
          check[4] === word.word.trim().toLowerCase() && <Link key={code} href={'/grammar/' + code}
            className="flex min-h-11 items-center font-semibold text-blue-700 hover:underline">
            {translate('Grammar')} · {byCode.get(code)?.english} →
          </Link>)}
        {!!detail?.collocations.length && <p className="mt-2">{detail.collocations.join(' · ')}</p>}
        {detail?.notes && <p className="mt-2 whitespace-pre-wrap">{detail.notes}</p>}
        <p className="mt-2 text-xs text-slate-600">{word.suspendedAt ? translate("Paused") : word.status === 'new' ? translate("New") :
          ui("Next review ·") + " " + new Date(word.nextReviewAt).toLocaleDateString()}</p>
      </header>
      {error ? <p role="alert">{ui("Could not load recent history. Reopen to retry.")}</p> : !profile ?
        <p role="status">{translate("Loading skills…")}</p> : <>
        <p className="text-xs leading-5 text-slate-600">{ui("Independent answers in the last 8 checks per skill, from your")} {HISTORY_LIMIT} {ui("most recent sessions and quizzes.")}</p>
        <dl className="space-y-3">{keys.map(skill => {
          const recent = profile[skill] ?? [];
          const passed = recent.filter(t => t.outcome === 'pass').length;
          return <div key={skill} className="flex items-center justify-between gap-3">
            <dt className="font-medium">{translate(skills[skill])}</dt>
            <dd className="flex items-center gap-3 text-slate-600">{recent.length ?
              <><div aria-hidden className="h-2 w-16 rounded-full bg-slate-100 sm:w-32">
                <div className="h-full rounded-full bg-blue-600" style={{ width: passed * 100 / recent.length + '%' }} />
              </div>{passed} / {recent.length}</> : translate("Not tested")}</dd>
          </div>;
        })}</dl>
        {focus && <p className="rounded-xl bg-blue-50 p-3 font-semibold text-blue-900">{translate("Suggested focus ·")} {translate(skills[focus])}</p>}
        {confused.length > 0 && <div><b>{translate("Mixed up with")}</b>
          {confused.map(w => <p key={w.id}>{w.word} · {w.meaning}</p>)}
        </div>}
      </>}
      <button type="button" className="study-secondary w-full" onClick={onClose}>{translate("Close")}</button>
    </div>
  </div>;
}
