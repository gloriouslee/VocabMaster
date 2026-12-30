'use client';

import { useMessage } from '@/components/Appearance';
import { PageHeader } from '@/components/layout/PageHeader';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Compass, RefreshCw, Search } from 'lucide-react';
import { Shell } from '@/components/layout/Shell';
import { Avatar } from '@/components/layout/Avatar';
import { CollectionCard } from '@/components/explore/CollectionCard';
import {
  COLLECTION_LEVELS,
  CollectionCard as Collection,
  CollectionSort,
  ExploreService,
  MyCollection,
  MySubscription,
} from '@/lib/explore';

type Tab = 'discover' | 'subscribed' | 'mine';

const PAGE_SIZE = 24;
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'discover', label: 'Discover' },
  { id: 'subscribed', label: 'Subscribed' },
  { id: 'mine', label: 'Shared by me' },
];

const VISIBILITY_LABEL = { private: 'Private', unlisted: 'Unlisted (link only)', public: 'Public' } as const;

export default function ExplorePage() {
  const ui = useMessage();
  const [tab, setTab] = useState<Tab>('discover');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState('');
  const [sort, setSort] = useState<CollectionSort>('popular');
  const [items, setItems] = useState<Collection[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subscriptions, setSubscriptions] = useState<MySubscription[] | null>(null);
  const [mine, setMine] = useState<MyCollection[] | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  // Each search gets a number so a slow earlier response can never overwrite a newer one.
  const requestRef = useRef(0);
  const loadFirstPage = useCallback(async () => {
    const request = ++requestRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const page = await ExploreService.list({ search: query, level, sort, limit: PAGE_SIZE });
      if (request !== requestRef.current) return;
      setItems(page);
      setHasMore(page.length === PAGE_SIZE);
    } catch (loadError) {
      if (request !== requestRef.current) return;
      setError(loadError instanceof Error ? ui(loadError.message) : ui("Unable to load collections."));
    } finally {
      if (request === requestRef.current) setIsLoading(false);
    }
  }, [query, level, sort, ui]);

  useEffect(() => {
    if (tab === 'discover') void loadFirstPage();
  }, [tab, loadFirstPage]);

  useEffect(() => {
    if (tab === 'subscribed') {
      setError(null);
      void ExploreService.mySubscriptions().then(setSubscriptions).catch((loadError) => setError(loadError instanceof Error ? ui(loadError.message) : ui("Unable to load your subscriptions.")));
    }
    if (tab === 'mine') {
      setError(null);
      void ExploreService.myCollections().then(setMine).catch((loadError) => setError(loadError instanceof Error ? ui(loadError.message) : ui("Unable to load your collections.")));
    }
  }, [tab, ui]);

  const loadMore = async () => {
    const request = requestRef.current;
    setIsLoading(true);
    try {
      const page = await ExploreService.list({ search: query, level, sort, limit: PAGE_SIZE, offset: items.length });
      if (request !== requestRef.current) return;
      setItems((current) => [...current, ...page]);
      setHasMore(page.length === PAGE_SIZE);
    } catch (loadError) {
      if (request !== requestRef.current) return;
      setError(loadError instanceof Error ? ui(loadError.message) : ui("Unable to load more collections."));
    } finally {
      if (request === requestRef.current) setIsLoading(false);
    }
  };

  const syncOne = async (subscription: MySubscription) => {
    setSyncing(subscription.collectionId);
    setNotice(null);
    setError(null);
    try {
      const { added } = await ExploreService.sync(subscription.collectionId);
      setNotice(added > 0 ? ui("Added {0} new {1} from \"{2}\".", added, added === 1 ? 'word' : 'words', subscription.title) : ui("\"{0}\" is already up to date.", subscription.title));
      setSubscriptions(await ExploreService.mySubscriptions());
    } catch (syncError) {
      setError(syncError instanceof Error ? ui(syncError.message) : ui("Unable to sync this collection."));
    } finally {
      setSyncing(null);
    }
  };

  return (
    <Shell>
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader title={ui("Explore")} icon={Compass} illustrated description={ui("Find collections to study or manage the ones you share.")}>
          <div role="group" aria-label={ui("Explore sections")} className="inline-flex max-w-full items-stretch gap-1 rounded-xl border border-blue-100 bg-white p-1 text-xs font-semibold sm:text-sm">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tab === item.id}
              onClick={() => { setTab(item.id); setNotice(null); }}
              className={`min-h-10 rounded-lg px-2 py-1.5 transition-colors sm:px-4 ${tab === item.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-blue-50'}`}
            >
              {ui(item.label)}
            </button>
          ))}
          </div>
        </PageHeader>

        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{ui(error)}</p>}
        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

        {tab === 'discover' && (
          <>
            <div className="grid grid-cols-2 gap-2 lg:flex lg:gap-3">
              <label className="relative col-span-2 min-w-0 flex-1">
                <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={ui("Search by title, topic or tag…")}
                  aria-label={ui("Search collections")}
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-50"
                />
              </label>
              <select value={level} onChange={(event) => setLevel(event.target.value)} aria-label={ui("Filter by level")} className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700">
                <option value="">{ui("All levels")}</option>
                {COLLECTION_LEVELS.filter((value) => value !== 'All levels').map((value) => <option key={value} value={value}>{ui(value)}</option>)}
              </select>
              <select value={sort} onChange={(event) => setSort(event.target.value as CollectionSort)} aria-label={ui("Sort collections")} className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700">
                <option value="popular">{ui("Most popular")}</option>
                <option value="new">{ui("Newest")}</option>
              </select>
            </div>

            {isLoading && items.length === 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
                {[1, 2, 3].map((value) => <div key={value} className="h-44 animate-pulse rounded-2xl bg-slate-200" />)}
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-5 py-10 shadow-sm text-center">
                <p className="text-sm font-semibold text-slate-700">{query || level ? ui("No collections match your search") : ui("No shared collections yet")}</p>
                <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
                  {query || level ? ui("Try a different word or clear the filters.") : ui("Choose a folder in your library and select Share to publish the first collection.")}
                </p>
                {query || level ? (
                  <button type="button" className="study-secondary mt-4" onClick={() => { setSearch(''); setLevel(''); }}>{ui("Clear filters")}</button>
                ) : <Link href="/library" className="study-primary mt-4">{ui("Open library")}</Link>}
              </div>
            ) : (
              <>
                <div aria-busy={isLoading} className={`grid grid-cols-1 gap-4 transition-opacity sm:grid-cols-2 xl:grid-cols-3 ${isLoading ? 'opacity-50' : ''}`}>
                  {items.map((collection) => <CollectionCard key={collection.id} collection={collection} />)}
                </div>
                {hasMore && (
                  <div className="text-center">
                    <button type="button" onClick={() => void loadMore()} disabled={isLoading} className="rounded-xl border border-slate-200 bg-white px-5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                      {isLoading ? ui("Loading…") : ui("Load more")}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {tab === 'subscribed' && (
          subscriptions === null ? (
            <div className="h-32 animate-pulse rounded-2xl bg-slate-200" aria-hidden="true" />
          ) : subscriptions.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-5 py-10 shadow-sm text-center text-sm text-slate-600">
              {ui("You have not subscribed to any collection yet.")} <button type="button" onClick={() => setTab('discover')} className="font-bold text-blue-600 hover:underline">{ui("Discover some")}</button>
            </div>
          ) : (
            <ul className="space-y-3">
              {subscriptions.map((subscription) => (
                <li key={subscription.collectionId} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <Link href={`/explore/collection?id=${encodeURIComponent(subscription.collectionId)}`} className="block truncate text-sm font-bold text-slate-900 hover:text-blue-700">{subscription.title}</Link>
                    <p className="flex items-center gap-2 text-xs text-slate-500">
                      <Avatar profile={{ name: subscription.authorName, avatarUrl: subscription.authorAvatar }} size={18} />
                      {subscription.authorName} · {subscription.wordCount} {ui("words · synced")} {new Date(subscription.lastSyncedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!subscription.isAvailable && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{ui("No longer shared")}</span>}
                    {subscription.hasUpdate && (
                      <button type="button" onClick={() => void syncOne(subscription)} disabled={syncing === subscription.collectionId} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60">
                        <RefreshCw className={`h-3.5 w-3.5 ${syncing === subscription.collectionId ? 'animate-spin' : ''}`} /> {ui("Sync new words")}
                      </button>
                    )}
                    {subscription.localFolderId && (
                      <Link href={`/library?folder=${encodeURIComponent(subscription.localFolderId)}`} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">{ui("Open in library")}</Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )
        )}

        {tab === 'mine' && (
          mine === null ? (
            <div className="h-32 animate-pulse rounded-2xl bg-slate-200" aria-hidden="true" />
          ) : mine.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-5 py-10 shadow-sm text-center text-sm text-slate-600">
              {ui("You have not shared a folder yet. Open your")} <Link href="/library" className="font-bold text-blue-600 hover:underline">{ui("library")}</Link>{ui(", hover a folder and press the share icon.")}
            </div>
          ) : (
            <ul className="space-y-3">
              {mine.map((collection) => (
                <li key={collection.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <Link href={`/explore/collection?id=${encodeURIComponent(collection.id)}`} className="block truncate text-sm font-bold text-slate-900 hover:text-blue-700">{collection.title}</Link>
                    <p className="text-xs text-slate-500">{ui(VISIBILITY_LABEL[collection.visibility])} · {collection.wordCount} {ui("words ·")} {collection.subscriberCount} {collection.subscriberCount === 1 ? ui("subscriber") : ui("subscribers")}</p>
                  </div>
                  {collection.folderId && (
                    <Link href={`/library?folder=${encodeURIComponent(collection.folderId)}`} className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">{ui("Manage in library")}</Link>
                  )}
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </Shell>
  );
}
