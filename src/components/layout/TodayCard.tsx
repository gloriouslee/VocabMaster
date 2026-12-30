import { useMessage } from '@/components/Appearance';
import { useLabel, useText } from '@/components/Appearance';
import React from 'react';
import Link from 'next/link';
import { grammarEnabled } from '@/lib/grammar/api';
import { CalendarCheck, CheckCircle2, Play, BookOpen } from 'lucide-react';
import { examPhaseForDays } from '@/lib/examGoal';

export interface TodaySummary {
  reviewsToday: number;
  dailyGoal: number;
  /** Reviews due right now. */
  dueNow: number;
  /** Whole days until the exam, or null when no exam date is set. */
  examDaysLeft: number | null;
}

interface TodayCardProps {
  today: TodaySummary | null;
  onNavigate?: () => void;
}

const RADIUS = 20;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Sidebar card: today's progress at a glance, one tap to keep studying, and the exam countdown. */
export function TodayCard({ today, onNavigate }: TodayCardProps) {
  const ui = useMessage();
  const t = useText();
  const translate = useLabel();
  if (!today) {
    return (
      <div className="m-3 h-32 animate-pulse rounded-xl border border-slate-200 bg-slate-50" aria-hidden="true" />
    );
  }

  const progress = Math.min(1, today.reviewsToday / today.dailyGoal);
  const goalMet = today.reviewsToday >= today.dailyGoal;
  const showOptions = goalMet && today.dueNow === 0;
  const exam = today.examDaysLeft;
  const phase = examPhaseForDays(exam);

  return (
    <section aria-label={translate("Today")} className="m-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex items-center gap-3">
        <div className="relative h-12 w-12 shrink-0">
          <svg
            viewBox="0 0 48 48"
            className="h-12 w-12 -rotate-90"
            role="img"
            aria-label={ui("{0} of {1} cards reviewed today", today.reviewsToday, today.dailyGoal)}
          >
            <circle cx="24" cy="24" r={RADIUS} fill="none" strokeWidth="4" className="stroke-slate-200" />
            <circle
              cx="24"
              cy="24"
              r={RADIUS}
              fill="none"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
              className={`transition-all duration-500 ${goalMet ? 'stroke-emerald-400' : 'stroke-blue-600'}`}
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-slate-800">
            {goalMet ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : `${Math.round(progress * 100)}%`}
          </span>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">{translate('Vocabulary today')}</p>
          <p className="text-sm font-bold text-slate-900">
            {today.reviewsToday} / {today.dailyGoal} {t('cards','thẻ')}
          </p>
          <p className="text-xs text-slate-600">{today.dueNow > 0 ? `${today.dueNow} ${t('due now','đến hạn')}` : t('Nothing due','Chưa có thẻ đến hạn')}</p>
        </div>
      </div>

      <Link
        href={showOptions ? '/study' : '/study?start=1'}
        onClick={onNavigate}
        className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-700"
      >
        <Play className="h-3.5 w-3.5 fill-white" />
        {showOptions ? t('Study options','Tùy chỉnh phiên học') : today.reviewsToday > 0 ? t('Continue learning','Tiếp tục học') : translate("Learn & Practice")}
      </Link>

      {grammarEnabled && (
        <Link
          href="/quiz?subject=grammar"
          onClick={onNavigate}
          className="flex min-h-10 items-center justify-center gap-2 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-blue-800"
        >
          <BookOpen size={15} />
          {translate('Grammar practice')}
        </Link>
      )}
      <Link
        href="/settings"
        onClick={onNavigate}
        className="flex items-center gap-2 border-t border-slate-200 pt-3 text-xs text-slate-600 hover:text-slate-900"
      >
        <CalendarCheck className="h-4 w-4 shrink-0 text-slate-500" />
        {exam === null ? (
          <span>{translate('Set your exam date')}</span>
        ) : exam < 0 ? (
          <span>{ui("Exam date passed. Set a new one")}</span>
        ) : exam === 0 ? (
          <span className="font-semibold text-amber-800">{ui("Your exam is today. Good luck!")}</span>
        ) : phase === 'day-before' ? (
          <span className="font-semibold text-amber-800">{ui("Exam tomorrow: light review only")}</span>
        ) : phase === 'final-week' ? (
          <span>
            <strong className="text-slate-900">{exam}</strong> {ui("days to go: final week, no new words")}
          </span>
        ) : (
          <span>
            <strong className="text-slate-900">{exam}</strong> {ui("days until your exam")}
          </span>
        )}
      </Link>
    </section>
  );
}
