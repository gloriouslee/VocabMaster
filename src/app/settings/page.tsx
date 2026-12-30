'use client';

import { useMessage } from '@/components/Appearance';
import { useLabel, useText } from '@/components/Appearance';
import { GrammarPlan } from '@/components/grammar/Plan';
import { grammar, grammarEnabled, type RestoreCounts } from '@/lib/grammar/api';
import { AppearanceSettings } from '@/components/Appearance';
import { PageHeader } from '@/components/layout/PageHeader';
import { Settings } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Shell } from '@/components/layout/Shell';
import { StorageService } from '@/lib/storage';
import { SETTINGS_UPDATED_EVENT, persistSetting } from '@/lib/settings';
import {
  DEFAULT_DAILY_PREFS,
  DEFAULT_LEECH_THRESHOLD,
  DailyPrefs,
  GOAL_OPTIONS,
  LEECH_THRESHOLD_OPTIONS,
  MAX_REVIEW_OPTIONS,
  NEW_PER_DAY_OPTIONS,
  loadDailyPrefs,
  loadLeechThreshold,
  saveDailyPrefs,
  saveLeechThreshold,
} from '@/lib/dailyPlan';
import { ExamGoal, loadExamGoal, planForExam, saveExamGoal } from '@/lib/examGoal';
import type { Vocabulary } from '@/types';
import { ReliabilitySettings } from '@/components/common/ReliabilitySettings';
import { MAX_BACKUP_FILE_BYTES, createBackup, parseBackup, previewBackupRestore } from '@/lib/backup';
import { STARTER_PACK_SIZE } from '@/lib/starterPack';
import {
  AUTO_SPEAK_KEY,
  CHINESE_VARIANTS,
  CHINESE_VARIANT_KEY,
  ChineseVariant,
  autoSpeakEnabled,
  chineseTestText,
  loadVoices,
  missingVoiceMessage,
  readSpeechPreferences,
  speak,
  summariseVoices,
} from '@/lib/speech';
import { supabase } from '@/lib/supabase';
import { MAX_NAME_LENGTH, Profile, profileFromUser, removeAvatar, updateDisplayName, uploadAvatar } from '@/lib/profile';
import { Avatar } from '@/components/layout/Avatar';
import { InstallAppCard } from '@/components/common/InstallAppCard';

type Notice = { tone: 'ok' | 'error'; text: string } | null;

const selectClass = 'mt-1 block min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base font-normal text-slate-800 sm:text-sm';

function Section({ title, description, children, id }: { title: string; description: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="scroll-mt-20 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div>
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
        <p className="mt-1 text-sm leading-5 text-slate-600">{description}</p>
      </div>
      {children}
    </section>
  );
}

function NoticeText({ notice }: { notice: Notice }) {
  const ui = useMessage();
  if (!notice) return null;
  return <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`text-sm ${notice.tone === 'error' ? 'text-rose-700' : 'text-emerald-700'}`}>{ui(notice.text)}</p>;
}

