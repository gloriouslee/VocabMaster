'use client';
import { useMessage } from '@/components/Appearance';
import { grammarEnabled } from '@/lib/grammar/api';
import { Subject, Tabs } from '@/components/grammar/Navigation';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Shell } from '@/components/layout/Shell';
import { WeakWords } from '@/components/weak/WeakWords';
import { VocabModal } from '@/components/library/VocabModal';
import { StorageService } from '@/lib/storage';
import { persistSetting } from '@/lib/settings';
import { quizCountFor } from '@/lib/quizBuilder';
import { Folder, MistakeLog, Vocabulary, WeakWordStats } from '@/types';

export default function Page() {
  return <Subject area="weak-words"><VocabularyPage /></Subject>;
}

function VocabularyPage() {
  const ui = useMessage();
  const router = useRouter();
  const [vocabularies, setVocabularies] = useState<Vocabulary[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [mistakes, setMistakes] = useState<MistakeLog[]>([]);
  const [stats, setStats] = useState<Map<string, WeakWordStats>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [editingWord, setEditingWord] = useState<Vocabulary | null>(null);

  const load = useCallback(() => {
    setIsLoading(true);
    setLoadError(null);
    void Promise.all([
      StorageService.getStudyWords(),
      StorageService.getFolders(),
      StorageService.getMistakeLogs(),
      StorageService.getWeakWordStats(),
    ])
      .then(async ([words, nextFolders, logs, weakStats]) => {
        const ids = words.filter(word => word.suspendedAt || weakStats.has(word.id)).map(word => word.id);
        setVocabularies(await StorageService.getWordDetails(ids));
        setFolders(nextFolders);
        setMistakes(logs);
        setStats(weakStats);
      })
      .catch((error) => setLoadError(error instanceof Error ? ui(error.message) : ui("Unable to load your weak words.")))
      .finally(() => setIsLoading(false));
  }, [ui]);

  useEffect(() => {
    load();
  }, [load]);

  // Open the quiz screen with the weak-words source selected, keeping the learner's other quiz choices.
  const handlePracticeQuiz = (wordCount: number) => {
    let format = 'mixed';
    let applyToSchedule = true;
    try {
      const saved = JSON.parse(window.localStorage.getItem('vocabmaster.quizPrefs') || 'null');
      if (saved && typeof saved.applyToSchedule === 'boolean') applyToSchedule = saved.applyToSchedule;
      if (saved && typeof saved.format === 'string') format = saved.format;
    } catch {
      // Unreadable preferences fall back to the default.
    }
    persistSetting('vocabmaster.quizPrefs', JSON.stringify({ count: quizCountFor(wordCount), source: 'weak', format, applyToSchedule }));
    router.push('/quiz?source=weak');
  };

  const handleSaveWord = async (updates: Partial<Vocabulary>) => {
    if (!editingWord) return;
    const saved = await StorageService.updateVocabulary(editingWord.id, updates);
    if (saved) setVocabularies((current) => current.map((word) => (word.id === saved.id ? saved : word)));
  };

  const handleResumeWord = async (word: Vocabulary) => {
    const resumed = await StorageService.setVocabularySuspended(word.id, false);
    setVocabularies((current) => current.map((item) => (item.id === resumed.id ? resumed : item)));
  };

  return (
    <Shell>
      <div className="space-y-6">
        {grammarEnabled && <Tabs area="weak-words" active="vocabulary" />}
          {loadError && (
          <p role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            <span>{ui(loadError)}</span>
            <button type="button" onClick={load} className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">{ui("Try again")}</button>
          </p>
        )}
        {(isLoading || loadError) && <h1 className="sr-only">{ui("Weak words")}</h1>}
        {isLoading ? (
          <div className="mx-auto h-48 max-w-4xl animate-pulse rounded-2xl bg-slate-200" />
        ) : loadError ? null : (
          <WeakWords
            vocabularies={vocabularies}
            folders={folders}
            mistakes={mistakes}
            stats={stats}
            onPracticeQuiz={handlePracticeQuiz}
            onResolveLegacy={(id) => {
              void StorageService.resolveMistakeLog(id).then(load).catch(() => setLoadError('Unable to clear this mistake. Try again.'));
            }}
            onEditWord={setEditingWord}
            onResumeWord={handleResumeWord}
          />
        )}
        {/* The same editor as the library, so a paused word can get a note or a sentence of the learner's own before it is resumed. */}
        <VocabModal
          isOpen={editingWord !== null}
          onClose={() => setEditingWord(null)}
          onSave={handleSaveWord}
          folders={folders}
          initialData={editingWord}
        />
      </div>
    </Shell>
  );
}
