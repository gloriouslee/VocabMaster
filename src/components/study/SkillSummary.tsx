import { useMessage } from '@/components/Appearance';
import { useLabel } from '@/components/Appearance';
import { skills, type Trial } from '@/lib/adaptive';
import type { LearningSession } from '@/lib/learning';

export function SkillSummary({ session }: { session: LearningSession }) {
  const ui = useMessage();
  const translate = useLabel();
  const words = session.results.filter(t => !t.excluded && t.trials?.length);
  if (!words.length) return null;
  const trials = words.flatMap(t => t.trials!);
  const passCount = (attempts: Trial[]) => attempts.filter(t => t.outcome === 'pass').length;
  return <div className="rounded-xl border border-slate-200 p-4 text-sm">
    {(['yesterday', 'final'] as const).map(round => {
      const checks = trials.filter(t => t.round === round);
      return checks.length ? <p key={round} className="mb-2 flex justify-between gap-2 font-semibold text-blue-800">
        {round === 'final' ? translate("Final challenge") : translate("Next-day check")}
        <span>{passCount(checks)} / {checks.length}</span>
      </p> : null;
    })}
    <details>
      <summary className="cursor-pointer py-2 font-semibold">{translate("Skills this session")}</summary>
      <p className="mb-3 text-xs leading-5 text-slate-600">{ui("First attempts count in each challenge. Below are all checks for scored words.")}</p>
      {words.map(({ index, trials }) => <div key={index} className="border-t border-slate-100 py-2">
        <b>{session.words[index].word}</b>
        <ul>{trials!.map((t, i) => <li key={i} className="flex justify-between gap-2 text-slate-600">
          {translate(skills[t.skill])}<span>{t.outcome === 'pass' ? translate("Independent") : t.outcome === 'help' ? translate("With help") : translate("Missed")}</span>
        </li>)}</ul>
      </div>)}
    </details>
  </div>;
}
