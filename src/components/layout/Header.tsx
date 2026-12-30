'use client';

import { useMessage } from '@/components/Appearance';
import { useLabel, useText } from '@/components/Appearance';
import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Flame, User, LogOut } from 'lucide-react';
import { GlobalSearch } from './GlobalSearch';
import { Avatar } from './Avatar';
import type { Profile } from '@/lib/profile';
import { UserStats } from '@/types';

interface HeaderProps {
  stats?: UserStats;
  userEmail: string | null;
  profile?: Profile | null;
  onSignOut: () => void;
  onMenuClick?: () => void;
}

export function Header({ stats, userEmail, profile, onSignOut, onMenuClick }: HeaderProps) {
  const ui = useMessage();
  const translate = useLabel();
  const t = useText();
  const streakDays = stats?.currentStreak || 0;

  return (
    <header className="min-h-16 pt-[env(safe-area-inset-top)] bg-white border-b border-slate-200 px-3 md:px-6 gap-3 flex items-center justify-between sticky top-0 z-30">
      {/* Menu (small screens) and search */}
      <div className="flex min-w-0 w-full max-w-md items-center gap-2">
        {onMenuClick && (
          <button
            type="button"
            onClick={onMenuClick}
            aria-label={translate("Open menu")}
            className="tap-target inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
          >
            <Image src="/mark.svg" alt="" className="dark:brightness-200" width={28} height={28} unoptimized />
          </button>
        )}
        <GlobalSearch />
      </div>

      {/* Right Action Bar */}
      <div className="flex shrink-0 items-center space-x-2 md:space-x-4">
        {/* Streak Counter */}
        <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold shadow-xs">
          <Flame className="w-4 h-4 text-amber-500 fill-amber-500 " />
          <span>
            {streakDays}
            <span className="max-sm:sr-only"> {t("Day Streak","ngày liên tiếp")}</span>
          </span>
        </div>

        {/* User Auth */}
        {userEmail ? (
          <div className="flex items-center rounded-xl pl-1 pr-0.5">
            <Link
              aria-label={translate("Settings")} href="/settings"
              title={`${profile?.name || userEmail}\n${userEmail}\n${t("Edit profile","Sửa hồ sơ")}`}
              className="tap-target flex items-center gap-2 rounded-lg px-1 hover:bg-slate-100"
            >
              <Avatar profile={profile || { name: userEmail, avatarUrl: null }} size={28} />
              <span className="hidden max-w-[140px] truncate text-xs font-semibold text-slate-800 lg:inline">
                {profile?.name || userEmail}
              </span>
            </Link>
            <button
              type="button"
              onClick={onSignOut}
              aria-label={translate("Sign out")}
              className="tap-target inline-flex items-center justify-center hover:bg-slate-200 rounded-lg text-slate-500 transition-colors"
              title={translate("Sign out")}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center space-x-2">
            <Link
              href="/auth"
              className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors shadow-sm"
            >
              <User className="w-3.5 h-3.5" />
              <span>{ui("Sign In / Register")}</span>
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