export default function SettingsPage() {
  const ui = useMessage();
  const translate = useLabel();
  const t = useText();
  const [prefs, setPrefs] = useState<DailyPrefs>(DEFAULT_DAILY_PREFS);
  const [leechThreshold, setLeechThreshold] = useState<number | null>(DEFAULT_LEECH_THRESHOLD);
  const [accent, setAccent] = useState<'en-US' | 'en-GB'>('en-US');
  const [exam, setExam] = useState<ExamGoal | null>(null);
  const [chinese, setChinese] = useState<ChineseVariant>('zh-CN');
  const [chineseWritingEnabled, setChineseWritingEnabled] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voices, setVoices] = useState<ReturnType<typeof summariseVoices> | null>(null);
  // The exam plan simulates every word's reviews, so the whole library is kept, not just a count.
  const [libraryWords, setLibraryWords] = useState<Vocabulary[]>([]);
  const newWords = libraryWords.filter((word) => word.status === 'new' && !word.suspendedAt).length;
  const [notice, setNotice] = useState<{ section: string; value: Notice }>({ section: '', value: null });
  const [isBusy, setIsBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const avatarInput = useRef<HTMLInputElement>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [restorePreview, setRestorePreview] = useState<{ owner: string; counts?: RestoreCounts; file: File; backup: ReturnType<typeof parseBackup>; foldersCreated: number; added: number; skipped: number } | null>(null);

  const loadProfile = async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    const next = profileFromUser(data.user);
    setProfile(next);
    setNameDraft((current) => current || next.name);
  };

  /** Reloads words and folders so the exam plan and restore preview reflect the library right now. */
  const refreshLibrary = async () => {
    const [words, folders] = await Promise.all([StorageService.getVocabularies(), StorageService.getFolders()]);
    setLibraryWords(words);
    return { words, folders };
  };

  useEffect(() => {
    const readPrefs = () => {
      setChinese(readSpeechPreferences().chinese);
      setChineseWritingEnabled(window.localStorage.getItem('vocabmaster.chineseWritingEnabled') === 'true');
      setAutoSpeak(autoSpeakEnabled(window.localStorage.getItem(AUTO_SPEAK_KEY)));
      setPrefs(loadDailyPrefs());
      setLeechThreshold(loadLeechThreshold());
      setExam(loadExamGoal());
      setAccent(window.localStorage.getItem('vocabmaster.accent') === 'en-GB' ? 'en-GB' : 'en-US');
    };
    void loadProfile();
    readPrefs();
    void loadVoices().then((list) => setVoices(summariseVoices(list)));
    void refreshLibrary().catch(() => say('backup', 'error', ui("Your library could not be loaded, so the exam plan and restore preview may be out of date.")));
    // The account sync finishes after this screen mounts and may replace the local copy of every preference.
    window.addEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, readPrefs);
  }, [ui]);

  const say = (section: string, tone: 'ok' | 'error', text: string) => setNotice({ section, value: { tone, text } });
  const noticeFor = (section: string) => (notice.section === section ? notice.value : null);

  const runProfileAction = async (action: () => Promise<void>, success: string) => {
    setIsBusy(true);
    try {
      await action();
      await loadProfile();
      say('profile', 'ok', success);
    } catch (error) {
      say('profile', 'error', error instanceof Error ? ui(error.message) : ui("Something went wrong. Please try again."));
    } finally {
      setIsBusy(false);
      if (avatarInput.current) avatarInput.current.value = '';
    }
  };

  const updatePrefs = (next: DailyPrefs) => {
    setPrefs(next);
    saveDailyPrefs(next);
  };

  const updateLeechThreshold = (value: string) => {
    const next = value === 'off' ? null : Number(value);
    setLeechThreshold(next);
    saveLeechThreshold(next);
  };

  const updateAccent = (next: 'en-US' | 'en-GB') => {
    setAccent(next);
    persistSetting('vocabmaster.accent', next);
  };

  const updateChinese = (next: ChineseVariant) => {
    setChinese(next);
    persistSetting(CHINESE_VARIANT_KEY, next);
  };

  const updateAutoSpeak = (enabled: boolean) => {
    setAutoSpeak(enabled);
    persistSetting(AUTO_SPEAK_KEY, String(enabled));
  };

  const updateChineseWriting = (enabled: boolean) => {
    setChineseWritingEnabled(enabled);
    persistSetting('vocabmaster.chineseWritingEnabled', String(enabled));
  };

  const updateExam = (date: string) => {
    const next = date ? { date } : null;
    setExam(next);
    saveExamGoal(next);
  };

  const plan = exam ? planForExam(exam.date, libraryWords, prefs) : null;
  const suggestedLimit = plan && !plan.isPast
    ? NEW_PER_DAY_OPTIONS.filter((option) => option > 0 && option >= plan.newPerDayNeeded).sort((a, b) => a - b)[0] ?? 0
    : null;
  // The smallest offered goal that covers the plan, or the largest when none does.
  const suggestedGoal = plan && !plan.isPast && plan.cardsPerDayNeeded > prefs.dailyGoal
    ? GOAL_OPTIONS.find((option) => option >= plan.cardsPerDayNeeded) ?? GOAL_OPTIONS[GOAL_OPTIONS.length - 1]
    : null;

  const handleExport = async () => {
    setIsBusy(true);
    try {
      const owner = await StorageService.currentUserId();
      const [folders, words] = await Promise.all([StorageService.getFolders(), StorageService.getVocabularies()]);
      const backup = createBackup(folders, words);
      if (grammarEnabled) backup.grammar = await grammar('export').catch(() => undefined);
      if (owner !== await StorageService.currentUserId()) throw Error(t('Account changed. Reload before exporting.','Tài khoản đã thay đổi. Tải lại trang trước khi xuất.'));
      const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `linguadesk-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      if (grammarEnabled && !backup.grammar) say('backup', 'error', ui("Vocabulary downloaded. Grammar could not be exported. Retry to include grammar."));
      else say('backup', 'ok', ui("Exported {0} words in {1} folders.", words.length, folders.length));
    } catch (error) {
      say('backup', 'error', error instanceof Error ? ui(error.message) : ui("Unable to export your library."));
    } finally {
      setIsBusy(false);
    }
  };

  const handleRestore = async (file: File) => {
    setIsBusy(true);
    try {
      setRestorePreview(null);
      if (file.size > MAX_BACKUP_FILE_BYTES) throw Error(t('Library backup exceeds 25 MB.','Tệp thư viện vượt giới hạn 25 MB.'));
      const owner = await StorageService.currentUserId();
      const backup = parseBackup(await file.text());
      const { words, folders } = await refreshLibrary();
      const counts = backup.grammar ? await grammar('preview', { backup: backup.grammar }) : undefined;
      if (owner !== await StorageService.currentUserId()) throw Error(t('Account changed. Reload the page.','Tài khoản đã thay đổi. Hãy tải lại trang.'));
      setRestorePreview({ owner, counts, file, backup, ...previewBackupRestore(backup, folders, words) });
    } catch (error) {
      say('backup', 'error', error instanceof Error ? ui(error.message) : ui("Unable to restore this backup."));
    } finally {
      setIsBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const confirmRestore = async () => {
    if (!restorePreview) return;
    setIsBusy(true);
    try {
      if (restorePreview.owner !== await StorageService.currentUserId()) {
        setRestorePreview(null);
        throw Error(t('Account changed. Reopen your backup.','Tài khoản đã thay đổi. Hãy mở lại bản sao lưu.'));
      }
      if (restorePreview.backup.grammar) await grammar('restore', { backup: restorePreview.backup.grammar });
      const result = await StorageService.restoreBackup(restorePreview.backup);
      say('backup', 'ok', ui("Restored {0} words ({1} already existed) and created {2} folders.", result.added, result.skipped, result.foldersCreated));
      setRestorePreview(null);
      await refreshLibrary();
    } catch (error) {
      say('backup', 'error', error instanceof Error ? ui(error.message) : ui("Unable to restore this backup."));
    } finally {
      setIsBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const handleStarter = async () => {
    setIsBusy(true);
    try {
      const { added, skipped } = await StorageService.importStarterPack();
      // The exam plan counts new words, so it needs the words that were just added.
      await refreshLibrary();
      say('starter', 'ok', added > 0 ? ui("Added {0} words{1}.", added, skipped > 0 ? ' ' + ui('({0} were already in your library)', skipped) : '') : ui("All starter words are already in your library."));
    } catch (error) {
      say('starter', 'error', error instanceof Error ? ui(error.message) : ui("Unable to add the starter words."));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Shell>
      <div className="mx-auto max-w-4xl space-y-5">
        <PageHeader title={translate("Settings")} icon={Settings} description={translate("Manage your profile, daily goals and study preferences.")}>
          <nav aria-label={ui("Settings sections")} className="flex flex-wrap gap-x-4 text-sm font-semibold text-blue-700">
            <a className="py-2 hover:underline" href="#daily-plan">{ui("Daily plan")}</a>
            <a className="py-2 hover:underline" href="#exam">{ui("Exam goal")}</a>
            <a className="py-2 hover:underline" href="#backup-restore">{ui("Backup & restore")}</a>
          </nav>
        </PageHeader>
        <AppearanceSettings />

        <InstallAppCard />

        <Section title={ui("Profile")} description={ui("How you appear in the app. Your email stays private and is only used to sign in.")}>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              {profile ? <Avatar profile={profile} size={72} /> : <div className="h-[72px] w-[72px] animate-pulse rounded-full bg-slate-200" />}
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => avatarInput.current?.click()} disabled={isBusy || !profile} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                    {profile?.hasCustomAvatar ? ui("Change photo") : ui("Upload photo")}
                  </button>
                  {profile?.hasCustomAvatar && (
                    <button type="button" onClick={() => void runProfileAction(removeAvatar, 'Photo removed.')} disabled={isBusy} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 disabled:opacity-60">{ui("Remove")}</button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">{ui("JPG, PNG or WebP. It is cropped to a square.")}</p>
                <input
                  ref={avatarInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void runProfileAction(() => uploadAvatar(file), 'Photo updated.');
                  }}
                />
              </div>
            </div>

            <form
              className="flex-1 space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void runProfileAction(() => updateDisplayName(nameDraft), 'Name saved.');
              }}
            >
              <label className="block text-xs font-semibold text-slate-600">
                {ui("Display name")}
                <input
                  type="text"
                  value={nameDraft}
                  maxLength={MAX_NAME_LENGTH}
                  onChange={(event) => setNameDraft(event.target.value)}
                  className={selectClass}
                  placeholder={ui("What should we call you?")}
                />
              </label>
              <div className="flex items-center gap-3">
                <button type="submit" disabled={isBusy || !nameDraft.trim() || nameDraft.trim() === profile?.name} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50">{ui("Save name")}</button>
                {profile && <span className="truncate text-xs text-slate-500">{ui("Signed in as")} {profile.email}</span>}
              </div>
            </form>
          </div>
          <NoticeText notice={noticeFor('profile')} />
        </Section>

        <Section id="daily-plan" title={ui("Daily study plan")} description={ui("How much you want to study each day. These drive your dashboard goal and study sessions.")}>
          {grammarEnabled && <GrammarPlan />}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-slate-600">
              {ui("Vocabulary review goal")}
              <select value={prefs.dailyGoal} onChange={(event) => updatePrefs({ ...prefs, dailyGoal: Number(event.target.value) })} className={selectClass}>
                {GOAL_OPTIONS.map((value) => <option key={value} value={value}>{value} {ui("cards")}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">
              {translate("New words per day")}
              <select value={prefs.newPerDay} onChange={(event) => updatePrefs({ ...prefs, newPerDay: Number(event.target.value) })} className={selectClass}>
                {NEW_PER_DAY_OPTIONS.map((value) => <option key={value} value={value}>{value === 0 ? translate("No limit") : ui("{0} words", value)}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">
              {translate("Most reviews per session")}
              <select value={prefs.maxReviews} onChange={(event) => updatePrefs({ ...prefs, maxReviews: Number(event.target.value) })} className={selectClass}>
                {MAX_REVIEW_OPTIONS.map((value) => <option key={value} value={value}>{value === 0 ? translate("No cap") : ui("{0} reviews", value)}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-600 sm:max-w-xs">
            {ui("Pause tricky words after")}
            <select value={leechThreshold === null ? 'off' : String(leechThreshold)} onChange={(event) => updateLeechThreshold(event.target.value)} className={selectClass}>
              {LEECH_THRESHOLD_OPTIONS.map((value) => <option key={value} value={value}>{value} {ui("lapses")}</option>)}
              <option value="off">{ui("Never")}</option>
            </select>
            <span className="mt-1 block font-normal text-slate-500">{ui("A word you keep forgetting is paused and leaves your queue instead of piling up. Write your own sentence for it and resume it from Weak words.")}</span>
          </label>
          <label className="block text-xs font-semibold text-slate-600 sm:max-w-xs">
            {ui("Pronunciation accent")}
            <select value={accent} onChange={(event) => updateAccent(event.target.value as 'en-US' | 'en-GB')} className={selectClass}>
              <option value="en-US">{ui("American (US)")}</option>
              <option value="en-GB">{ui("British (UK)")}</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-slate-600 sm:max-w-xs">
            {ui("Chinese pronunciation")}
            <select value={chinese} onChange={(event) => updateChinese(event.target.value as ChineseVariant)} className={selectClass}>
              {CHINESE_VARIANTS.map((variant) => <option key={variant.value} value={variant.value}>{ui(variant.label)}</option>)}
            </select>
          </label>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" checked={autoSpeak} onChange={(event) => updateAutoSpeak(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
            <span>
              <span className="block text-sm font-semibold text-slate-800">{ui("Read flashcards aloud automatically")}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{ui("Each word is pronounced when its card appears (or when the answer is revealed). You can also mute it from the study screen.")}</span>
            </span>
          </label>
          <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
            <p>
              {ui("Voices on this device:")}{' '}
              {voices === null ? ui("checking…") : <>{ui("English")} <strong>{voices.english}</strong> {ui("· Chinese")} <strong>{voices.chinese}</strong> {ui("· Japanese")} <strong>{voices.japanese}</strong> {ui("· Korean")} <strong>{voices.korean}</strong></>}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void speak('Hello, welcome to LinguaDesk.')} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">{ui("Test English voice")}</button>
              <button type="button" onClick={() => void speak(chineseTestText(chinese))} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">{ui("Test selected Chinese voice")}</button>
            </div>
            {voices !== null && voices.chinese === 0 && <p className="text-xs text-amber-800">{ui(missingVoiceMessage(chinese))}</p>}
          </div>
        </Section>

        <Section title={ui("Chinese writing practice")} description={ui("Turn this on to show a Chinese character writing canvas during flashcard study. It stays hidden for English study unless enabled here.")}>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" checked={chineseWritingEnabled} onChange={(event) => updateChineseWriting(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
            <span>
              <span className="block text-sm font-semibold text-slate-800">{ui("Enable Chinese writing practice")}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{ui("Use when your vocabulary contains Chinese characters. The prompt and answer use each word’s meaning and pinyin.")}</span>
            </span>
          </label>
        </Section>

        <Section id="exam" title={ui("Exam goal")} description={ui("Set your exam date and the app plans new words and reviews around it. The last week is for consolidating, with no new words.")}>
          <label className="block text-xs font-semibold text-slate-600 sm:max-w-xs">
            {ui("Exam date")}
            <input type="date" value={exam?.date ?? ''} onChange={(event) => updateExam(event.target.value)} className={selectClass} />
          </label>
          {plan && !plan.isPast && (
            <div className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
              <p>
                <strong>{plan.daysLeft}</strong> {plan.daysLeft === 1 ? ui("day") : ui("days")} {ui("left and")} <strong>{newWords}</strong> {ui(newWords === 1 ? "new word" : "new words")} {ui("still to start.")}
              </p>
              {plan.phase === 'normal' ? (
                <p>
                  {newWords > 0 && plan.lastNewWordDate
                    ? <>{ui("Start about")} <strong>{plan.newPerDayNeeded}</strong> {ui("new words a day until")} {plan.lastNewWordDate}{ui(", plus")} </>
                    : <>{ui("Expect")} </>}
                  {ui("about")} <strong>{plan.reviewsPerDayNeeded}</strong> {plan.reviewsPerDayNeeded === 1 ? ui("review") : ui("reviews")} {ui("a day")}
                  {newWords > 0 && plan.lastNewWordDate ? <>: <strong>{plan.cardsPerDayNeeded}</strong> {ui("cards a day in all against a goal of")} {prefs.dailyGoal}.</> : '.'}
                </p>
              ) : (
                <p>{plan.phase === 'day-before' ? ui("Light review only: your weakest cards, then rest.") : ui("Final week: new words are paused. Expect about {0} reviews a day.", plan.reviewsPerDayNeeded)}</p>
              )}
              <p className={`text-xs font-semibold ${plan.status === 'behind' || plan.status === 'unstarted' ? 'text-amber-700' : plan.status === 'tight' ? 'text-blue-700' : 'text-emerald-700'}`}>
                {plan.status === 'unstarted' ? ui("Your plan covers reviews only. Unstudied words will remain paused until after the exam.") : plan.status === 'behind' ? ui("Behind: raise your goal or limit below.") : plan.status === 'tight' ? ui("Tight: most of your daily goal is spoken for.") : ui("On track.")}
              </p>
              <div className="flex flex-wrap gap-2">
                {plan.phase === 'normal' && newWords > 0 && suggestedLimit !== null && suggestedLimit !== prefs.newPerDay && (
                  <button type="button" onClick={() => updatePrefs({ ...prefs, newPerDay: suggestedLimit })} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700">
                    {ui("Set my daily limit to")} {suggestedLimit === 0 ? ui("no limit") : ui("{0} new words", suggestedLimit)}
                  </button>
                )}
                {suggestedGoal !== null && suggestedGoal > prefs.dailyGoal && (
                  <button type="button" onClick={() => updatePrefs({ ...prefs, dailyGoal: suggestedGoal })} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700">
                    {ui("Raise my goal to")} {suggestedGoal} {ui("cards")}
                  </button>
                )}
              </div>
            </div>
          )}
          {plan?.isPast && <p className="text-sm text-slate-500">{ui("That date has passed. Pick a new exam date.")}</p>}
          {exam && <button type="button" onClick={() => updateExam('')} className="text-xs font-semibold text-slate-500 hover:text-slate-800">{ui("Remove exam date")}</button>}
        </Section>

        <Section title={ui("Starter words")} description={ui("Add {0} common IELTS Academic words in 5 topics. Words you already have are skipped.", STARTER_PACK_SIZE)}>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void handleStarter()} disabled={isBusy} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">{ui("Add starter words")}</button>
            <NoticeText notice={noticeFor('starter')} />
          </div>
        </Section>

        <ReliabilitySettings />
        <Section id="backup-restore" title={ui("Backup and restore")} description={ui("Download words, folders and schedules. Grammar history restores to the original account, keeping newer progress. Published sets remain managed by their publishers. Vocabulary quiz history and mistake logs are excluded.")}>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void handleExport()} disabled={isBusy} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">{ui("Download backup")}</button>
            <button type="button" onClick={() => fileInput.current?.click()} disabled={isBusy} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">{ui("Restore from file…")}</button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleRestore(file);
              }}
            />
          </div>
          <NoticeText notice={noticeFor('backup')} />
          {restorePreview && (
            <section aria-labelledby="restore-title" className="rounded-xl border border-blue-200 bg-blue-50 p-4">
              <h3 id="restore-title" className="font-bold text-slate-900">{ui("Review this restore")}</h3>
              {restorePreview.counts&&<p>{ui("Grammar answers ·")} {restorePreview.counts.new} {ui("new ·")} {restorePreview.counts.duplicates} {ui("duplicates ·")} {restorePreview.counts.conflicts} {ui("unavailable versions")}</p>}
              <p className="mt-1 text-sm text-slate-700">{restorePreview.file.name}{ui(": add")} {restorePreview.added} {ui("words and create")} {restorePreview.foldersCreated} {ui("folders.")} {restorePreview.skipped} {ui("words will be skipped because they already exist in the matching folder. Nothing will be deleted.")}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => void confirmRestore()} disabled={isBusy||!!restorePreview.counts?.conflicts} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-60">{isBusy ? ui("Restoring…") : ui("Restore backup")}</button>
                <button type="button" onClick={() => { setRestorePreview(null); if (fileInput.current) fileInput.current.value = ''; }} disabled={isBusy} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700">{translate("Cancel")}</button>
              </div>
            </section>
          )}
        </Section>
      </div>
    </Shell>
  );
}
