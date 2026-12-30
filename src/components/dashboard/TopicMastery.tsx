import { useMessage } from '@/components/Appearance';
import React from 'react';
import Link from 'next/link';
import { Layers, Play, AlertCircle, ArrowRight } from 'lucide-react';
import { TopicProgress } from '@/lib/progress';

interface TopicMasteryProps {
  topics: TopicProgress[];
  /** Rows shown before the "all topics" link. */
  limit?: number;
}

/** Mastery per topic with one-tap deep links into a study session or a weak-word quiz for that topic. */
export function TopicMastery({ topics, limit = 5 }: TopicMasteryProps) {
  const ui = useMessage();
  const shown = topics.slice(0, limit);

  return (
    <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
      <div>
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-indigo-100 p-2 text-indigo-600"><Layers className="h-4 w-4" /></div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">{ui("Mastery by topic")}</h3>
            <p className="text-xs text-slate-500">{ui("Weakest topics first")}</p>
          </div>
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="text-xs text-slate-500">{ui("Put words into folders and each topic shows up here with its own progress.")}</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((topic) => (
            <li key={topic.id ?? 'unfiled'} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-bold text-slate-900">{topic.id ? topic.name : ui("No topic")}</p>
                <span className="shrink-0 text-[11px] font-semibold text-slate-600">{topic.masteryPercent}{ui("% mastered")}</span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={topic.masteryPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={ui("{0}: {1}% mastered", topic.id ? topic.name : ui("No topic"), topic.masteryPercent)}
                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200"
              >
                <div className="h-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-400" style={{ width: `${topic.masteryPercent}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>
                  {topic.mastered} {ui("of")} {topic.total} {ui("mastered")}
                  {topic.due > 0 && <> · <strong className="text-rose-600">{topic.due} {ui("due")}</strong></>}
                  {topic.newCount > 0 && <> · {topic.newCount} {ui("new")}</>}
                </span>
                {topic.id && (
                  <span className="flex shrink-0 items-center gap-2">
                    <Link href={`/study?folder=${encodeURIComponent(topic.id)}`} className="inline-flex items-center gap-1 font-bold text-blue-600 hover:underline">
                      <Play className="h-3 w-3 fill-current" /> {ui("Study")}
                    </Link>
                    <Link href={`/quiz?folder=${encodeURIComponent(topic.id)}&source=weak`} className="inline-flex items-center gap-1 font-bold text-rose-600 hover:underline">
                      <AlertCircle className="h-3 w-3" /> {ui("Weak words")}
                    </Link>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Link href="/library" className="flex items-center justify-between text-xs font-semibold text-slate-600 hover:text-indigo-600">
        {topics.length > shown.length ? ui("All {0} topics in the library", topics.length) : ui("Open the library")}
        <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}
