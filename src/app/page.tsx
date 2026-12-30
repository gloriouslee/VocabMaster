'use client';

import { useMessage } from '@/components/Appearance';
import { useLabel } from '@/components/Appearance';
import { grammarEnabled } from '@/lib/grammar/api';
import { GrammarToday, useHome } from '@/components/grammar/Plan';
import Link from 'next/link';
import { useText } from '@/components/Appearance';
import React, { useState, useEffect } from 'react';
import { BookOpen, Sparkles, Clock, CheckCircle, Eye } from 'lucide-react';
import { Shell } from '@/components/layout/Shell';
import { LearningRewards } from '@/components/common/LearningRewards';
import { StatCard } from '@/components/dashboard/StatCard';
import { DailyProgress } from '@/components/dashboard/DailyProgress';
import { StreakBadge } from '@/components/dashboard/StreakBadge';
import { DueForecast } from '@/components/dashboard/DueForecast';
import { OnboardingCard } from '@/components/dashboard/OnboardingCard';
import { ExamBanner } from '@/components/dashboard/ExamBanner';
import { WeeklyFocus } from '@/components/dashboard/WeeklyFocus';
import { NextStepCard } from '@/components/dashboard/NextStepCard';
import { TopicMastery } from '@/components/dashboard/TopicMastery';
import { ExamGoal, examPhase, loadExamGoal, planForExam } from '@/lib/examGoal';
import { WordOfTheDay } from '@/components/dashboard/WordOfTheDay';
import { readLearning } from '@/lib/learningDraft';
import { StorageService } from '@/lib/storage';
import { Folder, DashboardWord, UserStats } from '@/types';
import {
  DEFAULT_DAILY_PREFS,
  DailyPrefs,
  TodayActivity,
  countDueReviews,
  dueForecast,
  loadDailyPrefs,
  nextStep,
  saveDailyPrefs,
} from '@/lib/dailyPlan';
import { masteryCounts, topicProgress } from '@/lib/progress';
import { SETTINGS_UPDATED_EVENT } from '@/lib/settings';

