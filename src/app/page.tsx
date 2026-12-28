'use client';

import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  Sparkles,
  Clock,
  CheckCircle,
  Eye,
} from 'lucide-react';
import { Shell } from '@/components/layout/Shell';
import { LearningRewards } from '@/components/common/LearningRewards';
import { StatCard } from '@/components/dashboard/StatCard';
import { DailyProgress } from '@/components/dashboard/DailyProgress';
import { StreakBadge } from '@/components/dashboard/StreakBadge';
import { DueForecast } from '@/components/dashboard/DueForecast';
import { OnboardingCard } from '@/components/dashboard/OnboardingCard';
import { ExamBanner } from '@/components/dashboard/ExamBanner';
import { NextStepCard } from '@/components/dashboard/NextStepCard';
import { TopicMastery } from '@/components/dashboard/TopicMastery';
import { ExamGoal, examPhase, loadExamGoal, planForExam } from '@/lib/examGoal';
import { WordOfTheDay } from '@/components/dashboard/WordOfTheDay';
import { StorageService } from '@/lib/storage';
import { Folder, DashboardWord, UserStats } from '@/types';
import { DEFAULT_DAILY_PREFS, DailyPrefs, TodayActivity, countDueReviews, dueForecast, loadDailyPrefs, nextStep, saveDailyPrefs } from '@/lib/dailyPlan';
import { masteryCounts, topicProgress } from '@/lib/progress';
import { SETTINGS_UPDATED_EVENT } from '@/lib/settings';

