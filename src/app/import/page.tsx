'use client';
import Link from 'next/link';
import { useMessage, useText } from '@/components/Appearance';
import { grammarEnabled } from '@/lib/grammar/api';
import { Subject, Tabs } from '@/components/grammar/Navigation';

import { PageHeader } from '@/components/layout/PageHeader';
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock3, FileSpreadsheet, Loader2, Trash2 } from 'lucide-react';
import { Shell } from '@/components/layout/Shell';
import { ImportWizard, ConfirmImportPayload } from '@/components/import/ImportWizard';
import { StorageService } from '@/lib/storage';
import { createFolderResolver } from '@/lib/excelCsvParser';
import { DEFAULT_LEVEL } from '@/lib/vocabDefaults';
import { Folder, PlannedImportFolder, Vocabulary, VocabularyImportBatch } from '@/types';

export default function Page() {
  return <Subject area="import"><VocabularyPage /></Subject>;
}

function VocabularyPage() {
  const ui = useMessage();
  const t = useText();
  const [lastBatch, setLastBatch] = useState<string>();
  const [existingVocabularies, setExistingVocabularies] = useState<Vocabulary[]>([]);
  const recent = lastBatch ? existingVocabularies.filter(w => w.importBatchId === lastBatch && !w.suspendedAt).slice(0,5) : [];
  const [folders, setFolders] = useState<Folder[]>([]);
  const [batches, setBatches] = useState<VocabularyImportBatch[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [deletingBatchId, setDeletingBatchId] = useState<string | null>(null);
  const [batchPendingDelete, setBatchPendingDelete] = useState<VocabularyImportBatch | null>(null);

  const refreshHistory = useCallback(async () => {
    setBatches(await StorageService.getVocabularyImportBatches());
  }, []);

  useEffect(() => {
    void Promise.all([StorageService.getVocabularies(), StorageService.getFolders(), StorageService.getVocabularyImportBatches()])
      .then(([words, nextFolders, nextBatches]) => {
        setExistingVocabularies(words);
        setFolders(nextFolders);
        setBatches(nextBatches);
      })
      .catch((error) => setLoadError(error instanceof Error ? ui(error.message) : ui("Unable to load import data.")))
      .finally(() => setLoading(false));
  }, [ui]);

  const handleConfirmImport = async (payload: ConfirmImportPayload) => {
    const { records, targetFolderId, newFolderName, useFileFolders, sourceFileName } = payload;
    let finalFolderId = targetFolderId;
    const plannedFolders: PlannedImportFolder[] = [];

    if (newFolderName) {
      finalFolderId = crypto.randomUUID();
      plannedFolders.push({ id: finalFolderId, name: newFolderName, parentId: null });
    }

    // "Environment / Climate" in the folder column reuses or creates each level of the path.
    const resolver = createFolderResolver(folders);

    const toInsert = [];
    for (const record of records) {
      let assignedFolderId = finalFolderId;
      if (useFileFolders && record.folderName?.trim()) {
        assignedFolderId = resolver.resolve(record.folderName) ?? finalFolderId;
      }
      toInsert.push({
        word: record.word,
        meaning: record.meaning,
        wordType: record.wordType as any,
        phonetic: record.phonetic,
        level: record.level || DEFAULT_LEVEL,
        example: record.example,
        collocations: record.collocations,
        wordFamily: record.wordFamily,
        synonyms: record.synonyms,
        notes: record.notes,
        folderId: assignedFolderId,
      });
    }

    // Folders are created in array order, so the target folder goes first and planned parents precede their children.
    const batch = await StorageService.createVocabularyImportBatch(sourceFileName, toInsert, [...plannedFolders, ...resolver.created]);
    setLastBatch(batch.id);
    setBatches((current) => [batch, ...current]);
    setNotice(ui("Imported {0} words from “{1}”. You can remove this batch from the history below.", batch.wordCount, batch.fileName));
    try {
      const [words, refreshed] = await Promise.all([StorageService.getVocabularies(), StorageService.getFolders()]);
      setExistingVocabularies(words);
      setFolders(refreshed);
    } catch {
      setLoadError(t('Import saved. Reload before importing again to refresh duplicate checks.',
        'Đã lưu danh sách. Tải lại trang trước khi nhập tiếp để cập nhật kiểm tra trùng lặp.'));
    }
  };

  const handleDeleteBatch = async (batch: VocabularyImportBatch) => {
    setBatchPendingDelete(null);
    setDeletingBatchId(batch.id);
    setHistoryError(null);
    setNotice(null);
    try {
      const result = await StorageService.deleteVocabularyImportBatch(batch.id);
      await refreshHistory();
      setExistingVocabularies(await StorageService.getVocabularies());
      setFolders(await StorageService.getFolders());
      setNotice(ui("Removed {0} untouched words and {1} empty import-created folders{2}.", result.wordsDeleted, result.foldersDeleted, result.wordsPreserved ? ui('; kept {0} edited or studied words', result.wordsPreserved) : ''));
    } catch (error) {
      setHistoryError(error instanceof Error ? ui(error.message) : ui("Unable to delete this import batch."));
    } finally {
      setDeletingBatchId(null);
    }
  };

  return (
    <Shell>
      <div className="mx-auto max-w-5xl space-y-5">
        {grammarEnabled && <Tabs area="import" active="vocabulary" />}
          <PageHeader title={ui("Import words")} icon={FileSpreadsheet} illustrated
          description={ui("Upload a file or paste a list. Check the words before adding them to your library.")} />
        {loadError && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{ui(loadError)}</p>}
        {notice && <p role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" />{notice}</p>}
        {!!recent.length && <div className="flex flex-wrap gap-3">
          <Link className="study-primary" href={'/study?start=1&ids=' + recent.map(w => w.id).join(',')}>
            {t('Learn now','Học ngay')} · {recent.length}
          </Link>
          <Link className="study-secondary" href="/library">{t('Improve word data','Bổ sung học liệu')}</Link>
        </div>}
        {!loadError && <ImportWizard existingVocabularies={existingVocabularies} folders={folders} onConfirmImport={handleConfirmImport} />}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2"><Clock3 className="w-5 h-5 text-blue-600" />{ui("Import history")}</h2>
            <p className="mt-1 text-sm text-slate-500">{ui("Review previous imports and remove all words from a mistaken batch.")}</p>
          </div>
          {historyError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{ui(historyError)}</p>}
          {loading ? <div className="flex items-center gap-2 py-4 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" />{ui("Loading import history…")}</div> : batches.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">{ui("No imported batches yet. Successful imports will appear here.")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {batches.map((batch) => (
                <li key={batch.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-slate-900">{batch.fileName}</p>
                    <p className="mt-1 text-xs text-slate-500">{batch.wordCount} {ui("words ·")} {new Date(batch.createdAt).toLocaleString()}</p>
                    {batch.deletedAt && <p className="mt-1 text-xs font-medium text-slate-400">{ui("Batch deleted")}</p>}
                  </div>
                  {!batch.deletedAt && <button type="button" onClick={() => setBatchPendingDelete(batch)} disabled={deletingBatchId !== null} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                    {deletingBatchId === batch.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}{ui("Delete batch")}
                  </button>}
                </li>
              ))}
            </ul>
          )}
        </section>
        {batchPendingDelete && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="delete-import-title">
            <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
              <div>
                <h2 id="delete-import-title" className="text-base font-bold text-slate-900">{ui("Remove import batch?")}</h2>
                <p className="mt-2 text-sm text-slate-600">“{batchPendingDelete.fileName}{ui("” has")} {batchPendingDelete.wordCount} {ui("imported words. Untouched words will be removed. Words you have studied or edited will stay in your library, and existing folders are kept.")}</p>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setBatchPendingDelete(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700">{ui("Cancel")}</button>
                <button type="button" onClick={() => void handleDeleteBatch(batchPendingDelete)} className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-bold text-white hover:bg-rose-700">{ui("Remove untouched words")}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
