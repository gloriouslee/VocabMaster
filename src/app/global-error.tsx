'use client';

import { vietnameseLabel } from '@/lib/labels';
import { useEffect, useState } from 'react';
// global-error replaces the root layout entirely, so it has to load the global stylesheet itself.
import './globals.css';

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Last-resort boundary for errors thrown by the root layout itself. It must render its own
 * <html>/<body> because nothing above it survives, and it avoids app components or icons
 * that could be the thing that failed.
 */
export default function GlobalError({ error, reset }: GlobalErrorProps) {
  const [vi, setVi] = useState(false);
  const ui = vi ? vietnameseLabel : (label: string) => label;
  useEffect(() => {
    try {
      setVi(JSON.parse(localStorage.getItem('linguadesk.display.v1') || '{}').language === 'vi');
    } catch { /* Storage may be unavailable. */ }
    console.error(error);
  }, [error]);

  return (
    <html lang={vi ? 'vi' : 'en'}>
      <body>
        <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-2xl font-bold text-red-600" aria-hidden="true">
              !
            </div>
            <h1 className="mt-5 text-xl font-bold text-slate-900">{ui("LinguaDesk could not load")}</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {ui("Something broke before the app could start. Your words and review history are safe on the server.")}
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
                className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-md shadow-blue-500/20 transition-colors hover:bg-blue-700"
              >
                {ui("Try again")}
              </button>
              {/* A plain anchor forces a full reload, which is the safest recovery when the layout itself failed. */}
              <a
                href="/"
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                {ui("Reload the app")}
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
