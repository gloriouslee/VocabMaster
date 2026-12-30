'use client';

import { useMessage } from '@/components/Appearance';
import { useText } from '@/components/Appearance';

import { EmptyLibrary } from '@/components/common/EmptyLibrary';
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Play, History, RotateCcw } from 'lucide-react';
import { Folder, QuizResult, DashboardWord } from '@/types';
import { getFolderScopeIds } from '@/lib/folderScope';
import { FolderPicker } from '@/components/common/FolderPicker';
import {
  COUNT_OPTIONS,
  TYPE_LABELS,
  QuizQuestionType,
  FORMAT_LABELS,
  QuizFormat,
  QuizSource,
  SOURCE_LABELS,
  WeaknessInfo,
  dedupeWords,
  isDueForQuiz,
  isWeakForQuiz,
  minimumWords,
  needsSpeech,
} from '@/lib/quizBuilder';
import { canSpeak, loadVoices } from '@/lib/speech';
import { XP_PER_WORD } from '@/lib/rewards';

export interface QuizOptions {
  /** Folders the learner ticked (used for the saved result). Empty means the whole library. */
  folderIds: string[];
  /** Ticked folders plus all their subfolders. Null means the whole library. */
  scopeFolderIds: string[] | null;
  count: number;
  source: QuizSource;
  format: QuizFormat;
  applyToSchedule: boolean;
  /** Quiz exactly these words (a deep link such as the study summary's "Words to revisit"). */
  onlyIds?: ReadonlySet<string>;
}

export interface QuizPrefs {
  count: number;
  source: QuizSource;
  format: QuizFormat;
  applyToSchedule: boolean;
}

interface QuizConfigProps {
  folders: Folder[];
  vocabularies: DashboardWord[];
  isLoading?: boolean;
  message?: string | null;
  history: QuizResult[];
  weaknessInfo: WeaknessInfo;
  resume: { answered: number; total: number; scheduled: boolean } | null;
  initialPrefs: QuizPrefs;
  /** Topics ticked last time, so a new quiz keeps the same scope. */
  initialFolderIds?: string[];
  /** Open the "Customize quiz" section at once, e.g. when a link preselected a topic or source. */
  initialShowOptions?: boolean;
  onResume: () => void;
  onDiscardResume: () => void;
  onStartQuiz: (options: QuizOptions) => void;
}

