import { useMessage } from '@/components/Appearance';
import React from 'react';
import { Flame, Trophy } from 'lucide-react';
import { UserStats } from '@/types';

interface StreakBadgeProps {
  stats: UserStats;
}

export function StreakBadge({ stats }: StreakBadgeProps) {
  const ui = useMessage();
  const currentStreak = stats.currentStreak;
  const bestStreak = stats.bestStreak;
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const activeToday = stats.lastActiveDate === todayKey && stats.wordsStudiedToday > 0;

  return (
    <div className="relative h-full overflow-hidden rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-950 shadow-sm">
      <Flame aria-hidden="true" className="pointer-events-none absolute -bottom-5 -right-5 h-36 w-36 fill-amber-100 text-amber-100" />
      <div className="relative flex h-full flex-col">
        <h3 className="flex items-center gap-2 text-base font-bold">
          <Flame aria-hidden="true" className="h-5 w-5 fill-amber-400 text-amber-600" />
          {ui("Study streak")}
        </h3>
        <p className="mt-3 text-3xl font-bold tracking-tight">
          {currentStreak} {currentStreak === 1 ? ui("day") : ui("days")}
        </p>
        <p className="mb-4 mt-1 text-sm text-amber-900">
          {activeToday ? ui("You studied today. Your streak is safe.")
            : currentStreak ? ui("Study today to keep your streak going.") : ui("Study today to start your streak.")}
        </p>
        <p className="mt-auto flex items-center gap-1.5 border-t border-amber-200 pt-3 text-sm text-amber-900">
          <Trophy aria-hidden="true" className="h-4 w-4" />
          {ui("Best streak")} <strong>{bestStreak} {bestStreak === 1 ? ui("day") : ui("days")}</strong>
        </p>
      </div>
    </div>
  );
}