export default function DashboardPage() {
  const [mounted, setMounted] = useState(false);
  const [vocabularies, setVocabularies] = useState<DashboardWord[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [examGoal, setExamGoal] = useState<ExamGoal | null>(null);
  const [dailyPrefs, setDailyPrefs] = useState<DailyPrefs>(DEFAULT_DAILY_PREFS);
  const [resume, setResume] = useState<{ remaining: number; practice: boolean } | null>(null);
  const [activity, setActivity] = useState<TodayActivity>({ reviewsToday: 0, newToday: 0 });
  const [stats, setStats] = useState<UserStats>({
    currentStreak: 0,
    bestStreak: 0,
    lastActiveDate: new Date().toISOString().split('T')[0],
    wordsStudiedToday: 0,
    reviewsCompletedToday: 0,
  });

  useEffect(() => {
    const readPrefs = () => {
      setDailyPrefs(loadDailyPrefs());
      setExamGoal(loadExamGoal());
    };
    readPrefs();
    // The account sync runs after this screen mounts and may replace the local copy.
    window.addEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
  }, []);

  useEffect(() => {
    void Promise.all([
      StorageService.getDashboardWords(),
      StorageService.getFolders(),
      StorageService.getUserStats(),
      StorageService.getActiveStudySession(),
      StorageService.getTodayActivity().catch(() => ({ reviewsToday: 0, newToday: 0 })),
    ])
      .then(([words, nextFolders, userStats, session, todayActivity]) => {
        if (session) {
          const activeIds = new Set(words.filter((word) => !word.suspendedAt).map((word) => word.id));
          const remaining = session.vocabularyIds.slice(session.currentIndex).filter((id) => activeIds.has(id)).length;
          if (remaining) setResume({ remaining, practice: session.practiceOnly });
        }
        setVocabularies(words);
        setFolders(nextFolders);
        setStats(userStats);
        setActivity(todayActivity);
      })
      .catch((error) => setLoadError(error instanceof Error ? error.message : 'Unable to load dashboard data.'))
      .finally(() => setMounted(true));
  }, []);

  const totalWords = vocabularies.length;
  const newWords = vocabularies.filter((v) => v.status === 'new' && !v.suspendedAt).length;
  // Paused (leech) words are out of the queue until the learner resumes them from Weak words.
  const learningWords = vocabularies.filter((v) => v.status === 'learning' && !v.suspendedAt).length;
  const mastery = masteryCounts(vocabularies);
  const dueWords = countDueReviews(vocabularies);
  const forecast = dueForecast(vocabularies);
  const phase = examPhase(examGoal);
  const step = nextStep({ prefs: dailyPrefs, activity, dueNow: dueWords, newWords, examPhase: phase });
  const topics = topicProgress(folders, vocabularies);

  const refreshAfterStarter = async () => {
    const [words, nextFolders, todayActivity] = await Promise.all([
      StorageService.getDashboardWords(),
      StorageService.getFolders(),
      StorageService.getTodayActivity().catch(() => ({ reviewsToday: 0, newToday: 0 })),
    ]);
    setVocabularies(words);
    setFolders(nextFolders);
    setActivity(todayActivity);
  };

  const handleAddStarterPack = async () => {
    const { added } = await StorageService.importStarterPack();
    await refreshAfterStarter();
    return added;
  };

  const handleChangeGoal = (dailyGoal: number) => {
    const next = { ...dailyPrefs, dailyGoal };
    setDailyPrefs(next);
    saveDailyPrefs(next);
  };

  if (!mounted) {
    return (
      <Shell>
        <div className="space-y-8 animate-pulse">
          <div className="h-24 bg-slate-200 rounded-2xl" />
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-5 [&>*:first-child]:col-span-2 xl:[&>*:first-child]:col-span-1">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-32 bg-slate-200 rounded-2xl" />
            ))}
          </div>
        </div>
      </Shell>
    );
  }

  if (loadError) {
    return (
      <Shell>
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p>{loadError}</p>
          <button type="button" className="mt-2 min-h-11 font-semibold underline" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </Shell>
    );
  }

  const dailySummary = (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
      <div className="xl:col-span-2">
        <DailyProgress
          dailyGoal={dailyPrefs.dailyGoal}
          onChangeGoal={handleChangeGoal}
          reviewsToday={activity.reviewsToday}
          newToday={activity.newToday}
          dueNow={dueWords}
        />
      </div>
      <div>
        <StreakBadge stats={stats} />
      </div>
    </div>
  );

  if (totalWords === 0) {
    return (
      <Shell>
        <div className="space-y-6">
          <OnboardingCard onAddStarterPack={handleAddStarterPack} />
          {stats.bestStreak > 0 && dailySummary}
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="space-y-5 lg:space-y-6">
        <NextStepCard resume={resume} step={step} reviewsToday={activity.reviewsToday} dailyGoal={dailyPrefs.dailyGoal} examPhase={phase} />

        {examGoal && (
          <ExamBanner
            plan={planForExam(examGoal.date, vocabularies, dailyPrefs)}
            newWordsLeft={newWords}
            dailyGoal={dailyPrefs.dailyGoal}
            currentNewPerDay={dailyPrefs.newPerDay}
            onRaiseGoal={handleChangeGoal}
          />
        )}

        {dailySummary}
        <LearningRewards expanded />

        {/* Overview stats; "due now" lives in the next-step card and daily progress instead of a card of its own.
            "Mastered" is split in two: recognising a word on sight and being able to produce it. */}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-5 [&>*:first-child]:col-span-2 xl:[&>*:first-child]:col-span-1">
          <StatCard
            title="Total words"
            value={totalWords}
            subtitle="Words in your library"
            icon={BookOpen}
            color="blue"
          />
          <StatCard
            title="New words"
            value={newWords}
            subtitle="Not yet studied"
            icon={Sparkles}
            color="amber"
          />
          <StatCard
            title="Learning"
            value={learningWords}
            subtitle="In your review queue"
            icon={Clock}
            color="purple"
          />
          <StatCard
            title="Recognise"
            value={mastery.recognise}
            subtitle="Review interval of 21+ days"
            icon={Eye}
            color="emerald"
          />
          <StatCard
            title="Can recall"
            value={mastery.canUse}
            subtitle="Mastered through active recall"
            icon={CheckCircle}
            color="emerald"
          />
        </div>

        <DueForecast days={forecast} />

        {/* Bottom Grid: Word of the Day & Mastery by topic */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <WordOfTheDay vocabularies={vocabularies} />
          </div>
          <TopicMastery topics={topics} />
        </div>
      </div>
    </Shell>
  );
}
