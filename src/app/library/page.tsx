'use client';

import { useMessage } from '@/components/Appearance';
import { useLabel } from '@/components/Appearance';
import { PageHeader } from '@/components/layout/PageHeader';
import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { BookOpen, Clock3, Plus, Upload } from 'lucide-react';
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
import { DashboardWord, Folder, Vocabulary } from '@/types';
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
  const ui = useMessage();
  const translate = useLabel();
  const [mounted, setMounted] = useState(false);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [vocabularies, setVocabularies] = useState<DashboardWord[]>([]);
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
      StorageService.getDashboardWords(),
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
      setLoadError(error instanceof Error ? ui(error.message) : ui("Unable to load your library."));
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
      setToast({ id: Date.now(), message: added > 0 ? ui("Added {0} new {1}", added, added === 1 ? 'word' : 'words') : ui("Already up to date") });
    } catch (error) {
      setToast({ id: Date.now(), message: error instanceof Error ? ui(error.message) : ui("Unable to sync this collection.") });
    }
  };

  const handleCreateFolder = async (name: string, parentId: string | null) => {
    try {
      await StorageService.saveFolder({ name, parentId });
      await refreshData();
    } catch (error) {
      setToast({ id: Date.now(), message: error instanceof Error ? ui(error.message) : ui("Unable to create folder.") });
    }
  };

  const handleRenameFolder = async (id: string, newName: string) => {
    try {
      await StorageService.renameFolder(id, newName);
      await refreshData();
    } catch (error) {
      setToast({ id: Date.now(), message: error instanceof Error ? ui(error.message) : ui("Unable to rename folder.") });
    }
  };

  const handleDeleteFolder = async (id: string) => {
    const folder = folders.find((item) => item.id === id);
    if (!folder) return;
    const scope = getFolderScopeIds(folders, id);
    const subfolders = scope.size - 1;
    const wordCount = vocabularies.filter((word) => word.folderId && scope.has(word.folderId)).length;
    setFolderDeleteMessage(ui("Delete “{0}”{1}?{2}", folder.name, subfolders > 0 ? ' ' + ui('and its {0} {1}', subfolders, subfolders === 1 ? 'subfolder' : 'subfolders') : '', wordCount > 0 ? '\n\n' + ui('{0} {1} will stay in your library as uncategorized.', wordCount, wordCount === 1 ? 'word' : 'words') : ''));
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
      setToast({ id: Date.now(), message: error instanceof Error ? ui(error.message) : ui("Unable to delete folder.") });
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
        message: ui("Deleted \"{0}\"", word.word),
        actionLabel: restorable ? ui("Undo") : undefined,
        onAction: restorable
          ? async () => {
            try {
              await StorageService.addVocabulary({ ...word });
              await refreshData();
            } catch (error) {
              setToast({ id: Date.now(), message: error instanceof Error ? ui(error.message) : ui("Unable to restore the word.") });
            }
          }
          : undefined,
      });
    } catch (error) {
      setToast({ id: Date.now(), message: error instanceof Error ? ui(error.message) : ui("Unable to delete vocabulary.") });
    }
  };

  const loadWord = async (id: string, action: 'edit' | 'delete') => {
    try {
      const [word] = await StorageService.getWordDetails([id]);
      if (!word) throw new Error(ui("This word is no longer available. Reload your library."));
      if (action === 'edit') {
        setEditingVocab(word);
        setIsModalOpen(true);
      } else if (word.status === 'new') await deleteVocab(word);
      else setWordPendingDelete(word);
    } catch (cause) {
      setToast({ id: Date.now(), message: cause instanceof Error ? ui(cause.message) : ui("Unable to load this word.") });
    }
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
        <div className="space-y-4 lg:space-y-5 animate-pulse">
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
            <span>{ui(loadError)}</span>
            <button type="button" onClick={() => { setMounted(false); void loadLibrary(); }} className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">{ui("Try again")}</button>
          </p>
        )}
        <PageHeader title={translate("Vocabulary library")} icon={BookOpen} illustrated description={translate("Organize your words by topic and choose what to review.")}>
          <button type="button" onClick={() => { setEditingVocab(null); setIsModalOpen(true); }} className="study-primary">
            <Plus size={17} /> {translate("Add word")}
          </button>
          <Link href="/import" className="study-secondary"><Upload size={16} /> {translate("Import")}</Link>
          <Link href={selectedFolderId ? '/study?start=1&folder=' + encodeURIComponent(selectedFolderId) : '/study'} className="study-secondary"><Clock3 size={16} /> {selectedFolderId ? translate("Learn this topic") : translate("Learn & Practice")}</Link>
        </PageHeader>

        {!loadError && vocabularies.length > 0 && (
          <dl aria-label={ui("Library overview")} className="grid grid-cols-4 divide-x divide-slate-100 rounded-2xl border border-slate-200 bg-white py-3 text-center shadow-sm">
            {[
              ['Total', vocabularies.length],
              ['Due', dueCount],
              ['Recognise', mastery.recognise],
              ['Can recall', mastery.canUse],
            ].map(([label, value]) => (
              <div key={label} className="relative flex flex-col-reverse items-center gap-1 lg:flex-row lg:justify-center lg:gap-3">
                <dt className="text-[11px] font-medium text-slate-600 sm:text-sm">
                  {label === 'Due' && dueCount > 0 ? (
                    <>
                      <Link href="/study" aria-label={ui("Review {0} due", dueCount)} className="font-semibold text-blue-700 underline underline-offset-2 after:absolute after:inset-0 sm:hidden">{translate("Review")}</Link>
                      <span className="hidden sm:inline">{translate("Due")}</span>
                    </>
                  ) : translate(String(label))}
                </dt>
                <dd className="text-lg font-bold tabular-nums text-slate-900 sm:text-xl">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        {/* A failed load shows the retry notice above instead of an empty "add your first word" screen. */}
        {!loadError && (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[250px_minmax(0,1fr)]">
          <details className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm xl:hidden">
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">
              {translate("Topics")} <span className="ml-1 font-normal text-slate-500">({folders.length}) · {selectedFolderId ? folders.find((folder) => folder.id === selectedFolderId)?.name || ui("All topics") : translate("All topics")}</span>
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

          <aside className="sticky top-20 hidden xl:block">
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
              onMoved={(ids, folderId) => setVocabularies(words => words.map(w => ids.includes(w.id) ? { ...w, folderId } : w))}
              vocabularies={vocabularies}
              folders={folders}
              selectedFolderId={selectedFolderId}
              onClearFolder={() => setSelectedFolderId(null)}
              externalSearch={externalSearch}
              onAddWord={() => {
                setEditingVocab(null);
                setIsModalOpen(true);
              }}
              onEditWord={vocab => void loadWord(vocab.id, 'edit')}
              onDeleteWord={id => void loadWord(id, 'delete')}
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
        {wordPendingDelete && <ConfirmDialog title={ui("Delete “{0}”?", wordPendingDelete.word)} message={ui("This word has been studied, so its review history and schedule will be removed for good.")} confirmLabel={ui("Delete word")} destructive busy={confirmBusy} onConfirm={() => void confirmDeleteWord()} onCancel={() => setWordPendingDelete(null)} />}
        {folderPendingDelete && <ConfirmDialog title={ui("Delete folder?")} message={folderDeleteMessage} confirmLabel={ui("Delete folder")} destructive busy={confirmBusy} onConfirm={() => void confirmDeleteFolder()} onCancel={() => setFolderPendingDelete(null)} />}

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
