'use client';

import { useMessage } from '@/components/Appearance';
import { useLabel, useText } from '@/components/Appearance';
import { isNextDayCheck } from '@/lib/adaptive';
import { PageHeader } from '@/components/layout/PageHeader';
import { EmptyLibrary } from '@/components/common/EmptyLibrary';
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Layers, Play } from 'lucide-react';
import { Folder, StudyWord } from '@/types';
import { FolderPicker } from '@/components/common/FolderPicker';
import { getFolderScopeIds } from '@/lib/folderScope';
import {
  BACKLOG_RESTART_THRESHOLD,
  DailyPrefs,
  MAX_REVIEW_OPTIONS,
  NEW_PER_DAY_OPTIONS,
  TIME_BUDGET_OPTIONS,
  TimeBudget,
  TodayActivity,
  cardsForMinutes,
  estimateMinutes,
  learningBudget,
  nextStep,
  remainingNewToday,
} from '@/lib/dailyPlan';
import type { ExamPhase } from '@/lib/examGoal';
import { STUDY_MODE_LABELS, StudyMode } from '@/lib/cards';

export interface StudyOptions {
  audio?: boolean;
  path: 'learn' | 'quick' | 'manual';
  /** Folder ids (already expanded to include subfolders), or null for the whole library. */
  folderIds: string[] | null;
  /** The folders the learner ticked, before expansion, so the choice can be remembered. */
  selectedFolderIds: string[];
  includeNotDue: boolean;
  mode: StudyMode;
  /** Session length in minutes, or null to study everything that is planned. */
  minutes: TimeBudget | null;
}

interface ScopeSelectorProps {
  folders: Folder[];
  vocabularies: StudyWord[];
  isLoading?: boolean;
  message?: string | null;
  initialMode: StudyMode;
  /** Folders ticked last time; ids that no longer exist are ignored. */
  initialFolderIds?: string[];
  initialMinutes?: TimeBudget | null;
  examPhase: ExamPhase;
  dailyPrefs: DailyPrefs;
  activity: TodayActivity;
  onChangePrefs: (prefs: DailyPrefs) => void;
  onSpreadBacklog: () => void;
  initialPracticeAhead?: boolean;
  onStartStudy: (options: StudyOptions) => void;
}

const EMPTY: string[] = [];

