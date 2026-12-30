'use client';

import { useMessage } from '@/components/Appearance';
import { useLabel } from '@/components/Appearance';
import React, { useEffect, useMemo, useState } from 'react';
import { useText } from '@/components/Appearance';
import { StorageService } from '@/lib/storage';
import { profilesFor, HISTORY_LIMIT } from '@/lib/adaptive';
import { WordSkills } from './WordSkills';
import Link from 'next/link';
import {
  Search,
  Filter,
  Edit,
  Trash2,
  Volume2,
  CheckCircle,
  Clock,
  Sparkles,
  Download,
  X,
  FolderOpen,
  Plus,
} from 'lucide-react';
import { getFolderScopeIds } from '@/lib/folderScope';
import { matchesLibraryWord } from '@/lib/librarySearch';
import { looseKey } from '@/lib/normalizeWord';
import { DashboardWord, Folder, VocabStatus } from '@/types';
import { speak } from '@/lib/speech';

interface VocabTableProps {
  vocabularies: DashboardWord[];
  folders: Folder[];
  selectedFolderId?: string | null;
  onClearFolder: () => void;
  /** Search text pushed in from outside, e.g. the header search. */
  externalSearch?: string;
  onMoved: (ids: string[], folder: string) => void;
  onAddWord: () => void;
  onEditWord: (vocab: DashboardWord) => void;
  onDeleteWord: (id: string) => void;
}

const statusLabels: Record<VocabStatus, string> = {
  new: 'New',
  learning: 'Learning',
  mastered: 'Mastered',
};

const PAGE_SIZE = 50;

function formatDue(vocab: DashboardWord): string {
  // A new word's review date is just its creation time; it is not "due" until it has been studied.
  if (vocab.status === 'new') return 'Not studied yet';
  // A paused leech keeps its date but is never due until it is resumed from Weak Words.
  if (vocab.suspendedAt) return 'Paused';
  const days = Math.ceil((new Date(vocab.nextReviewAt).getTime() - Date.now()) / 86_400_000);
  if (days <= 0) return 'Due now';
  return days === 1 ? 'Review in 1 day' : `Review in ${days} days`;
}