export function QuizConfig({
  folders,
  vocabularies,
  isLoading = false,
  message,
  history,
  weaknessInfo,
  resume,
  initialPrefs,
  initialFolderIds = [],
  initialShowOptions = false,
  onResume,
  onDiscardResume,
  onStartQuiz,
}: QuizConfigProps) {
  const ui = useMessage();
  const t = useText();
  const sourceLabels: Record<QuizSource, string> = {
    random: 'Từ ngẫu nhiên', weak: 'Từ cần ôn', due: 'Từ đến hạn', mastered: 'Từ đã thuộc',
  };
  const formatLabels: Record<QuizFormat, string> = {
    mixed: 'Kết hợp', mcq: 'Trắc nghiệm Anh → Việt', reverse: 'Trắc nghiệm Việt → Anh',
    cloze: 'Điền chỗ trống', typing: 'Gõ từ', listening: 'Nghe và chọn từ',
    dictation: 'Nghe và viết', clozeTyping: 'Gõ từ vào chỗ trống',
  };
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(initialFolderIds);
  const [showOptions, setShowOptions] = useState(initialShowOptions);
  const [count, setCount] = useState(initialPrefs.count);
  const [source, setSource] = useState<QuizSource>(initialPrefs.source);
  const [format, setFormat] = useState<QuizFormat>(initialPrefs.format);
  const [applyToSchedule, setApplyToSchedule] = useState(initialPrefs.applyToSchedule);
  // Optimistic until the voice list has loaded, so the audio formats do not flicker off and on.
  const [speechAvailable, setSpeechAvailable] = useState(true);

  useEffect(() => {
    let active = true;
    setSpeechAvailable(canSpeak());
    void loadVoices().then(() => { if (active) setSpeechAvailable(canSpeak()); });
    return () => { active = false; };
  }, []);

  // The account sync can replace the saved preferences after this form mounted; the page only
  // hands over a new object when the values actually changed, so a selection in progress survives.
  useEffect(() => {
    setCount(initialPrefs.count);
    setSource(initialPrefs.source);
    setFormat(initialPrefs.format);
    setApplyToSchedule(initialPrefs.applyToSchedule);
  }, [initialPrefs]);
  // A deep link (?folder=) can arrive after the form mounted; compared by value so a stable list never resets ticks.
  const initialFolderKey = initialFolderIds.join(',');
  useEffect(() => {
    setSelectedFolderIds(initialFolderKey ? initialFolderKey.split(',') : []);
  }, [initialFolderKey]);

  const scopeIds = useMemo(() => {
    if (selectedFolderIds.length === 0) return null;
    const ids = new Set<string>();
    for (const id of selectedFolderIds) getFolderScopeIds(folders, id).forEach((scopeId) => ids.add(scopeId));
    return ids;
  }, [folders, selectedFolderIds]);

  const scoped = useMemo(
    () => dedupeWords(vocabularies.filter((word) => !scopeIds || (word.folderId !== null && scopeIds.has(word.folderId)))),
    [vocabularies, scopeIds],
  );

  const now = Date.now();
  const availableBySource: Record<QuizSource, number | null> = {
    random: scoped.length,
    weak: scoped.filter((word) => isWeakForQuiz(word, weaknessInfo, now)).length,
    due: scoped.filter((word) => isDueForQuiz(word, now)).length,
    mastered: scoped.filter((word) => word.status === 'mastered').length,
  };
  const available = availableBySource[source];
  const minimum = minimumWords(format);
  const tooFewWords = !isLoading && scoped.length < minimum;
  const noSourceWords = available === 0;
  // A saved preference may name an audio format this device cannot play.
  const noVoice = !speechAvailable && needsSpeech(format);

  const countFor = (folderId: string) => {
    const ids = getFolderScopeIds(folders, folderId);
    return vocabularies.filter((word) => !word.suspendedAt && word.folderId && ids.has(word.folderId)).length;
  };

  const toggleFolder = (id: string) =>
    setSelectedFolderIds((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));

  const handleStart = () =>
    onStartQuiz({
      folderIds: selectedFolderIds,
      scopeFolderIds: scopeIds ? [...scopeIds] : null,
      count,
      source,
      format,
      applyToSchedule,
    });

  if (!isLoading && !message && !resume && !history.length && !vocabularies.length) {
    return <EmptyLibrary />;
  }

  const recent = history.slice(0, 5);
  const performance = recent.flatMap(result => result.answers ?? []);
  const flagged = new Set(performance.filter(a => a.flagged).map(a => a.vocabularyId));
  const modes = [...new Set(performance.filter(a => !a.flagged).map(a => a.mode))];
  const requestedCount = count === 0 ? available : Math.min(count, available ?? count);
  const formatLabel = format === 'mixed' && scoped.length < 4 ? ui("typing for small decks") : FORMAT_LABELS[format].split(' (')[0].toLowerCase();
  const summaryLine = t(
    `${requestedCount} of ${available} · ${SOURCE_LABELS[source].toLowerCase()} · ${formatLabel}`,
    `${requestedCount}/${available} · ${sourceLabels[source]} · ${format === 'mixed' && scoped.length < 4 ? 'Gõ từ' : formatLabels[format]}`,
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <fieldset>
        <legend className="mb-3 text-base font-bold text-slate-900">{t('Choose your goal','Chọn cách kiểm tra')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {[true, false].map((scheduled) => (
            <label key={String(scheduled)} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${scheduled === applyToSchedule ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}`}>
              <input type="radio" name="quiz-goal" checked={scheduled === applyToSchedule} onChange={() => setApplyToSchedule(scheduled)} className="mt-1 h-4 w-4 shrink-0 accent-blue-700" />
              <span>
                <span className="block text-sm font-semibold text-slate-900">{scheduled ? t('Scheduled review','Ôn theo lịch') : t('Quick check','Kiểm tra nhanh')}</span>
                <span className="mt-1 block text-xs leading-5 text-slate-600">{scheduled ? t('Save your score and mistakes. Adjust review dates based on recall.','Lưu điểm và lỗi sai. Điều chỉnh lịch ôn theo kết quả.') : t('Save your score and mistakes. Keep review dates unchanged.','Lưu điểm và lỗi sai. Giữ nguyên lịch ôn.')}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-sm leading-5 text-slate-600">{t(`Both modes earn ${XP_PER_WORD} XP for each word you get right without a hint, once per day.`, `Cả hai cách đều cộng ${XP_PER_WORD} XP cho mỗi từ trả lời đúng không cần gợi ý, một lần mỗi ngày.`)}</p>
      {applyToSchedule && (
        <details className="text-sm text-slate-600">
          <summary className="cursor-pointer font-medium text-blue-700">{t('How answers affect your schedule','Câu trả lời ảnh hưởng lịch ôn thế nào?')}</summary>
          <p className="mt-2 leading-6">{t('Correct typing without a hint advances new or due words. A correct choice on a due word counts as Hard. Missed words return for review. Listening and dictation misses only log a mistake.','Gõ đúng không cần gợi ý giúp giãn lịch ôn từ mới hoặc từ đến hạn. Chọn đúng từ đến hạn được tính là Khó. Từ trả lời sai sẽ được ôn lại. Bài nghe và chính tả chỉ ghi nhận lỗi.')}</p>
        </details>
      )}

      {resume && (
        <div className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-blue-900">
            <span className="font-semibold">{t('Unfinished quiz','Bài kiểm tra chưa xong')}</span> · {resume.scheduled ? t('Scheduled review','Ôn theo lịch') : t('Quick check','Kiểm tra nhanh')} · {resume.answered}/{resume.total} {t('answered','câu đã làm')}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={onResume} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700">
              <RotateCcw className="h-3.5 w-3.5" /> {t("Resume","Tiếp tục")}
            </button>
            <button type="button" onClick={onDiscardResume} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-white">{t("Discard","Bỏ bài")}</button>
          </div>
        </div>
      )}

      {message && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{message}</p>}

      <button
        type="button"
        onClick={handleStart}
        disabled={isLoading || tooFewWords || noSourceWords || noVoice}
        className="study-primary min-h-12 w-full"
      >
        <Play className="h-4 w-4 fill-white" />
        <span>{isLoading ? t('Loading vocabulary…','Đang tải từ vựng…') : applyToSchedule ? t('Start scheduled review','Bắt đầu ôn theo lịch') : t('Start quick check','Kiểm tra nhanh')}</span>
      </button>
      <p className="text-center text-sm text-slate-600">{summaryLine}{selectedFolderIds.length > 0 ? ` · ${selectedFolderIds.length} ${t(selectedFolderIds.length === 1 ? 'topic' : 'topics','chủ đề')}` : t(' · whole library',' · toàn bộ thư viện')}</p>

      {tooFewWords && (
        <p className="text-center text-sm text-slate-500">
          {scoped.length === 0
            ? ui("Add vocabulary to this scope to begin a quiz.")
            : ui("Add {0} more unique {1} to create this quiz, or choose a typed format such as \"Type the word\".", minimum - scoped.length, minimum - scoped.length === 1 ? 'word' : 'words')}
        </p>
      )}
      {noVoice && (
        <p className="text-center text-sm text-slate-500">
          {ui("This device cannot read words aloud, so listening and dictation quizzes are unavailable here. Pick another question format.")}
        </p>
      )}
      {!tooFewWords && noSourceWords && (
        <p className="text-center text-sm text-slate-500">
          {source === 'due'
            ? ui("Nothing is due in this scope right now.")
            : source === 'mastered'
              ? ui("No words are mastered yet in this scope: a word needs a 21-day interval and two correct answers from memory.")
              : source === 'weak'
                ? ui("No words meet the weak-word criteria in this scope yet.")
                : ui("No words are available in this scope.")} {ui("Pick another word source.")}
        </p>
      )}

      <div className="border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={() => setShowOptions((value) => !value)}
          aria-expanded={showOptions}
          className="flex min-h-11 w-full items-center justify-between text-sm font-semibold text-slate-700"
        >
          {t('Customize quiz','Tùy chỉnh bài kiểm tra')}
          <span className="text-xs font-normal text-slate-500">{showOptions ? t('Hide','Ẩn') : t('Show','Hiện')}</span>
        </button>

        {showOptions && (
          <div className="mt-4 space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="min-w-0 space-y-1 text-xs font-semibold text-slate-600">
                {t('Which words','Nguồn từ')}
                <select value={source} onChange={(event) => setSource(event.target.value as QuizSource)} className="mt-1 block min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800">
                  {(Object.keys(SOURCE_LABELS) as QuizSource[]).map((value) => (
                    <option key={value} value={value}>{t(SOURCE_LABELS[value], sourceLabels[value])}{availableBySource[value] !== null ? ` (${availableBySource[value]})` : ''}</option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 space-y-1 text-xs font-semibold text-slate-600">
                {t('Number of questions','Số câu hỏi')}
                <select value={count} onChange={(event) => setCount(Number(event.target.value))} className="mt-1 block min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800">
                  {!(COUNT_OPTIONS as readonly number[]).includes(count) && <option value={count}>{count} {t('questions','câu')}</option>}
                  {COUNT_OPTIONS.map((value) => (
                    <option key={value} value={value}>{value === 0 ? t('All matching words','Tất cả từ phù hợp') : `${value} ${t('questions','câu')}`}</option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 space-y-1 text-xs font-semibold text-slate-600 sm:col-span-2">
                {t('Question format','Dạng câu hỏi')}
                <select value={format} onChange={(event) => setFormat(event.target.value as QuizFormat)} className="mt-1 block min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800">
                  {(Object.keys(FORMAT_LABELS) as QuizFormat[]).map((value) => {
                    const unavailable = !speechAvailable && needsSpeech(value);
                    return (
                      <option key={value} value={value} disabled={unavailable}>{t(FORMAT_LABELS[value], formatLabels[value])}{unavailable ? t(' — no voice on this device',' — thiết bị không có giọng đọc') : ''}</option>
                    );
                  })}
                </select>
              </label>
            </div>

            {format === 'mixed' && (
              <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                {ui("Mixed picks the format by how well you know each word: new words get multiple choice")}{speechAvailable ? " " + ui("or listening") : ''}{ui(", words in progress get reverse, fill-in-the-blank")}{speechAvailable ? " " + ui("or dictation") : ''}{ui(", and words you review at a week or more must be typed (from the meaning or into a blank).")}
              </p>
            )}

            {source === 'weak' && (
              <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                {ui("Weak words are ones you forgot in flashcards in the last 60 days (each Good since then forgives one slip), got wrong in a quiz and have not yet recovered, or that have a low ease score. If you have fewer than the number requested, the quiz is shorter.")}
              </p>
            )}

            {folders.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {ui("Topics")} {selectedFolderIds.length > 0 ? ui("({0} selected, subfolders included)", selectedFolderIds.length) : ui("(whole library)")}
                </p>
                <FolderPicker folders={folders} selectedIds={selectedFolderIds} onToggle={toggleFolder} countFor={countFor} />
                {selectedFolderIds.length > 0 && (
                  <button type="button" onClick={() => setSelectedFolderIds([])} className="mt-2 text-xs font-semibold text-slate-500 hover:text-slate-800">{t('Clear selection','Bỏ chọn')}</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {recent.length > 0 && (
        <div className="border-t border-slate-100 pt-4">
          {performance.length > 0 && (
            <details className="mb-4 rounded-xl border border-slate-200 px-4 text-sm">
              <summary className="min-h-11 cursor-pointer py-3 font-semibold text-slate-800">{ui("Recall by question type")}</summary>
              <p className="mb-3 text-xs text-slate-600">{ui("Based on available data from your last")} {recent.length} {recent.length === 1 ? ui("quiz") : ui("quizzes")}{ui(". Unaided accuracy excludes hints and flagged questions.")}</p>
              {modes.filter(mode => Object.hasOwn(TYPE_LABELS, mode)).map(mode => {
                const group = performance.filter(a => a.mode === mode && !a.flagged);
                const independent = group.filter(a => !a.hinted);
                return (
                  <div key={mode} className="mb-3 flex flex-wrap justify-between gap-1 text-sm">
                    <span className="font-semibold">{ui(TYPE_LABELS[mode as QuizQuestionType])}</span>
                    <span>{independent.length ? independent.filter(a => a.correct).length + '/' + independent.length : '—'} {ui("unaided ·")} {group.length - independent.length} {ui("with hints")}</span>
                  </div>
                );
              })}
              {flagged.size > 0 && <p className="text-xs font-semibold text-amber-800">{ui("Flagged words to check in your library")}</p>}
              {flagged.size > 0 && vocabularies.filter(word => flagged.has(word.id)).map(word => (
                <Link className="inline-flex min-h-11 items-center pr-4 font-semibold text-blue-700 underline" key={word.id}
                  href={'/library?q=' + encodeURIComponent(word.word)}>{word.word}</Link>
              ))}
            </details>
          )}
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500"><History className="h-3.5 w-3.5" /> {t('Recent results','Kết quả gần đây')}</p>
          <ul className="space-y-1.5">
            {recent.map((result) => (
              <li key={result.id} className="flex items-center gap-3 text-xs text-slate-600">
                <span className="w-24 shrink-0">{new Date(result.createdAt).toLocaleDateString()}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <span className={`block h-2 rounded-full ${result.scorePercent >= 80 ? 'bg-emerald-500' : result.scorePercent >= 60 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${result.scorePercent}%` }} />
                </span>
                <span className="w-24 shrink-0 text-right font-semibold text-slate-800">{result.scorePercent}% · {result.correctCount}/{result.totalQuestions}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
