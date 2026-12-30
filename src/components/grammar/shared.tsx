'use client';
import { useLabel } from '@/components/Appearance';
import { useCallback, useEffect, useState } from 'react';
import { grammar, grammarEnabled, errorText } from '@/lib/grammar/api';
import type { Catalog } from '@/lib/grammar/model';
export const field =
  'block mt-1 w-full min-w-0 min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal text-slate-900';
export const panel = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6';
export const link = 'inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-blue-700 hover:underline';
export const practice = '/quiz?subject=grammar';
export const upload = '/import?subject=grammar';
export const empty: Catalog = {
  user: '',
  today: '',
  publisher: false,
  plan: { subject: 'vocabulary', goal: 5, readings: [] },
  items: [],
  sets: [],
  history: [],
  todayCount: 0,
  active: null,
};
export function useGrammar() {
  const [data, setData] = useState<Catalog>(empty);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(grammarEnabled);
  const refresh = useCallback(async () => {
    if (!grammarEnabled) return;
    try {
      setData(await grammar('catalog'));
      setError('');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { data, loading, error, refresh };
}
export function Notice({ message }: { message: string }) {
  const translate = useLabel();
  return message ? (
    <p role="alert" className="my-3 break-words rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
      {translate(message)}
    </p>
  ) : null;
}
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState('');
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setWarning('');
    try {
      await task();
    } catch (e) {
      setWarning(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, warning, run };
}