export default function DashboardPage() {
  const ui = useMessage();
  const translate = useLabel();
  const { home } = useHome();
  const grammarOnly = home?.plan.subject === 'grammar';
  const [quizProgress, setQuizProgress] = useState('');
  useEffect(() => {
    void StorageService.currentUserId()
      .then((id) => {
        const quiz = JSON.parse(localStorage.getItem('vocabmaster.quizSession.' + id) || 'null');
        if (quiz?.questions?.length && Array.isArray(quiz.answers))
          setQuizProgress(quiz.answers.length + '/' + quiz.questions.length);
      })
      .catch(() => undefined);
  }, []);
  const [mounted, setMounted] = useState(false);
  const t = useText();
  const [vocabularies, setVocabularies] = useState<DashboardWord[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [examGoal, setExamGoal] = useState<ExamGoal | null>(null);
  const [dailyPrefs, setDailyPrefs] = useState<DailyPrefs>(DEFAULT_DAILY_PREFS);
  const [resume, setResume] = useState<{ remaining: number; practice: boolean; learning?: boolean } | null>(null);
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
      StorageService.currentUserId(),
      StorageService.getTodayActivity().catch(() => ({ reviewsToday: 0, newToday: 0 })),
    ])
      .then(([words, nextFolders, userStats, session, owner, todayActivity]) => {
        if (session) {
          const activeIds = new Set(words.filter((word) => !word.suspendedAt).map((word) => word.id));
          const remaining = session.vocabularyIds
            .slice(session.currentIndex)
            .filter((id) => activeIds.has(id)).length;
          if (remaining) setResume({ remaining, practice: session.practiceOnly });
        }
        try {
          const draft = readLearning(owner);
          if (draft && !session) setResume({ remaining: draft.queue.length, practice: draft.practice, learning: true });
        } catch { /* The study screen reports draft errors. */ }
        setVocabularies(words);
        setFolders(nextFolders);
        setStats(userStats);
        setActivity(todayActivity);
      })
      .catch((error) => setLoadError(error instanceof Error ? ui(error.message) : ui("Unable to load dashboard data.")))
      .finally(() => setMounted(true));
  }, [ui]);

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
        <GrammarToday home={home} noWords />
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p>{ui(loadError)}</p>
          <button
            type="button"
            className="mt-2 min-h-11 font-semibold underline"
            onClick={() => window.location.reload()}
          >
            {ui("Try again")}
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

  const intro = (
    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="w-full text-sm font-medium text-blue-700">{new Date().toLocaleDateString(t('en-GB','vi-VN'), { weekday:'long', month:'long', day:'numeric' })}</div>
      <h1 className="text-xl font-bold tracking-tight min-[370px]:text-2xl sm:text-3xl">{translate("Today’s study plan")}</h1>
      <Link
        className="inline-flex min-h-11 items-center text-xs sm:text-sm font-semibold text-blue-700 hover:underline"
        href="/settings#daily-plan"
      >
        {translate("Edit daily goals")}
      </Link>
    </header>
  );
  if (totalWords === 0) {
    return (
      <Shell>
        <div className="space-y-6">
          {intro}
          <GrammarToday home={home} noWords />
          {!grammarOnly && <OnboardingCard onAddStarterPack={handleAddStarterPack} />}
          {!!home?.count && <LearningRewards expanded />}
          {stats.bestStreak > 0 && (grammarOnly ? <StreakBadge stats={stats} /> : dailySummary)}
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="space-y-5 lg:space-y-6">
        {intro}
        {quizProgress && (
          <Link className="study-secondary" href="/quiz">
            {translate("Resume vocabulary quiz ·")} {quizProgress}
          </Link>
        )}
        <div className={grammarOnly || !grammarEnabled ? '' : 'grid gap-4 xl:grid-cols-[1.15fr_1fr]'}>
          {home?.hasSession && !resume && <GrammarToday home={home} />}
          {!grammarOnly && (
            <NextStepCard
              resume={resume}
              step={step}
              reviewsToday={activity.reviewsToday}
              dailyGoal={dailyPrefs.dailyGoal}
              examPhase={phase}
            />
          )}
          {(!home?.hasSession || resume) && <GrammarToday home={home} />}
        </div>
        {grammarOnly && (
          <>
            <StreakBadge stats={stats} />
            <Link href="/study?start=1" className="study-secondary">
              {translate("Learn & Practice")}
            </Link>
          </>
        )}

        {!grammarOnly && examGoal && (
          <ExamBanner
            plan={planForExam(examGoal.date, vocabularies, dailyPrefs)}
            newWordsLeft={newWords}
            dailyGoal={dailyPrefs.dailyGoal}
            currentNewPerDay={dailyPrefs.newPerDay}
            onRaiseGoal={handleChangeGoal}
          />
        )}

        {!grammarOnly && <WeeklyFocus words={vocabularies} />}
        <LearningRewards expanded />

        {!grammarOnly && (
          <>
            <details className="group">
              <summary className="cursor-pointer py-3 group-open:mb-4 text-base sm:text-lg font-bold text-slate-800">
                {translate("Vocabulary progress and forecast")}
              </summary>
              <div className="mb-5">{dailySummary}</div>
              {/* Overview stats; "due now" lives in the next-step card and daily progress instead of a card of its own.
            "Mastered" is split in two: recognising a word on sight and being able to produce it. */}
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-5 [&>*:first-child]:col-span-2 xl:[&>*:first-child]:col-span-1">
                <StatCard
                  title={ui("Total words")}
                  value={totalWords}
                  subtitle={ui("Words in your library")}
                  icon={BookOpen}
                  color="blue"
                />
                <StatCard
                  title={ui("New words")}
                  value={newWords}
                  subtitle={ui("Not yet studied")}
                  icon={Sparkles}
                  color="amber"
                />
                <StatCard
                  title={translate("Learning")}
                  value={learningWords}
                  subtitle={ui("In your review queue")}
                  icon={Clock}
                  color="purple"
                />
                <StatCard
                  title={ui("Recognise")}
                  value={mastery.recognise}
                  subtitle={ui("Review interval of 21+ days")}
                  icon={Eye}
                  color="emerald"
                />
                <StatCard
                  title={ui("Can recall")}
                  value={mastery.canUse}
                  subtitle={ui("Mastered through active recall")}
                  icon={CheckCircle}
                  color="emerald"
                />
              </div>

              <div className="mt-4">
                <DueForecast days={forecast} />
              </div>
            </details>

            {/* Bottom Grid: Word of the Day & Mastery by topic */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              <div className="xl:col-span-2">
                <WordOfTheDay vocabularies={vocabularies} />
              </div>
              <TopicMastery topics={topics} />
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}
