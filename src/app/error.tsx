'use client';

import { useMessage } from '@/components/Appearance';
import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Route-level error boundary. Replaces the Next.js dev overlay / blank production page
 * with a friendly screen that keeps the shell usable and lets the learner retry the render.
 */
export default function ErrorPage({ error, reset }: ErrorPageProps) {
  const ui = useMessage();
  useEffect(() => {
    // Surface the full stack in the console so it can still be debugged; the UI only shows the digest.
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
          <AlertTriangle className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="mt-5 text-xl font-bold text-slate-900">{ui("Something went wrong")}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {ui("This page hit an unexpected error. Your progress is saved on the server, so trying again is safe.")}
        </p>
        {error.digest && (
          <p className="mt-3 text-xs text-slate-400">
            {ui("Error ID:")} <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600">{error.digest}</code>
          </p>
        )}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-md shadow-blue-500/20 transition-colors hover:bg-blue-700"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {ui("Try again")}
          </button>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            {ui("Back to dashboard")}
          </Link>
        </div>
      </div>
    </main>
  );
}
