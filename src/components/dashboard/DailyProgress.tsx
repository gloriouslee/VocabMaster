import { useMessage } from '@/components/Appearance';
import { useLabel } from '@/components/Appearance';
import React from 'react';
import { Target, CheckCircle2, Sparkles, Clock } from 'lucide-react';
import { GOAL_OPTIONS } from '@/lib/dailyPlan';

interface DailyProgressProps {
  dailyGoal: number;
  onChangeGoal: (goal: number) => void;
  reviewsToday: number;
  newToday: number;
  /** Reviews due right now. */
  dueNow: number;
}

/** Today's goal and the three counters behind it; the call to action lives in NextStepCard. */
export function DailyProgress({ dailyGoal, onChangeGoal, reviewsToday, newToday, dueNow }: DailyProgressProps) {
  const ui = useMessage();
  const translate = useLabel();
  const progressPercent = Math.min(100, Math.round((reviewsToday / dailyGoal) * 100));
  const goalMet = reviewsToday >= dailyGoal;

  return (
    <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
      <div className="flex items-center justify-between mb-4 gap-3">
        <div className="flex items-center space-x-2">
          <div className="p-2 bg-blue-100 rounded-lg text-blue-600">
            <Target className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-base">{ui("Personal goal")}</h3>
            <label className="text-xs text-slate-500">
              {translate("Review")}{' '}
              <select
                aria-label={ui("Daily review goal")}
                value={dailyGoal}
                onChange={(event) => onChangeGoal(Number(event.target.value))}
                className="rounded border border-slate-200 bg-white px-1 py-0.5 text-xs font-semibold text-slate-700"
              >
                {GOAL_OPTIONS.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>{' '}
              {ui("cards per day")}
            </label>
          </div>
        </div>
        <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${goalMet ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : 'bg-blue-50 text-blue-700 border-blue-100'}`}>
          {goalMet ? ui("Goal reached") : ui("{0}% done", progressPercent)}
        </span>
      </div>

      <div
        role="progressbar"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={ui("Daily goal progress")}
        className="w-full bg-slate-100 rounded-full h-3 mb-5 overflow-hidden"
      >
        <div
          className="bg-gradient-to-r from-blue-600 to-indigo-500 h-3 rounded-full transition-all duration-500 shadow-sm"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center space-x-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          <div>
            <p className="text-[11px] font-medium text-slate-500">{ui("Reviewed today")}</p>
            <p className="text-lg font-bold text-slate-900">{reviewsToday} <span className="text-xs font-medium text-slate-500">/ {dailyGoal}</span></p>
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center space-x-3">
          <Sparkles className="w-5 h-5 text-amber-500" />
          <div>
            <p className="text-[11px] font-medium text-slate-500">{ui("New words learned")}</p>
            <p className="text-lg font-bold text-slate-900">{newToday}</p>
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center space-x-3">
          <Clock className="w-5 h-5 text-rose-500" />
          <div>
            <p className="text-[11px] font-medium text-slate-500">{translate("Due now")}</p>
            <p className="text-lg font-bold text-slate-900">{dueNow}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
