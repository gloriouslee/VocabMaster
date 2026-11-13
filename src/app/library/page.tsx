'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { BookOpen, Clock3, CheckCircle2, Eye, Plus, Upload } from 'lucide-react';
import { Shell } from '@/components/layout/Shell';
import { FolderTree } from '@/components/library/FolderTree';
import { VocabTable } from '@/components/library/VocabTable';
import { VocabModal } from '@/components/library/VocabModal';
import { StorageService } from '@/lib/storage';
import { getFolderScopeIds } from '@/lib/folderScope';
import { Toast, ToastMessage } from '@/components/common/Toast';
import { ShareDialog } from '@/components/library/ShareDialog';
import { ExploreService, MyCollection, MySubscription } from '@/lib/explore';
import { normalizeWord } from '@/lib/normalizeWord';
import { countDueReviews } from '@/lib/dailyPlan';
import { masteryCounts } from '@/lib/progress';
import { Folder, Vocabulary } from '@/types';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';

/** Reads ?q= from the URL (set by the header search) and reports it to the page. */
function SearchParamBridge({ onChange, onFolder }: { onChange: (query: string) => void; onFolder: (folderId: string) => void }) {
  const params = useSearchParams();
  const query = params.get('q') || '';
  const folder = params.get('folder') || '';
  useEffect(() => onChange(query), [query, onChange]);
  useEffect(() => { if (folder) onFolder(folder); }, [folder, onFolder]);
  return null;
}

