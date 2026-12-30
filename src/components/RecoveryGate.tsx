'use client';

import { useMessage } from '@/components/Appearance';
import React, { useEffect, useState } from 'react';
import { recoveryLink, recoveryUser, supabase } from '@/lib/supabase';

export function RecoveryGate({ children }: { children: React.ReactNode }) {
  const ui = useMessage();
  const [mounted, setMounted] = useState(false);
  const [user, setUser] = useState<string | null>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!recoveryLink) return;
    setMounted(true);
    void Promise.resolve(recoveryUser).then(id => {
      window.history.replaceState(window.history.state, '', '/auth');
      setUser(id);
    });
  }, []);

  if (!mounted) return children;
  // Defer rendering the form until the callback has been verified.
  if (user === undefined) return <main className="p-8 text-center" role="status">{ui("Checking your reset link…")}</main>;

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !supabase || !user) return;
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get('password'));
    if (password !== fields.get('confirm')) return setError(ui("The passwords do not match."));
    setBusy(true);
    setError('');
    try {
      const session = await supabase.auth.getSession();
      if (session.data.session?.user.id !== user) return setUser(null);
      const result = await supabase.auth.updateUser({ password });
      if (result.error) throw result.error;
      setDone(true);
    } catch (cause) {
      setError(cause instanceof Error ? ui(cause.message) : ui("Unable to update your password. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-svh place-items-center bg-slate-50 p-4">
      <section className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-sm font-bold text-blue-700">LinguaDesk</p>
        <h1 className="text-2xl font-bold tracking-tight">{done ? ui("Password updated") : user ? ui("Choose a new password") : ui("This link is invalid or expired")}</h1>
        {done || !user ? (
          <button className="study-primary w-full" onClick={() => window.location.replace(done ? '/' : '/auth')}>
            {done ? ui("Continue learning") : ui("Back to sign in")}
          </button>
        ) : (
          <form className="space-y-4" onSubmit={submit}>
            {['password', 'confirm'].map(name => (
              <label key={name} className="block text-sm font-semibold">
                {name === 'password' ? ui("New password") : ui("Confirm new password")}
                <input type="password" className="mt-2 block h-12 w-full rounded-xl border border-slate-300 px-3 text-base"
                  name={name} autoComplete="new-password" required minLength={6} />
              </label>
            ))}
            {error && <p role="alert" className="text-sm text-rose-700">{ui(error)}</p>}
            <button disabled={busy} className="study-primary w-full">{busy ? ui("Saving…") : ui("Update password")}</button>
          </form>
        )}
      </section>
    </main>
  );
}