export function VocabTable({
  vocabularies,
  folders,
  selectedFolderId,
  onClearFolder,
  externalSearch = '',
  onMoved,
  onAddWord,
  onEditWord,
  onDeleteWord,
}: VocabTableProps) {
  const ui = useMessage();
  const translate = useLabel();
  const t = useText();
  const [picks, setPicks] = useState<string[]>([]);
  const picked = useMemo(() => {
    const selected = new Set(picks);
    return selected.size ? vocabularies.filter(w => selected.has(w.id)) : [];
  }, [picks,vocabularies]);
  const activeIds = picked.filter(w => !w.suspendedAt).map(w => w.id);
  const [folder, setFolder] = useState('');
  const [moving, setMoving] = useState(false);
  const [notice, setNotice] = useState('');
  const [favorites, setFavorites] = useState<string[]>([]);
  const favoriteIds = useMemo(() => new Set(favorites), [favorites]);
  const [favoriteKey, setFavoriteKey] = useState('');
  const [history, setHistory] = useState<ReturnType<typeof profilesFor>>();
  const [selected, setSelected] = useState<DashboardWord>();
  const skillButton = (word: DashboardWord) => <button type="button" onClick={() => setSelected(word)}
    aria-label={ui("Skills for") + " " + word.word} className="min-h-11 px-2 text-xs font-semibold text-blue-700 hover:underline">{translate("Skills")}</button>;
  const [searchQuery, setSearchQuery] = useState(externalSearch);
  useEffect(() => setSearchQuery(externalSearch), [externalSearch]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  useEffect(() => {
    let active = true;
    StorageService.currentUserId().then(id => {
      if (!active) return;
      const key = 'linguadesk.favorites.' + id;
      const ids = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(ids)) setFavorites(ids.filter(v => typeof v === 'string'));
      setFavoriteKey(key);
    }).catch(() => { if (active) setNotice(ui("Favorites unavailable")); });
    return () => { active = false; };
  }, [ui]);
  const needsHistory = ['listening','spelling','recall','forgotten'].includes(statusFilter);
  useEffect(() => {
    if (!needsHistory || history) return;
    let active = true;
    StorageService.getQuizResults(HISTORY_LIMIT).then(rows => {
      if (active) setHistory(profilesFor(rows));
    }).catch(() => { if (active) setNotice(ui("Could not load recent history.")); });
    return () => { active = false; };
  }, [history, needsHistory, ui]);

  function toggleStar(id: string) {
    const next = favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id];
    try { localStorage.setItem(favoriteKey, JSON.stringify(next)); setFavorites(next); }
    catch { setNotice(ui("Could not save favorites.")); }
  }
  const selectWord = (word: DashboardWord) => <label className="flex min-h-11 min-w-8 items-center justify-center">
    <input type="checkbox" className="h-5 w-5" aria-label={t('Select ', 'Chọn ') + word.word} checked={picks.includes(word.id)}
      disabled={moving || (picks.length >= 40 && !picks.includes(word.id))}
      onChange={e => setPicks(e.target.checked ? [...picks, word.id] : picks.filter(id => id !== word.id))} />
  </label>;
  const star = (word: DashboardWord) => <button type="button" aria-pressed={favorites.includes(word.id)}
    aria-label={t('Favorite ', 'Yêu thích ') + word.word} disabled={!favoriteKey}
    className="min-h-11 min-w-8 text-xl text-amber-700" onClick={() => toggleStar(word.id)}>{favorites.includes(word.id) ? '★' : '☆'}</button>;

  async function moveSelected() {
    if (moving || !folder) return;
    setMoving(true);
    try {
      const ids = await StorageService.moveWords(picked.map(w => w.id), folder);
      onMoved(ids, folder);
      setPicks(picks.filter(id => !ids.includes(id)));
      setNotice(t('Words moved', 'Số từ đã chuyển') + ' · ' + ids.length + '/' + picked.length);
    } catch { setNotice(t('Move failed. Refresh to check your library.', 'Chuyển thất bại. Hãy tải lại thư viện.')); }
    finally { setMoving(false); }
  }
  const folderMap = new Map(folders.map((folder) => [folder.id, folder.name]));
  const folderPaths = new Map<string, string>();
  for (const folder of folders) {
    const ancestors: string[] = [];
    const seen = new Set<string>();
    let current: Folder | undefined = folder;
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      ancestors.unshift(current.name);
      current = current.parentId ? folders.find((candidate) => candidate.id === current?.parentId) : undefined;
    }
    folderPaths.set(folder.id, ancestors.join(' / '));
  }
  const selectedFolderName = selectedFolderId ? folderMap.get(selectedFolderId) : null;
  // Accent-insensitive so "giam nhe" finds "giảm nhẹ".
  const query = looseKey(searchQuery);
  const folderScope = useMemo(
    () => (selectedFolderId ? getFolderScopeIds(folders, selectedFolderId) : null),
    [folders, selectedFolderId],
  );
  const [sortBy, setSortBy] = useState<'newest' | 'az' | 'due'>('newest');
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => vocabularies.filter((vocab) => {
    if (folderScope && (!vocab.folderId || !folderScope.has(vocab.folderId))) return false;
    const profile = history?.get(vocab.id);
    const matchesStatus = statusFilter === 'all' || vocab.status === statusFilter ||
      (statusFilter === 'due' && !vocab.suspendedAt && vocab.status !== 'new' && Date.parse(vocab.nextReviewAt) <= Date.now()) ||
      (statusFilter === 'recent' && Date.parse(vocab.createdAt) >= Date.now() - 7 * 86400000) ||
      (statusFilter === 'favorite' && favoriteIds.has(vocab.id)) ||
      (statusFilter === 'paused' && vocab.suspendedAt) ||
      (statusFilter === 'missing' && !vocab.example?.trim()) ||
      (statusFilter === 'forgotten' && (profile?.recall?.filter(a => a.outcome === 'miss').length ?? 0) >= 2) ||
      ((statusFilter === 'spelling' || statusFilter === 'recall' || statusFilter === 'listening') &&
        profile?.[statusFilter]?.some(a => a.outcome !== 'pass'));
    return matchesStatus && matchesLibraryWord(vocab, query);
  }).sort((a, b) => {
    if (sortBy === 'az') return a.word.localeCompare(b.word);
    if (sortBy === 'due') return new Date(a.nextReviewAt).getTime() - new Date(b.nextReviewAt).getTime();
    return 0; // The query already returns newest first.
  }), [vocabularies, query, statusFilter, folderScope, sortBy, history, favoriteIds]);

  useEffect(() => { setPage(0); }, [selectedFolderId, sortBy, statusFilter, query]);
  useEffect(() => { setPage((current) => Math.min(current, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1))); }, [filtered.length]);

  const hasActiveFilters = Boolean(query || statusFilter !== 'all' || selectedFolderId);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setPage(0);
    onClearFolder();
  };

  const handleSpeak = (text: string) => void speak(text);

  const handleExport = () => {
    const headers = ['Word', 'Vietnamese Meaning', 'Word Type', 'Phonetic', 'Level', 'Example Sentence', 'Folder', 'Status', 'Next Review'];
    const rows = (picked.length ? picked : filtered).map((vocab) => [
      vocab.word,
      vocab.meaning,
      vocab.wordType,
      vocab.phonetic || '',
      vocab.level || '',
      vocab.example || '',
      vocab.folderId ? folderMap.get(vocab.folderId) || '' : '',
      vocab.status,
      vocab.nextReviewAt,
    ]);
    const csvCell = (value: string) => {
      const safeValue = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safeValue.replace(/"/g, '""')}"`;
    };
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `linguadesk-words-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const getStatusBadge = (status: VocabStatus) => {
    const style = {
      new: 'border-blue-200 bg-blue-50 text-blue-700',
      learning: 'border-amber-200 bg-amber-50 text-amber-700',
      mastered: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    }[status];
    const Icon = { new: Sparkles, learning: Clock, mastered: CheckCircle }[status];
    return (
      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${style}`}>
        <Icon className="h-3.5 w-3.5" />{translate(statusLabels[status])}
      </span>
    );
  };

  return (
    <section aria-label={ui("Vocabulary list")} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {selected && <WordSkills word={selected} words={vocabularies} onClose={() => setSelected(undefined)} />}
      <div className="space-y-3 border-b border-slate-200 p-3 sm:p-5">
        <div className="flex items-center gap-2">
          <label className="relative min-w-0 flex-1">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              placeholder={translate("Search vocabulary…")}
              aria-label={translate("Search vocabulary")}
              value={searchQuery}
              onChange={(event) => { setSearchQuery(event.target.value); setPage(0); }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-2 text-base sm:text-sm outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-50"
            />
          </label>
          <button
            type="button"
            onClick={handleExport}
            disabled={!picked.length && !filtered.length}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 min-h-11 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download className="h-4 w-4" /><span className="max-sm:sr-only">{picked.length ? t('Export selected','Xuất từ đã chọn') : translate('Export')}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:flex-wrap">
            <label className="inline-flex min-h-11 min-w-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-semibold focus-within:ring-2 focus-within:ring-blue-500 text-slate-600">
              <Filter className="hidden h-4 w-4 text-slate-400 sm:block" />
              <span className="max-sm:sr-only">{translate("Status")}</span>
              <select
                aria-label={ui("Filter by status")}
                value={statusFilter}
                onChange={(event) => { setStatusFilter(event.target.value); setPage(0); }}
                className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none"
              >
                <option value="all">{translate("All statuses")}</option>
                <option value="new">{translate("New")}</option>
                <option value="learning">{translate("Learning")}</option>
                <option value="mastered">{translate("Mastered")}</option>
                <option value="due">{translate("Due now")}</option>
                <option value="recent">{t('Added in last 7 days','Thêm trong 7 ngày')}</option>
                <option value="favorite">{t('Favorites','Yêu thích')}</option>
                <option value="paused">{t('Paused','Tạm dừng')}</option>
                <option value="missing">{t('Missing example','Thiếu ví dụ')}</option>
                <option value="forgotten">{t('Repeated recall misses','Thường quên')}</option>
                <option value="spelling">{t('Spelling difficulties','Sai chính tả')}</option>
                <option value="recall">{t('Hard to recall','Khó nhớ')}</option>
                <option value="listening">{t('Listening difficulties','Khó nghe')}</option>
              </select>
            </label>
            <label className="inline-flex min-h-11 min-w-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-semibold focus-within:ring-2 focus-within:ring-blue-500 text-slate-600">
              <span className="max-sm:sr-only">{ui("Sort")}</span>
              <select aria-label={ui("Sort words")} value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)} className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none">
                <option value="newest">{translate("Newest")}</option>
                <option value="az">A–Z</option>
                <option value="due">{ui("Review soonest")}</option>
              </select>
            </label>
            {selectedFolderName && (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700">
                <FolderOpen className="h-3.5 w-3.5" />{selectedFolderName}
              </span>
            )}
            {hasActiveFilters && (
              <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                <X className="h-3.5 w-3.5" /> {translate("Clear filters")}
              </button>
            )}
          </div>
          <p aria-live="polite" className="text-xs font-medium text-slate-500">
            {t('Showing','Đang xem')} <span className="font-bold text-slate-800">{filtered.length === 0 ? 0 : page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)}</span> / {filtered.length} {t('matching','phù hợp')} · {vocabularies.length} {t('total','tổng cộng')}
          </p>
        </div>
      </div>

      {notice && <p role="status" className="p-3 text-sm">{notice}</p>}
      {!!picked.length && <div className="flex flex-wrap items-center gap-2 bg-blue-50 p-3 text-sm">
        <strong>{picked.length}/40 {t('selected','đã chọn')}</strong>
        {activeIds.length > 0 && <>
          <Link className="study-primary" href={'/study?start=1&ids=' + activeIds.join(',')}>{t('Learn now','Học ngay')}</Link>
          <Link className="study-secondary" href={'/study?start=1&practice=1&ids=' + activeIds.join(',')}>{t('Practice','Luyện thử')}</Link>
        </>}
        <button className="study-secondary" disabled={moving} onClick={() => setPicks([])}>{t('Clear selection','Bỏ chọn')}</button>
        {!!folders.length && <>
          <select className="min-h-11 max-w-full rounded-xl border px-2" aria-label={t('Move to topic','Chuyển đến chủ đề')} value={folder} disabled={moving} onChange={e => setFolder(e.target.value)}>
            <option value="">{t('Move to topic…','Chuyển đến chủ đề…')}</option>
            {folders.map(f => <option key={f.id} value={f.id}>{folderPaths.get(f.id)}</option>)}
          </select>
          <button disabled={!folder || moving} className="study-secondary" onClick={moveSelected}>{t('Move','Chuyển')}</button>
        </>}
        <p className="w-full text-xs">{t('Practice leaves XP and dates unchanged. Paused words are skipped.', 'Luyện thử giữ nguyên XP và lịch ôn. Bỏ qua từ tạm dừng.')}</p>
      </div>}
      {needsHistory && !history ? <p className="p-4">{notice || t('Loading history…','Đang tải lịch sử…')}</p> : filtered.length === 0 ? (
        <div className="flex flex-col items-center px-5 py-8 sm:py-12 text-center">
          <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <Search className="h-5 w-5" />
          </span>
          <h2 className="text-base font-bold text-slate-900">
            {vocabularies.length === 0 ? ui("Your library is ready for its first words") : translate("No words match these filters")}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-slate-500">
            {vocabularies.length === 0
              ? ui("Add a word or import a vocabulary file to start building your collection.")
              : translate("Try another search or remove a filter to see more results.")}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {vocabularies.length === 0 ? (
              <>
                <button onClick={onAddWord} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"><Plus className="h-4 w-4" /> {ui("Add a word")}</button>
                <Link href="/import" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">{ui("Import a file")}</Link>
              </>
            ) : (
              <button type="button" onClick={clearFilters} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">{translate("Clear filters")}</button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="w-[26%] px-5 py-3">{translate("Word")}</th>
                  <th className="px-5 py-3">{ui("Meaning & example")}</th>
                  <th className="px-5 py-3">{translate("Topic")}</th>
                  <th className="px-5 py-3">{translate("Status")}</th>
                  <th className="px-5 py-3 text-right">{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {visible.map((vocab) => (
                  <tr key={vocab.id} className="transition-colors hover:bg-slate-50/70">
                    <td className="px-5 py-4">
                      <div className="flex items-start gap-2">
                        {selectWord(vocab)}
                        <button onClick={() => handleSpeak(vocab.word)} aria-label={ui("Pronounce {0}", vocab.word)} title={translate("Listen")} className="mt-0.5 rounded-md p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-600"><Volume2 className="h-4 w-4" /></button>
                        <div className="min-w-0">
                          <button className="text-left text-[15px] font-bold leading-snug text-slate-900 hover:underline" onClick={() => setSelected(vocab)}>{vocab.word}</button>
                          {vocab.phonetic && <p className="mt-0.5 break-words font-mono text-[13px] text-slate-600">{vocab.phonetic}</p>}
                          <p className="mt-1 text-[11px] text-slate-500">{ui(vocab.wordType)}{vocab.level ? ` · ${vocab.level}` : ''}</p>
                        </div>
                      </div>
                    </td>
                    <td className="max-w-[420px] px-5 py-4">
                      <p className="font-medium text-slate-800">{vocab.meaning}</p>
                      {vocab.example && <p className="mt-1 line-clamp-2 text-xs italic leading-relaxed text-slate-500">“{vocab.example}”</p>}
                    </td>
                    <td className="px-5 py-4">
                      {vocab.folderId && folderMap.get(vocab.folderId)
                        ? <span title={folderPaths.get(vocab.folderId)} className="inline-flex max-w-[190px] whitespace-normal break-words rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium leading-tight text-slate-600">{folderPaths.get(vocab.folderId)}</span>
                        : <span className="text-xs text-slate-500">{translate("Uncategorized")}</span>}
                    </td>
                    <td className="px-5 py-4">{getStatusBadge(vocab.status)}<p className="mt-1 text-[11px] text-slate-500">{translate(formatDue(vocab))}</p></td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-1.5">
                        {star(vocab)}{skillButton(vocab)}
                        <button onClick={() => onEditWord(vocab)} aria-label={ui("Edit {0}", vocab.word)} title={ui("Edit word")} className="tap-target inline-flex items-center justify-center rounded-lg p-2 text-slate-400 hover:bg-blue-50 hover:text-blue-600"><Edit className="h-4 w-4" /></button>
                        <button onClick={() => onDeleteWord(vocab.id)} aria-label={ui("Delete {0}", vocab.word)} title={ui("Delete word")} className="tap-target inline-flex items-center justify-center rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-slate-100 lg:hidden">
            {visible.map((vocab) => (
              <li key={vocab.id} className="space-y-3 p-4 [overflow-wrap:anywhere]">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-1">
                    {selectWord(vocab)}
                    <button onClick={() => handleSpeak(vocab.word)} aria-label={ui("Pronounce {0}", vocab.word)} className="tap-target -ml-2 -mt-2 inline-flex items-center justify-center rounded-md text-slate-400 hover:bg-blue-50 hover:text-blue-600"><Volume2 className="h-4 w-4" /></button>
                    <div className="min-w-0">
                      <button className="max-w-full break-words text-left text-base font-bold text-slate-900 hover:underline" onClick={() => setSelected(vocab)}>{vocab.word}</button>
                      {vocab.phonetic && <p className="mt-0.5 font-mono text-xs text-slate-500">{vocab.phonetic}</p>}
                      <p className="mt-1 text-xs text-slate-500">{ui(vocab.wordType)}{vocab.level ? ` · ${vocab.level}` : ''}</p>
                    </div>
                  </div>
                  {getStatusBadge(vocab.status)}
                </div>
                <div className="pl-9">
                  <p className="text-sm font-medium leading-relaxed text-slate-800">{vocab.meaning}</p>
                  {vocab.example && <p className="mt-1 text-xs italic leading-relaxed text-slate-500">“{vocab.example}”</p>}
                  <span title={vocab.folderId ? folderPaths.get(vocab.folderId) : translate("Uncategorized")} className="mt-3 inline-block max-w-full whitespace-normal break-words rounded-lg bg-slate-100 px-2.5 py-1 text-xs leading-tight text-slate-600">{vocab.folderId ? folderPaths.get(vocab.folderId) || ui("Uncategorized") : translate("Uncategorized")}</span>
                  {/* Edit sits on the left and Delete alone on the right so a thumb aiming at one cannot land on the other. */}
                  <div className="mt-2 flex items-center justify-between gap-4">
                    <button onClick={() => onEditWord(vocab)} className="tap-target inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-slate-600 hover:bg-blue-50 hover:text-blue-600"><Edit className="h-4 w-4" aria-hidden="true" /> {translate("Edit")}</button>
                    {star(vocab)}{skillButton(vocab)}
                    <button onClick={() => onDeleteWord(vocab.id)} aria-label={ui("Delete {0}", vocab.word)} className="tap-target inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {filtered.length > PAGE_SIZE && <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 sm:px-5">
        <button type="button" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={page === 0} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40">{translate("Previous")}</button>
        <span className="text-xs text-slate-500">{ui("Page")} {page + 1} {ui("of")} {pageCount}</span>
        <button type="button" onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))} disabled={page + 1 >= pageCount} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40">{translate("Next")}</button>
      </div>}
    </section>
  );
}