export default function LibraryPage() {
  const [mounted, setMounted] = useState(false);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [vocabularies, setVocabularies] = useState<Vocabulary[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [externalSearch, setExternalSearch] = useState('');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [myCollections, setMyCollections] = useState<MyCollection[]>([]);
  const [subscriptions, setSubscriptions] = useState<MySubscription[]>([]);
  const [sharingFolder, setSharingFolder] = useState<Folder | null>(null);
  const [folderPendingDelete, setFolderPendingDelete] = useState<Folder | null>(null);
  const [folderDeleteMessage, setFolderDeleteMessage] = useState('');
  const [wordPendingDelete, setWordPendingDelete] = useState<Vocabulary | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingVocab, setEditingVocab] = useState<Vocabulary | null>(null);

  // Counts include words in subfolders so a parent folder matches what it shows when selected.
  const folderWordCounts = useMemo(() => {
    const direct = new Map<string, number>();
    for (const word of vocabularies) {
      if (word.folderId) direct.set(word.folderId, (direct.get(word.folderId) || 0) + 1);
    }
    const counts = new Map<string, number>();
    for (const folder of folders) {
      let total = 0;
      for (const id of getFolderScopeIds(folders, folder.id)) total += direct.get(id) || 0;
      counts.set(folder.id, total);
    }
    return counts;
  }, [vocabularies, folders]);
  const dueCount = countDueReviews(vocabularies);
  const mastery = masteryCounts(vocabularies);

  const refreshData = async () => {
    // Sharing is optional: if it is unavailable the library keeps working without it.
    const [nextFolders, nextVocabularies, nextCollections, nextSubscriptions] = await Promise.all([
      StorageService.getFolders(),
      StorageService.getVocabularies(),
      ExploreService.myCollections().catch(() => [] as MyCollection[]),
      ExploreService.mySubscriptions().catch(() => [] as MySubscription[]),
    ]);
    setFolders(nextFolders);
    setVocabularies(nextVocabularies);
    setMyCollections(nextCollections);
    setSubscriptions(nextSubscriptions);
  };

  const loadLibrary = async () => {
    setLoadError(null);
    try {
      await refreshData();
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Unable to load your library.');
    } finally {
      setMounted(true);
    }
  };

  useEffect(() => {
    void loadLibrary();
    // Runs once on mount; loadLibrary reads nothing that changes afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sharedFolders = useMemo(() => {
    const map = new Map<string, MyCollection['visibility']>();
    for (const collection of myCollections) {
      if (collection.folderId && collection.visibility !== 'private') map.set(collection.folderId, collection.visibility);
    }
    return map;
  }, [myCollections]);

  const subscribedFolders = useMemo(() => {
    const map = new Map<string, { collectionId: string; hasUpdate: boolean }>();
    for (const subscription of subscriptions) {
      if (subscription.localFolderId) map.set(subscription.localFolderId, { collectionId: subscription.collectionId, hasUpdate: subscription.hasUpdate });
    }
    return map;
  }, [subscriptions]);

  const shareWordCount = (folderId: string) => {
    const scope = getFolderScopeIds(folders, folderId);
    return new Set(vocabularies.filter((word) => word.folderId && scope.has(word.folderId)).map((word) => normalizeWord(word.word))).size;
  };

  const handleSyncFolder = async (collectionId: string) => {
    try {
      const { added } = await ExploreService.sync(collectionId);
      await refreshData();
      setToast({ id: Date.now(), message: added > 0 ? `Added ${added} new ${added === 1 ? 'word' : 'words'}` : 'Already up to date' });
    } catch (error) {
      setToast({ id: Date.now(), message: error instanceof Error ? error.message : 'Unable to sync this collection.' });
    }
  };

  const handleCreateFolder = async (name: string, parentId: string | null) => {
    try {
      await StorageService.saveFolder({ name, parentId });
      await refreshData();
    } catch (error) {
      setToast({ id: Date.now(), message: error instanceof Error ? error.message : 'Unable to create folder.' });
    }
  };

  const handleRenameFolder = async (id: string, newName: string) => {
    try {
      await StorageService.renameFolder(id, newName);
      await refreshData();
    } catch (error) {
      setToast({ id: Date.now(), message: error instanceof Error ? error.message : 'Unable to rename folder.' });
    }
  };

  const handleDeleteFolder = async (id: string) => {
    const folder = folders.find((item) => item.id === id);
    if (!folder) return;
    const scope = getFolderScopeIds(folders, id);
    const subfolders = scope.size - 1;
    const wordCount = vocabularies.filter((word) => word.folderId && scope.has(word.folderId)).length;
    setFolderDeleteMessage(`Delete “${folder.name}”${subfolders > 0 ? ` and its ${subfolders} ${subfolders === 1 ? 'subfolder' : 'subfolders'}` : ''}?${wordCount > 0 ? `\n\n${wordCount} ${wordCount === 1 ? 'word' : 'words'} will stay in your library as uncategorized.` : ''}`);
    setFolderPendingDelete(folder);
  };

  const confirmDeleteFolder = async () => {
    if (!folderPendingDelete) return;
    setConfirmBusy(true);
    try {
      await StorageService.deleteFolder(folderPendingDelete.id);
      const deletedFolderIds = new Set<string>();
      const collectDescendants = (folderId: string) => {
        deletedFolderIds.add(folderId);
        folders.filter((folder) => folder.parentId === folderId).forEach((child) => collectDescendants(child.id));
      };
      collectDescendants(folderPendingDelete.id);
      if (selectedFolderId && deletedFolderIds.has(selectedFolderId)) setSelectedFolderId(null);
      setFolderPendingDelete(null);
      await refreshData();
    } catch (error) {
      setToast({ id: Date.now(), message: error instanceof Error ? error.message : 'Unable to delete folder.' });
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleSaveVocab = async (vocabData: Partial<Vocabulary>) => {
    try {
      if (editingVocab) {
        await StorageService.updateVocabulary(editingVocab.id, vocabData);
      } else {
        await StorageService.addVocabulary(vocabData as any);
      }
      await refreshData();
    } catch (error) {
      throw error;
    }
  };

  const deleteVocab = async (word: Vocabulary) => {
    try {
      await StorageService.deleteVocabulary(word.id);
      await refreshData();
      // A word that was never studied has nothing to lose, so it can be put back with one tap.
      const restorable = word.status === 'new';
      setToast({
        id: Date.now(),
        message: `Deleted "${word.word}"`,
        actionLabel: restorable ? 'Undo' : undefined,
        onAction: restorable
          ? async () => {
            try {
              await StorageService.addVocabulary({ ...word });
              await refreshData();
            } catch (error) {
              setToast({ id: Date.now(), message: error instanceof Error ? error.message : 'Unable to restore the word.' });
            }
          }
          : undefined,
      });
    } catch (error) {
      setToast({ id: Date.now(), message: error instanceof Error ? error.message : 'Unable to delete vocabulary.' });
    }
  };

  const handleDeleteVocab = (id: string) => {
    const word = vocabularies.find((item) => item.id === id);
    if (!word) return;
    // Studied words carry review history that cannot be brought back, so ask first.
    if (word.status === 'new') void deleteVocab(word);
    else setWordPendingDelete(word);
  };

  const confirmDeleteWord = async () => {
    if (!wordPendingDelete) return;
    setConfirmBusy(true);
    try {
      await deleteVocab(wordPendingDelete);
      setWordPendingDelete(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  if (!mounted) {
    return (
      <Shell>
        <div className="space-y-6 animate-pulse">
          <div className="h-8 bg-slate-200 rounded-xl w-64" />
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            <div className="h-64 bg-slate-200 rounded-2xl" />
            <div className="lg:col-span-3 h-96 bg-slate-200 rounded-2xl" />
          </div>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="space-y-6">
        {loadError && (
          <p role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            <span>{loadError}</span>
            <button type="button" onClick={() => { setMounted(false); void loadLibrary(); }} className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">Try again</button>
          </p>
        )}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600">Your study collection</p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-950">Vocabulary library</h1>
            <p className="mt-1 text-sm text-slate-500">Keep words organized, review due cards, and grow your vocabulary.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/study" className="inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 shadow-sm transition hover:bg-blue-100">
              <Clock3 className="h-4 w-4" /> Review {dueCount} due
            </Link>
            <Link href="/import" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50">
              <Upload className="h-4 w-4" /> Import words
            </Link>
            <button onClick={() => { setEditingVocab(null); setIsModalOpen(true); }} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700">
              <Plus className="h-4 w-4" /> Add word
            </button>
          </div>
        </div>

        <section aria-label="Library overview" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600"><BookOpen className="h-5 w-5" /></span>
            <div><p className="text-xs font-medium text-slate-500">Total words</p><p className="text-xl font-bold text-slate-900">{vocabularies.length}</p></div>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><Clock3 className="h-5 w-5" /></span>
            <div><p className="text-xs font-medium text-slate-500">Due for review</p><p className="text-xl font-bold text-slate-900">{dueCount}</p></div>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" title="Scheduled 21 or more days ahead">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><Eye className="h-5 w-5" /></span>
            <div><p className="text-xs font-medium text-slate-500">Recognise</p><p className="text-xl font-bold text-slate-900">{mastery.recognise}</p></div>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" title="Mastered: recognised and produced from memory at least twice">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><CheckCircle2 className="h-5 w-5" /></span>
            <div><p className="text-xs font-medium text-slate-500">Can use</p><p className="text-xl font-bold text-slate-900">{mastery.canUse}</p></div>
          </div>
        </section>

        {/* A failed load shows the retry notice above instead of an empty "add your first word" screen. */}
        {!loadError && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
          <details className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:hidden">
            <summary className="cursor-pointer list-none text-sm font-semibold text-slate-800">
              Topics <span className="ml-1 font-normal text-slate-500">({folders.length}) · {selectedFolderId ? folders.find((folder) => folder.id === selectedFolderId)?.name || 'All topics' : 'All topics'}</span>
            </summary>
            <div className="pt-3">
              <FolderTree
                folders={folders}
                wordCounts={folderWordCounts}
                totalWords={vocabularies.length}
                selectedFolderId={selectedFolderId}
                onSelectFolder={setSelectedFolderId}
                onCreateFolder={handleCreateFolder}
                onRenameFolder={handleRenameFolder}
                onDeleteFolder={handleDeleteFolder}
                sharedFolders={sharedFolders}
                subscribedFolders={subscribedFolders}
                onShareFolder={setSharingFolder}
                onSyncFolder={(collectionId) => void handleSyncFolder(collectionId)}
              />
            </div>
          </details>

          <aside className="sticky top-5 hidden lg:block">
            <FolderTree
              folders={folders}
              wordCounts={folderWordCounts}
              totalWords={vocabularies.length}
              selectedFolderId={selectedFolderId}
              onSelectFolder={setSelectedFolderId}
              onCreateFolder={handleCreateFolder}
              onRenameFolder={handleRenameFolder}
              onDeleteFolder={handleDeleteFolder}
              sharedFolders={sharedFolders}
              subscribedFolders={subscribedFolders}
              onShareFolder={setSharingFolder}
              onSyncFolder={(collectionId) => void handleSyncFolder(collectionId)}
            />
          </aside>

          <div className="min-w-0">
            <VocabTable
              vocabularies={vocabularies}
              folders={folders}
              selectedFolderId={selectedFolderId}
              onClearFolder={() => setSelectedFolderId(null)}
              externalSearch={externalSearch}
              onAddWord={() => {
                setEditingVocab(null);
                setIsModalOpen(true);
              }}
              onEditWord={(vocab) => {
                setEditingVocab(vocab);
                setIsModalOpen(true);
              }}
              onDeleteWord={handleDeleteVocab}
            />
          </div>
        </div>
        )}

        <Suspense fallback={null}>
          <SearchParamBridge onChange={setExternalSearch} onFolder={setSelectedFolderId} />
        </Suspense>
        <Toast toast={toast} onDismiss={() => setToast(null)} />
        {sharingFolder && (
          <ShareDialog
            folder={sharingFolder}
            wordCount={shareWordCount(sharingFolder.id)}
            existing={myCollections.find((collection) => collection.folderId === sharingFolder.id) ?? null}
            onClose={() => setSharingFolder(null)}
            onChanged={() => void refreshData().catch(() => undefined)}
          />
        )}
        {wordPendingDelete && <ConfirmDialog title={`Delete “${wordPendingDelete.word}”?`} message="This word has been studied, so its review history and schedule will be removed for good." confirmLabel="Delete word" destructive busy={confirmBusy} onConfirm={() => void confirmDeleteWord()} onCancel={() => setWordPendingDelete(null)} />}
        {folderPendingDelete && <ConfirmDialog title="Delete folder?" message={folderDeleteMessage} confirmLabel="Delete folder" destructive busy={confirmBusy} onConfirm={() => void confirmDeleteFolder()} onCancel={() => setFolderPendingDelete(null)} />}

        {/* Add/Edit Modal */}
        <VocabModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onSave={handleSaveVocab}
          folders={folders}
          initialData={editingVocab}
          defaultFolderId={selectedFolderId}
        />
      </div>
    </Shell>
  );
}
