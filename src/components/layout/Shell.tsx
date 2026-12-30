'use client';

import { useMessage } from '@/components/Appearance';
import { useText } from "@/components/Appearance";
import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { MobileNav } from './MobileNav';
import { SpeechNotice } from '@/components/common/SpeechNotice';
import { useModalBehavior } from '@/components/common/useModalBehavior';
import { TodaySummary } from './TodayCard';
import { loadDailyPrefs } from '@/lib/dailyPlan';
import { daysUntil, loadExamGoal } from '@/lib/examGoal';
import { StorageService } from '@/lib/storage';
import { UserStats } from '@/types';
import { clearAuthTokensFromUrl, recoveryLink, supabase } from '@/lib/supabase';
import { SETTINGS_UPDATED_EVENT, clearLocalSettings, syncSettingsFromServer } from '@/lib/settings';
import { Connection } from '@/components/common/Connection';
import { clearSearchRows } from '@/lib/librarySearch';
import { notifyOtherTabs, pilotActive, refreshKey } from '@/lib/reliability';
import { STUDY_ACTIVITY_EVENT } from '@/lib/events';
import { authPathFor } from '@/lib/authRedirect';
import { Profile, profileFromUser } from '@/lib/profile';

interface ShellProps {
  children: React.ReactNode;
  requireAuth?: boolean;
  /** Hides the bottom tab bar on small screens, e.g. while a flashcard session needs that space for its rating bar. */
  hideMobileNav?: boolean;
}

const DATA_ERROR = 'Some of your study data could not be loaded. Check your connection and refresh the page.';

/** Slide-in menu for small screens: Escape and the backdrop close it, and the page stops scrolling behind it. */
function MobileMenu({ today, onClose }: { today: TodaySummary | null; onClose: () => void }) {
  const ui = useMessage();
  const panelRef = useModalBehavior<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <button type="button" aria-label={ui("Close menu")} onClick={onClose} className="absolute inset-0 bg-slate-900/50" />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label={ui("Menu")} tabIndex={-1} className="absolute left-0 top-0 h-full overflow-y-auto outline-none">
        <Sidebar today={today} onNavigate={onClose} />
      </div>
    </div>
  );
}

/** Today's card data; numbers that could not be loaded fall back to zero rather than hiding the card. */
function todaySummary(activity: { reviewsToday: number } | null, dueNow: number | null): TodaySummary {
  const exam = loadExamGoal();
  return {
    reviewsToday: activity?.reviewsToday ?? 0,
    dailyGoal: loadDailyPrefs().dailyGoal,
    dueNow: dueNow ?? 0,
    examDaysLeft: exam ? daysUntil(exam.date) : null,
  };
}

