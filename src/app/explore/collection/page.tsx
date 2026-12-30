'use client';

import { useMessage } from '@/components/Appearance';
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, BookOpen, Check, Copy, Flag, Layers, Library, RefreshCw, Users } from 'lucide-react';
import { Shell } from '@/components/layout/Shell';
import { Avatar } from '@/components/layout/Avatar';
import { SampleQuiz } from '@/components/explore/SampleQuiz';
import { ReportDialog } from '@/components/explore/ReportDialog';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { CollectionDetail, CollectionWord, ExploreService, collectionLink } from '@/lib/explore';

const PREVIEW_WORDS = 20;
const VISIBILITY_LABEL = { private: 'Private (only you)', unlisted: 'Unlisted (anyone with the link)', public: 'Public' } as const;

type Notice = { tone: 'ok' | 'error'; text: string };

function CollectionView() {
  const ui = useMessage();
  const id = useSearchParams().get('id') || '';
  const [detail, setDetail] = useState<CollectionDetail | null>(null);
  const [words, setWords] = useState<CollectionWord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [joined, setJoined] = useState<{ folderId: string; added: number; skipped: number } | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmUnsubscribe, setConfirmUnsubscribe] = useState(false);

  const load = useCallback(async () => {
    if (!id) {
      setIsLoading(false);
      return;
    }
    try {
      const next = await ExploreService.get(id);
      setDetail(next);
      setWords(next ? await ExploreService.words(id, PREVIEW_WORDS) : []);
    } catch (error) {
      setLoadError(error instanceof Error ? ui(error.message) : ui("Unable to load this collection."));
    } finally {
      setIsLoading(false);
    }
  }, [id, ui]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      await load();
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof Error ? ui(error.message) : ui("Something went wrong. Please try again.") });
    } finally {
      setBusy(false);
    }
  };

  const subscribe = () => run(async () => setJoined(await ExploreService.subscribe(id)));

  const sync = () => run(async () => {
    const { added } = await ExploreService.sync(id);
    setNotice({ tone: 'ok', text: added > 0 ? ui("Added {0} new {1} to your folder.", added, added === 1 ? 'word' : 'words') : ui("You already have every word.") });
  });

  const unsubscribe = () => {
    return run(async () => {
      await ExploreService.unsubscribe(id);
      setJoined(null);
      setNotice({ tone: 'ok', text: ui("You unsubscribed. Your words and progress are kept.") });
      setConfirmUnsubscribe(false);
    });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(collectionLink(window.location.origin, id));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice({ tone: 'error', text: ui("Could not copy the link. Copy it from the address bar instead.") });
    }
  };

  if (isLoading) return <div className="mx-auto h-64 max-w-4xl animate-pulse rounded-2xl bg-slate-200" aria-hidden="true" />;

  if (loadError || !detail) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <p className="text-sm font-semibold text-slate-800">{loadError || ui("This collection is not available")}</p>
        <p className="mt-1 text-xs text-slate-500">{ui("It may have been made private or removed by its author.")}</p>
        <Link href="/explore" className="mt-4 inline-block text-xs font-bold text-blue-600 hover:underline">{ui("Back to Explore")}</Link>
      </div>
    );
  }

  const hasUpdate = detail.isSubscribed && detail.syncedVersion !== null && detail.version > detail.syncedVersion;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/explore" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-blue-700 hover:text-slate-800"><ArrowLeft className="h-3.5 w-3.5" /> {ui("Explore")}</Link>

      <section className="space-y-4 rounded-2xl border border-blue-100 bg-gradient-to-r from-white to-blue-50 p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2">
            <h1 className="break-words text-2xl font-bold leading-tight tracking-tight text-slate-900">{detail.title}</h1>
            <p className="flex items-center gap-2 text-sm text-slate-600">
              <Avatar profile={{ name: detail.authorName, avatarUrl: detail.authorAvatar }} size={24} />
              <span>{ui("by")} <strong className="text-slate-800">{detail.authorName}</strong></span>
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">{ui(detail.level)}</span>
              {detail.tags.map((tag) => <span key={tag} className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-600">#{tag}</span>)}
              <span className="flex items-center gap-1 text-slate-500"><BookOpen className="h-3.5 w-3.5" />{detail.wordCount} {ui("words")}</span>
              <span className="flex items-center gap-1 text-slate-500"><Users className="h-3.5 w-3.5" />{detail.subscriberCount} {detail.subscriberCount === 1 ? ui("subscriber") : ui("subscribers")}</span>
            </div>
          </div>

          <div className="flex shrink-0 flex-col gap-2 sm:w-52">
            {detail.isOwner ? (
              <p className="rounded-xl bg-blue-50 p-3 text-xs text-blue-800">{ui("This is your collection.")} {ui(VISIBILITY_LABEL[detail.visibility])}{ui(". Edit it from the share button on its folder in your library.")}</p>
            ) : detail.isSubscribed ? (
              <>
                <p className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-700"><Check className="h-4 w-4" /> {ui("Subscribed")}</p>
                {hasUpdate && (
                  <button type="button" onClick={() => void sync()} disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60">
                    <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /> {ui("Sync new words")}
                  </button>
                )}
                <button type="button" onClick={() => setConfirmUnsubscribe(true)} disabled={busy} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60">{ui("Unsubscribe")}</button>
              </>
            ) : (
              <button type="button" onClick={() => void subscribe()} disabled={busy} className="rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60">
                {busy ? ui("Adding words…") : ui("Subscribe & start learning")}
              </button>
            )}
            <button type="button" onClick={() => void copyLink()} className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 min-h-11 text-sm font-semibold text-slate-600 hover:bg-blue-100">
              <Copy className="h-3.5 w-3.5" /> {copied ? ui("Link copied") : ui("Copy link")}
            </button>
          </div>
        </div>

        {detail.description && <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{detail.description}</p>}
        {notice && <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`text-sm ${notice.tone === 'error' ? 'text-rose-700' : 'text-emerald-700'}`}>{ui(notice.text)}</p>}
      </section>

      {joined && (
        <section aria-label={ui("Subscribed")} className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
          <h2 className="text-base font-bold text-emerald-900">{ui("You are in!")}</h2>
          <p className="text-sm text-emerald-900">
            {ui("Added")} {joined.added} {joined.added === 1 ? ui("word") : ui("words")} {ui("to a new folder in your library")}
            {joined.skipped > 0 ? " " + ui("({0} you already had {1} skipped)", joined.skipped, joined.skipped === 1 ? 'was' : 'were') : ''}{ui(". They are ready to study as new words.")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href={`/study?folder=${encodeURIComponent(joined.folderId)}`} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"><Layers className="h-4 w-4" /> {ui("Start studying")}</Link>
            <Link href={`/library?folder=${encodeURIComponent(joined.folderId)}`} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"><Library className="h-4 w-4" /> {ui("Open in library")}</Link>
          </div>
        </section>
      )}

      {!!words.length && <SampleQuiz key={id} words={words} />}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 className="text-base font-bold text-slate-900">{ui("Preview")}</h2>
          {words.length > 0 && <span className="text-xs text-slate-500">{ui("First")} {Math.min(words.length, PREVIEW_WORDS)} {ui("of")} {detail.wordCount} {ui("words")}</span>}
        </div>
        {words.length === 0 && <p className="px-6 py-6 text-center text-xs text-slate-500">{ui("No words are available to preview right now.")}</p>}
        <ul className="divide-y divide-slate-100">
          {words.map((word) => (
            <li key={word.position} className="px-6 py-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <span className="text-sm font-bold text-slate-900">{word.word}</span>
                {word.phonetic && <span className="font-mono text-xs text-slate-500">{word.phonetic}</span>}
                <span className="text-[11px] text-slate-400">{ui(word.wordType)}</span>
                <span className="text-sm text-slate-700">{word.meaning}</span>
              </div>
              {word.example && <p className="mt-0.5 text-xs italic text-slate-500">“{word.example}”</p>}
            </li>
          ))}
        </ul>
      </section>

      {!detail.isOwner && (
        <div className="text-center">
          <button type="button" onClick={() => setShowReport(true)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-rose-600"><Flag className="h-3.5 w-3.5" /> {ui("Report this collection")}</button>
        </div>
      )}

      {showReport && (
        <ReportDialog
          collectionId={id}
          onClose={() => setShowReport(false)}
          onReported={() => {
            setShowReport(false);
            setNotice({ tone: 'ok', text: 'Thanks, your report was sent.' });
          }}
        />
      )}
      {confirmUnsubscribe && <ConfirmDialog title={ui("Unsubscribe from this collection?")} message={ui("The words already in your library stay there with your learning progress. You will stop receiving new words when the collection is updated.")} confirmLabel={ui("Unsubscribe")} destructive busy={busy} onConfirm={() => void unsubscribe()} onCancel={() => setConfirmUnsubscribe(false)} />}
    </div>
  );
}

export default function CollectionPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="mx-auto h-64 max-w-4xl animate-pulse rounded-2xl bg-slate-200" aria-hidden="true" />}>
        <CollectionView />
      </Suspense>
    </Shell>
  );
}
