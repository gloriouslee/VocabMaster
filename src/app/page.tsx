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
import { Folder, Vocabulary, UserStats } from '@/types';
import { DEFAULT_DAILY_PREFS, DailyPrefs, TodayActivity, countDueReviews, dueForecast, loadDailyPrefs, nextStep, saveDailyPrefs } from '@/lib/dailyPlan';
import { masteryCounts, topicProgress } from '@/lib/progress';
import { SETTINGS_UPDATED_EVENT } from '@/lib/settings';

export default function DashboardPage() {
  const [mounted, setMounted] = useState(false);
  const [vocabularies, setVocabularies] = useState<Vocabulary[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [examGoal, setExamGoal] = useState<ExamGoal | null>(null);
  const [dailyPrefs, setDailyPrefs] = useState<DailyPrefs>(DEFAULT_DAILY_PREFS);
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
      StorageService.getVocabularies(),
      StorageService.getFolders(),
      StorageService.getUserStats(),
      StorageService.getTodayActivity().catch(() => ({ reviewsToday: 0, newToday: 0 })),
    ])
      .then(([words, nextFolders, userStats, todayActivity]) => {
        setVocabularies(words);
        setFolders(nextFolders);
        setStats(userStats);
        setActivity(todayActivity);
      })
      .catch((error) => setLoadError(error instanceof Error ? error.message : 'Unable to load dashboard data.'))
      .finally(() => setMounted(true));
  }, []);

  const totalWords = vocabularies.length;
  const newWords = vocabularies.filter((v) => v.status === 'new').length;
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
      StorageService.getVocabularies(),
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-32 bg-slate-200 rounded-2xl" />
            ))}
          </div>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="space-y-8">
        {loadError && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{loadError}</p>}

        {totalWords === 0 ? (
          <OnboardingCard onAddStarterPack={handleAddStarterPack} />
        ) : (
          <NextStepCard step={step} reviewsToday={activity.reviewsToday} dailyGoal={dailyPrefs.dailyGoal} examPhase={phase} />
        )}

        {examGoal && totalWords > 0 && (
          <ExamBanner
            plan={planForExam(examGoal.date, vocabularies, dailyPrefs)}
            newWordsLeft={newWords}
            dailyGoal={dailyPrefs.dailyGoal}
            currentNewPerDay={dailyPrefs.newPerDay}
            onRaiseGoal={handleChangeGoal}
          />
        )}

        {/* Overview stats; "due now" lives in the next-step card and daily progress instead of a card of its own.
            "Mastered" is split in two: recognising a word on sight and being able to produce it. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
          <StatCard
            title="Total Vocabulary"
            value={totalWords}
            subtitle="Words in your library"
            icon={BookOpen}
            color="blue"
          />
          <StatCard
            title="New Words"
            value={newWords}
            subtitle="Ready for initial study"
            icon={Sparkles}
            color="amber"
          />
          <StatCard
            title="Learning Words"
            value={learningWords}
            subtitle="In Spaced Repetition queue"
            icon={Clock}
            color="purple"
          />
          <StatCard
            title="Recognise"
            value={mastery.recognise}
            subtitle="Scheduled 21+ days ahead"
            icon={Eye}
            color="emerald"
          />
          <StatCard
            title="Can use"
            value={mastery.canUse}
            subtitle="Mastered: produced from memory too"
            icon={CheckCircle}
            color="emerald"
          />
        </div>

        {/* Middle Grid: Daily Progress & Streak */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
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