export function Shell({ children, requireAuth = true, hideMobileNav = false }: ShellProps) {
  const ui = useMessage();
  const t = useText();
  const router = useRouter();
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [stats, setStats] = useState<UserStats | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [today, setToday] = useState<TodaySummary | null>(null);

  useEffect(() => {
    if (recoveryLink) return;
    if (!supabase) {
      setAuthError(ui("Supabase is not configured. Add the project URL and publishable key to .env.local."));
      setAuthReady(true);
      return;
    }

    let active = true;
    let currentEmail: string | null = null;
    // Remember where the learner was going so sign-in brings them back there (shared links, for example).
    const sendToSignIn = () => router.replace(authPathFor(window.location.pathname, window.location.search));

    const loadUserData = async (email: string | null) => {
      currentEmail = email;
      setUserEmail(email);
      if (!email) {
        setStats(undefined);
        setToday(null);
        return;
      }
      // Preferences sync in the background rather than gating the page: when the server copy
      // wins it fires SETTINGS_UPDATED_EVENT, and screens that read preferences re-read them then.
      void syncSettingsFromServer().catch(() => undefined);
      const [nextStats, activity, dueNow] = await Promise.all([
        StorageService.getUserStats().catch(() => null),
        StorageService.getTodayActivity().catch(() => null),
        StorageService.getDueCount().catch(() => null),
      ]);
      if (!active) return;
      setToday(todaySummary(activity, dueNow));
      if (nextStats) setStats(nextStats);
      setDataError(nextStats && activity && dueNow !== null ? null : DATA_ERROR);
    };
    const refreshStudySummary = () => {
      if (currentEmail) void loadUserData(currentEmail);
    };
    // Goal and exam-date changes only need the locally saved preferences, not another fetch.
    const refreshPreferences = () => {
      setToday((current) => (current ? todaySummary(current, current.dueNow) : current));
    };
    const localChange = () => {
      clearSearchRows();
      refreshStudySummary();
      if (pilotActive()) notifyOtherTabs();
    };
    const remoteChange = (event: StorageEvent) => {
      if (event.key !== refreshKey || !pilotActive()) return;
      clearSearchRows();
      refreshStudySummary();
    };
    const reconnect = () => { if (pilotActive()) refreshStudySummary(); };
    window.addEventListener('online', reconnect);
    window.addEventListener('storage', remoteChange);
    window.addEventListener(STUDY_ACTIVITY_EVENT, localChange);
    window.addEventListener(SETTINGS_UPDATED_EVENT, refreshPreferences);

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuthError(error.message);
      const email = data.session?.user.email || null;
      setProfile(data.session ? profileFromUser(data.session.user) : null);
      if (data.session) clearAuthTokensFromUrl();
      if (requireAuth && !email) sendToSignIn();
      void loadUserData(email);
      setAuthReady(true);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      setProfile(session ? profileFromUser(session.user) : null);
      // Saving a name or picture only changes the profile; nothing else needs reloading.
      if (event === 'USER_UPDATED') return;
      const email = session?.user.email || null;
      if (session) clearAuthTokensFromUrl();
      if (requireAuth && !email) sendToSignIn();
      void loadUserData(email);
    });

    return () => {
      active = false;
      window.removeEventListener('online', reconnect);
      window.removeEventListener('storage', remoteChange);
      window.removeEventListener(STUDY_ACTIVITY_EVENT, localChange);
      window.removeEventListener(SETTINGS_UPDATED_EVENT, refreshPreferences);
      authListener.subscription.unsubscribe();
    };
  }, [requireAuth, router, ui]);

  const handleSignOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) {
      setAuthError(error.message);
      return;
    }
    // Preferences belong to the account that just left; the next sign-in loads its own copy.
    clearLocalSettings();
  };

  if (authError && !userEmail) {
    return <div role="alert" className="min-h-screen p-8 text-sm text-rose-700">{ui(authError)}</div>;
  }

  // Only the session lookup (local, no network) gates rendering; everything else streams in.
  if (!authReady || (requireAuth && !userEmail)) {
    return (
      <div className="flex min-h-screen bg-slate-50 font-sans text-slate-900 antialiased" aria-busy="true">
        <div className="hidden min-h-screen w-64 bg-white text-slate-100 lg:block" />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 bg-white border-b border-slate-200" />
          <main className="flex-1 p-6 md:p-8 max-w-[1600px] w-full mx-auto" />
        </div>
      </div>
    );
  }

  const banner = authError || dataError;

  return (
    <div className="flex min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:p-3">{t("Skip to content", "Đến nội dung chính")}</a>
      <div className="hidden shrink-0 lg:block sticky top-0 h-screen self-start">
        <Sidebar today={today} />
      </div>
      {menuOpen && <MobileMenu today={today} onClose={() => setMenuOpen(false)} />}
      <div className="flex-1 flex flex-col min-w-0">
        <div className={hideMobileNav ? 'hidden lg:contents' : 'contents'}>
          <Header stats={stats} userEmail={userEmail} profile={profile} onSignOut={handleSignOut} onMenuClick={() => setMenuOpen(true)} />
        </div>
        <main id="main-content" tabIndex={-1} className="outline-none flex-1 p-4 md:p-6 lg:p-8 max-lg:pb-[calc(5rem+env(safe-area-inset-bottom))] max-w-[1440px] w-full mx-auto">
          <Connection />
          {banner && (
            <p role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              <span className="flex-1">{ui(banner)}</span>
              <button type="button" onClick={() => { setAuthError(null); setDataError(null); }} aria-label={ui("Dismiss")} className="text-rose-500 hover:text-rose-800"><X className="h-4 w-4" /></button>
            </p>
          )}
          {children}
        </main>
      </div>
      {!hideMobileNav && <MobileNav onMore={() => setMenuOpen(true)} />}
      <SpeechNotice />
    </div>
  );
}