export function ScopeSelector({
  folders,
  vocabularies,
  isLoading = false,
  message,
  initialMode,
  initialFolderIds = EMPTY,
  initialMinutes = null,
  examPhase,
  dailyPrefs,
  activity,
  onChangePrefs,
  onSpreadBacklog,
  initialPracticeAhead = false,
  onStartStudy,
}: ScopeSelectorProps) {
  const ui = useMessage();
  const translate = useLabel();
  const t = useText();
  const [audio, setAudio] = useState(false);
  const [path, setPath] = useState<StudyOptions['path']>('learn');
  const [showOptions, setShowOptions] = useState(initialPracticeAhead);
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(initialFolderIds);
  const [includeNotDue, setIncludeNotDue] = useState(initialPracticeAhead);
  const [mode, setMode] = useState<StudyMode>(initialMode);
  const [minutes, setMinutes] = useState<TimeBudget | null>(initialMinutes);

  // Saved preferences arrive after the first render (local storage, then the account sync),
  // so the form follows the props instead of being remounted with a key.
  useEffect(() => setMode(initialMode), [initialMode]);
  useEffect(() => setSelectedFolderIds(initialFolderIds), [initialFolderIds]);
  useEffect(() => setMinutes(initialMinutes), [initialMinutes]);
  useEffect(() => {
    setIncludeNotDue(initialPracticeAhead);
    if (initialPracticeAhead) setShowOptions(true);
  }, [initialPracticeAhead]);

  // A remembered folder may have been deleted since; the raw selection is kept so it is
  // still honoured if the folder list simply has not loaded yet.
  const activeFolderIds = useMemo(() => {
    const known = new Set(folders.map((folder) => folder.id));
    return selectedFolderIds.filter((id) => known.has(id));
  }, [folders, selectedFolderIds]);

  const scopeIds = useMemo(() => {
    if (activeFolderIds.length === 0) return null;
    const ids = new Set<string>();
    for (const id of activeFolderIds) getFolderScopeIds(folders, id).forEach((scopeId) => ids.add(scopeId));
    return ids;
  }, [folders, activeFolderIds]);

  const manual = path === 'manual';
  const quick = path === 'quick';
  const ahead = includeNotDue && !quick;
  const now = Date.now();
  const inScope = (word: StudyWord) => !scopeIds || (word.folderId !== null && scopeIds.has(word.folderId));
  const isDue = (word: StudyWord) => word.status === 'new' || new Date(word.nextReviewAt).getTime() <= now;
  // Paused (leech) cards are left out of every count here, as they are out of the queue.
  const isActive = (word: StudyWord) => !word.suspendedAt;

  const active = vocabularies.filter(isActive);
  const pausedCount = vocabularies.length - active.length;
  const scoped = active.filter(inScope);
  const nextDay = !ahead && scoped.some(w => isNextDayCheck(w));
  const dueReviews = scoped.filter((word) => word.status !== 'new' && isDue(word)).length;
  const newWords = scoped.filter((word) => word.status === 'new').length;
  const plan = nextStep({
    prefs: ahead ? { ...dailyPrefs, maxReviews: 0 } : dailyPrefs,
    activity,
    dueNow: ahead ? scoped.length - newWords : dueReviews,
    newWords: quick ? 0 : newWords,
    examPhase,
  });
  const { newCards: newCount, cards: plannedCount, deferredReviews: deferred } = plan;
  const budget = learningBudget(quick ? Math.min(10, plan.reviews) : plan.reviews, newCount, minutes);
  const availableCount = manual ? (minutes === null ? plannedCount : Math.min(plannedCount, cardsForMinutes(minutes))) : budget.count;
  const overdueTotal = active.filter((word) => word.status !== 'new' && new Date(word.nextReviewAt).getTime() <= now).length;

  const allowNew = !quick && examPhase !== 'final-week' && examPhase !== 'day-before' && remainingNewToday(dailyPrefs, activity) !== 0;
  const countFor = (folderId: string) => {
    const ids = getFolderScopeIds(folders, folderId);
    return active.filter((word) => word.folderId && ids.has(word.folderId) && (word.status === 'new' ? allowNew : ahead || isDue(word))).length;
  };

  const toggleFolder = (id: string) =>
    setSelectedFolderIds((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));

  const handleStart = () =>
    onStartStudy({
      folderIds: scopeIds ? [...scopeIds] : null,
      selectedFolderIds: activeFolderIds,
      path,
      audio: path === 'learn' && audio,
      includeNotDue: ahead,
      mode,
      minutes,
    });

  if (!isLoading && !message && !vocabularies.length) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <PageHeader title={translate("Learn & Practice")} icon={Layers} illustrated description={ui("Use your own vocabulary to practise recall.")} />
        <EmptyLibrary />
      </div>
    );
  }

  const estimate = manual ? estimateMinutes(availableCount) : budget.minutes;
  const cardsLabel = `${availableCount} ${availableCount === 1 ? 'word' : 'words'}`;
  const startLabel = isLoading ? translate("Loading library…") : ahead ? translate("Start practice") : quick ? translate("Start quick review") : manual ? translate("Start flashcards") : translate("Start learning");

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={translate("Learn & Practice")} icon={Layers} illustrated
        description={manual ? translate("Flip cards and rate your own recall.") : quick ? translate("Type up to 10 due words from memory. No new words.") :
          nextDay ? translate("Start with due words from yesterday, then practise your weaker skills.") :
          translate("Exercises adapt to your mistakes. Finish with up to five words without hints.")}>
        <p className="text-sm font-semibold text-blue-800">
          {isLoading ? translate("Preparing session…") : !availableCount ? translate("No cards planned") : t(`${cardsLabel} planned · About ${estimate} min`, `${availableCount} từ · Khoảng ${estimate} phút`)}
        </p>
      </PageHeader>
      <section aria-label={ui("Study plan")} className="space-y-3 sm:space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label={ui("Learning mode")}>
          {([['learn', 'Learn & Practice'], ['quick', 'Quick review']] as const).map(([value, label]) =>
            <button key={value} type="button" aria-pressed={path === value} onClick={() => setPath(value)}
              className={'min-h-11 flex-1 rounded-lg px-2 text-sm font-semibold ' + (path === value ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600')}>
              {translate(label)}
            </button>)}
          <Link href="/quiz" className="flex min-h-11 flex-1 items-center justify-center rounded-lg px-2 text-center text-sm font-semibold text-slate-600 hover:bg-white">{translate("Test yourself")}</Link>
        </div>
        {!!activeFolderIds.length && <p className="text-sm font-semibold text-blue-800 [overflow-wrap:anywhere]">
          {ui("Topics ·")} {folders.filter(f => activeFolderIds.includes(f.id)).map(f => f.name).join(', ')} {ui("and subtopics")}
        </p>}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-amber-50 px-1 py-3"><p className="text-2xl font-bold text-amber-900">{dueReviews}</p><p className="text-xs font-semibold text-amber-700">{translate("Due")}</p></div>
          <div className="rounded-xl bg-blue-50 px-1 py-3"><p className="text-2xl font-bold text-blue-900">{newCount}</p><p className="text-xs font-semibold text-blue-700">{translate("New today")}</p></div>
          <div className="rounded-xl bg-emerald-50 px-1 py-3"><p className="text-2xl font-bold text-emerald-900">{scoped.filter((word) => word.status === 'mastered').length}</p><p className="text-xs font-semibold text-emerald-700" title={ui("Scheduled 21+ days ahead and produced from memory at least twice")}>{translate("Mastered")}</p></div>
        </div>

        {activity.reviewsToday > 0 && (
          <p className="text-center text-xs text-slate-500">
            {t(`Already today: ${activity.reviewsToday} cards reviewed, ${activity.newToday} new words learned.`, `Hôm nay bạn đã ôn ${activity.reviewsToday} thẻ và học ${activity.newToday} từ mới.`)}
          </p>
        )}
        {deferred > 0 && !quick && (
          <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            {ui("This session includes")} {plan.reviews} {ui("reviews.")} {deferred} {ui("more are available in another session.")}
          </p>
        )}
        {pausedCount > 0 && (
          <p className="text-center text-xs text-slate-500">
            {t(`${pausedCount} paused words left out.`, `Đã bỏ qua ${pausedCount} từ tạm dừng.`)} <Link href="/weak-words?subject=vocabulary" className="font-semibold text-blue-600 hover:underline">{ui("Resume them")}</Link> {ui("under Weak words.")}
          </p>
        )}
        {overdueTotal >= BACKLOG_RESTART_THRESHOLD && overdueTotal > (dailyPrefs.maxReviews || 50) && examPhase !== 'day-before' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">{overdueTotal} {ui("cards are overdue")}</p>
            <p className="mt-1 text-xs">{ui("A big backlog is discouraging. Keep the")} {dailyPrefs.maxReviews > 0 ? dailyPrefs.maxReviews : 50} {ui("highest-risk reviews for today and spread the rest over the next 7 days.")}</p>
            <button type="button" onClick={onSpreadBacklog} className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700">{ui("Spread my backlog")}</button>
          </div>
        )}

        {message && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{ui(message)}</p>}

        {!quick && <div className="grid grid-cols-3 items-stretch sm:grid-cols-6 gap-1.5" role="group" aria-label={translate("Session length")}>
          <div className="col-span-full flex flex-wrap items-center justify-between gap-x-2 text-sm font-semibold text-slate-800">
            <span>{translate("Session length")}</span>
            {path === 'learn' && <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs">
              <input type="checkbox" className="h-5 w-5 accent-blue-700" checked={audio} onChange={e => setAudio(e.target.checked)} />
              {translate("Listening & dictation")}
            </label>}
          </div>
          {([null, ...TIME_BUDGET_OPTIONS] as Array<TimeBudget | null>).map((option) => {
            const selected = option === minutes;
            return (
              <button
                key={option ?? 'all'}
                type="button"
                aria-pressed={selected}
                onClick={() => setMinutes(option)}
                className={`min-h-11 rounded-xl border px-1 py-2 text-xs sm:text-sm font-semibold transition-colors ${selected ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700'}`}
              >
                {option === null ? translate("Full plan") : option + t(' min',' phút')}
              </button>
            );
          })}
        </div>}
        {(minutes !== null || quick) && plannedCount > availableCount && (
          <p className="text-center text-xs text-slate-500">
            {ui("The")} {plannedCount - availableCount} {ui("cards that do not fit stay planned for your next session.")}
          </p>
        )}

        <button
          type="button"
          onClick={handleStart}
          disabled={isLoading || availableCount === 0}
          className="study-primary min-h-12 w-full"
        >
          <Play className="h-4 w-4 shrink-0 fill-white" />
          <span>{startLabel}</span>
        </button>
        {!manual && <p className="text-center text-xs leading-5 text-slate-600">{ahead
          ? translate("Practice only. This session won’t change XP, mistakes or review dates.")
          : translate("Draft saved on this device. Finish to sync one result per word.")}</p>}

        {!isLoading && vocabularies.length > 0 && availableCount === 0 && !ahead && (
          <p className="text-center text-sm text-slate-500">{quick ? ui("Nothing is due here. Choose Learn & Practice to study new words.") : ui("No words planned here. Customize your session to change topics or practice ahead.")}</p>
        )}

        <div className="border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => setShowOptions((value) => !value)}
            aria-expanded={showOptions}
            className="flex min-h-11 w-full items-center justify-between text-sm font-semibold text-slate-700"
          >
            {translate("Customize session")}
            {showOptions ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>

          {showOptions && (
            <div className="mt-4 space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  {translate("Session style")}
                  <select value={path} onChange={e => setPath(e.target.value as StudyOptions['path'])} className="mt-1 block min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm">
                    <option value="learn">{translate("Learn & Practice")}</option>
                    <option value="quick">{translate("Quick review")}</option>
                    <option value="manual">{translate("Manual flashcards")}</option>
                  </select>
                </label>
                {manual && <label className="space-y-1 text-xs font-semibold text-slate-600">
                  {translate("Card format")}
                  <select value={mode} onChange={(event) => setMode(event.target.value as StudyMode)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800">
                    {(Object.keys(STUDY_MODE_LABELS) as StudyMode[]).map((value) => (
                      <option key={value} value={value}>{ui(STUDY_MODE_LABELS[value])}</option>
                    ))}
                  </select>
                </label>}
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  {translate("New words per day")}
                  <select value={dailyPrefs.newPerDay} onChange={(event) => onChangePrefs({ ...dailyPrefs, newPerDay: Number(event.target.value) })} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800">
                    {NEW_PER_DAY_OPTIONS.map((value) => (
                      <option key={value} value={value}>{value === 0 ? translate("No limit") : ui("{0} new words", value)}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600 sm:col-span-2">
                  {translate("Most reviews per session")}
                  <select value={dailyPrefs.maxReviews} onChange={(event) => onChangePrefs({ ...dailyPrefs, maxReviews: Number(event.target.value) })} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800">
                    {MAX_REVIEW_OPTIONS.map((value) => (
                      <option key={value} value={value}>{value === 0 ? translate("No cap") : ui("{0} reviews", value)}</option>
                    ))}
                  </select>
                </label>
              </div>

              {!quick && <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3">
                <input type="checkbox" checked={includeNotDue} onChange={(event) => setIncludeNotDue(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600" />
                <span>
                  <span className="block text-sm font-bold text-slate-900">{translate("Practice ahead")}</span>
                  <span className="block text-xs text-slate-500">{ui("Include cards that are not due yet (")}{active.length} {ui("total). Ignores the review cap. This entire session leaves review schedules unchanged.")}</span>
                </span>
              </label>}

              {folders.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {translate("Topics")} {activeFolderIds.length > 0 ? ui("({0} selected, subfolders included)", activeFolderIds.length) : ui("(all)")}
                  </p>
                  <FolderPicker folders={folders} selectedIds={activeFolderIds} onToggle={toggleFolder} countFor={countFor} />
                  {activeFolderIds.length > 0 && (
                    <button type="button" onClick={() => setSelectedFolderIds([])} className="mt-2 text-xs font-semibold text-slate-500 hover:text-slate-800">{ui("Clear selection")}</button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
