'use client';

import { useLabel } from '@/components/Appearance';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { grammarEnabled } from '@/lib/grammar/api';
import { topics } from '@/lib/grammar/catalog';
import { Search } from 'lucide-react';
import { StorageService } from '@/lib/storage';
import { looseKey, matchesLoose } from '@/lib/normalizeWord';
import { DashboardWord } from '@/types';

const MAX_RESULTS = 6;

/** Header search: finds words as you type and opens the library filtered to the choice. Press / or Ctrl+K to focus. */
export function GlobalSearch() {
  const translate = useLabel();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const loadingRef = useRef(false);
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [words, setWords] = useState<DashboardWord[] | null>(null);

  const ensureWords = () => {
    if (words || loadingRef.current) return;
    loadingRef.current = true;
    void StorageService.getDashboardWords()
      .then(setWords)
      .catch(() => setWords([]))
      .finally(() => {
        loadingRef.current = false;
      });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      const isShortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      if (isShortcut || (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey)) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Accent-insensitive so "giam nhe" finds "giảm nhẹ" on keyboards without Vietnamese input.
  const query = looseKey(term);
  const results = useMemo(() => {
    if (!query) return [];
    const grammar = grammarEnabled
      ? topics
          .filter((t) => matchesLoose([t.code, t.english, t.title].join(' '), query))
          .slice(0, 3)
          .map((t) => ({
            id: 'topic-' + t.code,
            word: t.code + ' · ' + t.english,
            meaning: 'Grammar',
            href: '/grammar/' + t.code,
          }))
      : [];
    const vocabulary = (words || [])
      .filter((word) =>
        [word.word, word.meaning, word.phonetic, word.example, word.wordType, word.level].some((field) =>
          matchesLoose(field, query),
        ),
      )
      .sort((a, b) => Number(looseKey(b.word).startsWith(query)) - Number(looseKey(a.word).startsWith(query)))
      .slice(0, MAX_RESULTS - grammar.length)
      .map((w) => ({
        id: w.id,
        word: w.word,
        meaning: w.meaning,
        href: '/library?q=' + encodeURIComponent(w.word),
      }));
    return [...grammar, ...vocabulary];
  }, [query, words]);

  const go = (href: string) => {
    setOpen(false);
    setTerm('');
    inputRef.current?.blur();
    router.push(href);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((value) => Math.max(0, Math.min(value + 1, results.length - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((value) => Math.max(value - 1, 0));
    } else if (event.key === 'Enter' && term.trim()) {
      go(results[active]?.href || '/library?q=' + encodeURIComponent(term.trim()));
    } else if (event.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <div className={'w-full ' + (open ? 'search-open bg-white sm:relative' : 'relative')}>
      {open && <button type="button" aria-label={translate("Close search")} className="absolute right-3 z-10 h-11 w-11 text-xl sm:hidden"
        onMouseDown={e => e.preventDefault()} onClick={() => { setOpen(false); inputRef.current?.blur(); }}>×</button>}
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
      />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open && query.length > 0}
        aria-controls="global-search-results"
        aria-label={grammarEnabled ? translate("Search vocabulary and grammar") : translate("Search vocabulary")}
        aria-activedescendant={open && results[active] ? 'result-' + active : undefined}
        value={term}
        onChange={(event) => {
          setTerm(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => {
          ensureWords();
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => { if (document.activeElement !== inputRef.current) setOpen(false); }, 150)}
        onKeyDown={onKeyDown}
        placeholder={grammarEnabled ? translate("Search words and grammar") : translate("Search words")}
        className="peer w-full rounded-xl border border-slate-200 bg-slate-100/70 py-2 pl-9 pr-4 text-base sm:text-sm text-slate-800 placeholder-slate-500 max-sm:placeholder:text-transparent max-sm:focus:placeholder:text-slate-500 transition-shadow focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      {!term && (
        <span aria-hidden="true" className="pointer-events-none absolute left-9 top-1/2 -translate-y-1/2 text-sm text-slate-600 peer-focus:hidden max-[360px]:hidden sm:hidden">
          {translate("Search")}
        </span>
      )}
      {!term && (
        <kbd
          aria-hidden="true"
          className="hide-on-touch pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 text-xs text-slate-500 sm:block"
        >
          /
        </kbd>
      )}
      {open && query && (
        <ul
          id="global-search-results"
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[60svh] overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl"
        >
          {!words && !results.length ? (
            <li className="px-3 py-2 text-xs text-slate-500">{translate("Searching…")}</li>
          ) : results.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500">No matches for “{term.trim()}”</li>
          ) : (
            results.map((word, index) => (
              <li id={'result-' + index} key={word.id} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => go(word.href)}
                  onMouseEnter={() => setActive(index)}
                  className={`flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm ${index === active ? 'bg-blue-50' : ''}`}
                >
                  <span className="min-w-0 break-words font-semibold text-slate-900">{word.word}</span>
                  <span className="truncate text-xs text-slate-500">{word.meaning}</span>
                </button>
              </li>
            ))
          )}
          {words && results.length > 0 && (
            <li>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go('/library?q=' + encodeURIComponent(term.trim()))}
                className="w-full border-t border-slate-100 px-3 py-2 text-left text-xs font-semibold text-blue-600 hover:bg-slate-50"
              >
                Search vocabulary for “{term.trim()}”
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
