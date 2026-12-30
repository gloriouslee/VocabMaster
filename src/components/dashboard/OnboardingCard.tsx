'use client';

import { useMessage } from '@/components/Appearance';
import React, { useState } from 'react';
import Image from 'next/image';
import { StarterPreview } from '@/components/common/StarterPreview';
import Link from 'next/link';
import { ArrowRight, FileSpreadsheet, PenLine, Compass, Plus, Check } from 'lucide-react';
import { STARTER_PACK, STARTER_PACK_SIZE } from '@/lib/starterPack';

interface OnboardingCardProps {
  /** Adds the starter words; resolves with how many were added. */
  onAddStarterPack: () => Promise<number>;
}

/** Shown to learners with an empty library so the dashboard is not a wall of zeros. */
export function OnboardingCard({ onAddStarterPack }: OnboardingCardProps) {
  const ui = useMessage();
  const [isAdding, setIsAdding] = useState(false);
  const [added, setAdded] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAdd = async () => {
    setIsAdding(true);
    setError(null);
    try {
      setAdded(await onAddStarterPack());
    } catch (addError) {
      setError(addError instanceof Error ? ui(addError.message) : ui("Unable to add the starter words."));
    } finally {
      setIsAdding(false);
    }
  };

  const sources = [
    { href: '/import', icon: FileSpreadsheet, title: ui("Import a file"), detail: ui("Upload an Excel or CSV word list.") },
    { href: '/library', icon: PenLine, title: ui("Add your own words"), detail: ui("Save words and examples in your library.") },
    { href: '/explore', icon: Compass, title: ui("Explore collections"), detail: ui("Browse lists shared by other learners.") },
  ];

  return (
    <section data-drawn aria-label={ui("Get started")} className="space-y-6">
      <div className="relative isolate overflow-hidden rounded-3xl bg-blue-950 p-5 text-white sm:p-8 xl:p-10">
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-blue-950 via-blue-950/90 to-blue-950/20" />
        <Image
          src="/illustrations/desk.svg" alt="" width={560} height={335} unoptimized
          className="absolute right-3 top-4 -z-10 w-[28%] max-w-[98px] sm:right-[3%] sm:top-1/2 sm:w-[32%] sm:max-w-[315px] sm:-translate-y-1/2"
        />
        <div className="sm:w-[63%]">
          <p className="text-sm font-semibold text-blue-200">{ui("IELTS starter pack")}</p>
          <h2 className="mt-2 min-h-12 max-w-[70%] sm:min-h-0 text-2xl font-bold tracking-tight sm:max-w-none lg:text-3xl xl:text-4xl">
            {ui("Start with")} {STARTER_PACK_SIZE} {ui("words")}
          </h2>
          <p className="mt-4 max-w-md text-sm leading-6 text-blue-50 lg:text-base">
            {ui("Learn words across")} {STARTER_PACK.length} {ui("topics with Vietnamese meanings and English examples. We’ll schedule your reviews.")}
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {added !== null ? (
              <Link href="/study" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-blue-900">
                <Check size={17} /> {added} {ui("words added. Start studying")}
              </Link>
            ) : (
              <button
                type="button" onClick={handleAdd} disabled={isAdding}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-blue-900 hover:bg-blue-50 disabled:opacity-60"
              >
                <Plus aria-hidden="true" size={17} /> {isAdding ? ui("Adding…") : ui("Add starter pack")}
              </button>
            )}
            <StarterPreview className="border border-white/40 bg-blue-950/50 px-4 text-white hover:bg-blue-900" />
          </div>
          {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{ui(error)}</p>}
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-lg font-bold text-slate-900">{ui("More ways to build your vocabulary")}</h2>
        <div className="grid gap-3 xl:grid-cols-3">
          {sources.map(({ href, icon: Icon, title, detail }) => (
            <Link key={href} href={href} className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-blue-400">
              <Icon aria-hidden="true" className="h-6 w-6 shrink-0 text-blue-600" />
              <span className="flex-1">
                <span className="block font-semibold text-slate-900">{title}</span>
                <span className="mt-1 block text-sm text-slate-600">{detail}</span>
              </span>
              <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" />
            </Link>
          ))}
        </div>
      </div>
      <div className="space-y-2 text-sm leading-6 text-slate-600">
        <p>{ui("Set your exam date and daily goal in")} <Link href="/settings" className="font-semibold text-blue-700 hover:underline">{ui("Settings")}</Link>.</p>
        <p>{ui("Already have a backup?")} <Link href="/settings#backup-restore" className="font-semibold text-blue-700 hover:underline">{ui("Restore your library")}</Link>.</p>
      </div>
    </section>
  );
}
