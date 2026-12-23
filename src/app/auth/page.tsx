'use client';

import React, { useEffect, useState } from 'react';
import { StarterPreview } from '@/components/common/StarterPreview';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { GraduationCap, Mail, Lock, User, ArrowRight, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { recoveryLink, clearAuthTokensFromUrl, isSupabaseConfigured, supabase } from '@/lib/supabase';
import { safeNextPath } from '@/lib/authRedirect';

/** Where the shell asked us to send the learner after signing in (`?next=`), defaulting to the dashboard. */
function nextFromUrl(): string {
  return safeNextPath(new URLSearchParams(window.location.search).get('next'));
}

export default function AuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [forgot, setForgot] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [editingPassword, setEditingPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    if (!supabase || recoveryLink) return;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        clearAuthTokensFromUrl();
        router.replace(nextFromUrl());
      }
    });
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        clearAuthTokensFromUrl();
        router.replace(nextFromUrl());
      }
    });
    return () => listener.subscription.unsubscribe();
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setIsError(false);
    if (!supabase) {
      setIsError(true);
      setMessage('Supabase is not configured. Add the project URL and publishable key to .env.local.');
      return;
    }
    setIsLoading(true);
    try {
      if (forgot) {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin + '/auth?reset=1',
        });
        if (error) throw error;
        setMessage('If you have an account, check your email for a password reset link.');
        return;
      }
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace(nextFromUrl());
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: name.trim() } },
      });
      if (error) throw error;
      if (data.session) {
        router.replace(nextFromUrl());
      } else {
        setMessage('Check your email for the confirmation link, then sign in.');
      }
    } catch (error) {
      setIsError(true);
      setMessage(error instanceof Error ? error.message : 'Authentication failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setMessage(null);
    setIsError(false);
    if (!supabase) {
      setIsError(true);
      setMessage('Supabase is not configured. Add the project URL and publishable key to .env.local.');
      return;
    }
    setIsLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      // Keep the return destination through the Google round trip.
      options: { redirectTo: `${window.location.origin}/auth${window.location.search}` },
    });
    if (error) {
      setIsLoading(false);
      setIsError(true);
      setMessage(error.message);
    }
  };

  const signingIn = mode === 'signin';
  const inputStyle = 'h-[50px] w-full rounded-xl border border-slate-300 bg-white pl-11 text-base text-slate-900 placeholder:text-slate-500 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100';
  const iconStyle = 'pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500';

  return (
    <main data-drawn className="grid min-h-svh bg-white lg:grid-cols-2 max-lg:grid-rows-[auto_1fr]">
      <section
        aria-label="VocabMaster"
        className="relative isolate flex h-[clamp(120px,20svh,180px)] items-center overflow-hidden bg-blue-950 bg-[url('/illustrations/night.svg')] bg-[length:100%_225%] bg-[center_80%] px-[6%] text-white lg:h-full lg:min-h-[660px] lg:bg-[length:100%_100%]"
      >
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-blue-950 via-blue-950/60 to-transparent lg:hidden" />
        <div className="flex flex-col gap-3 lg:contents">
          <div className="flex items-center gap-2.5 text-xl font-bold tracking-tight max-[360px]:text-base lg:absolute lg:left-[7%] lg:top-[5%] lg:text-2xl">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-blue-600 shadow-sm ring-1 ring-inset ring-white/20 lg:h-11 lg:w-11">
              <GraduationCap aria-hidden="true" className="h-6 w-6 lg:h-7 lg:w-7" />
            </span>
            VocabMaster
          </div>
          <div className="lg:absolute lg:inset-x-0 lg:top-[18%] lg:portrait:top-[24%] lg:text-center">
            <div className="mb-[clamp(1rem,4svh,2.75rem)] hidden px-6 lg:block">
              <h2 className="text-[clamp(2.5rem,min(4.15vw,6.5svh),5rem)] font-bold leading-[1.09] tracking-[-0.03em]">
                Learn a little.<br />
                <span className="text-blue-200">Remember more.</span>
              </h2>
              <p className="mx-auto mt-4 text-[clamp(1rem,1.25vw,1.25rem)] leading-relaxed text-blue-100">
                Daily IELTS flashcards with spaced reviews.
              </p>
            </div>
            <StarterPreview className="border border-white/35 bg-white/10 px-4 text-white transition-colors hover:bg-white/20 max-[360px]:px-2" />
          </div>
        </div>
        <svg aria-hidden="true" viewBox="0 0 84 84" className="absolute right-[10%] top-[9%] hidden w-[10%] max-w-24 -rotate-12 drop-shadow-[0_0_22px_#fff2b66b] lg:block">
          <defs>
            <linearGradient id="moon" x2=".7" y2="1">
              <stop stopColor="#fffce0"/><stop offset=".6" stopColor="#ffeb98"/><stop offset="1" stopColor="#ffc766"/>
            </linearGradient>
          </defs>
          <path d="M39 5A37 37 0 1 0 78 52A34 34 0 0 1 39 5" fill="url(#moon)" />
        </svg>
        <Image
          priority unoptimized
          src={editingPassword || showPassword ? '/illustrations/reader.svg#shut' : '/illustrations/reader.svg'}
          alt="A blue owl reading by moonlight"
          width={520} height={450}
          className="absolute bottom-[4%] right-[3%] w-[min(41%,21svh)] max-w-[182px] lg:bottom-[7%] lg:portrait:bottom-[16%] lg:right-1/2 lg:w-[min(75%,49svh)] lg:max-w-[620px] lg:translate-x-1/2"
        />
      </section>

      <section className="flex items-center justify-center px-6 py-7 sm:px-10 lg:py-12">
        <div className="w-full max-w-[400px] space-y-5 lg:space-y-6">
          <header className="pb-1">
            <h1 className="text-3xl font-bold tracking-[-0.04em] text-slate-900 sm:text-4xl">
              {forgot ? 'Reset your password' : signingIn ? 'Welcome back' : 'Create your account'}
            </h1>
            <p className="mt-2 text-base text-slate-600">
              {forgot ? 'Enter your email to receive a reset link.' : signingIn ? 'Sign in to continue learning.' : 'Save your words and track your progress.'}
            </p>
          </header>

          {message && (
            <div role={isError ? 'alert' : 'status'} className={`flex items-center gap-2 rounded-xl p-3 text-sm ${isError ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800'}`}>
              {!isError && <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />}
              {message}
            </div>
          )}

          {!forgot && <>
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={isLoading || !isSupabaseConfigured}
            className="flex min-h-[50px] w-full items-center justify-center gap-3 rounded-xl border border-slate-300 text-[15px] font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.29v3.15C3.26 21.3 7.37 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.29C.47 8.21 0 10.05 0 12s.47 3.79 1.29 5.42l3.99-3.15z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.58l3.99 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
              />
            </svg>
            Continue with Google
          </button>

          <div className="flex items-center gap-4 text-sm text-slate-500 before:h-px before:flex-1 before:bg-slate-200 after:h-px after:flex-1 after:bg-slate-200">
            or use email
          </div>
          </>}

          <form onSubmit={handleSubmit} className="space-y-4 text-sm font-semibold text-slate-800 lg:space-y-5">
            {!signingIn && (
              <div>
                <label htmlFor="auth-name">Full name</label>
                <div className="relative mt-2 font-normal">
                  <User aria-hidden="true" className={iconStyle} />
                  <input
                    id="auth-name" type="text" autoComplete="name" required
                    placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)}
                    className={`${inputStyle} pr-4`}
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email">Email address</label>
              <div className="relative mt-2 font-normal">
                <Mail aria-hidden="true" className={iconStyle} />
                <input
                  id="auth-email" type="email" autoComplete="email" required
                  placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)}
                  className={`${inputStyle} pr-4`}
                />
              </div>
            </div>

            {!forgot && <div>
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password">Password</label>
                {signingIn && <button type="button" className="min-h-11 text-blue-700 hover:underline" disabled={isLoading}
                  onClick={() => { setForgot(true); setMessage(null); setPassword(''); setShowPassword(false); }}>
                  Forgot password?
                </button>}
              </div>
              <div className="relative mt-2 font-normal">
                <Lock aria-hidden="true" className={iconStyle} />
                <input
                  id="auth-password" type={showPassword ? 'text' : 'password'}
                  autoComplete={signingIn ? 'current-password' : 'new-password'}
                  minLength={signingIn ? undefined : 6} required
                  placeholder={signingIn ? 'Enter your password' : 'At least 6 characters'}
                  value={password} onChange={(e) => setPassword(e.target.value)}
                  onFocus={() => setEditingPassword(true)} onBlur={() => setEditingPassword(false)}
                  className={`${inputStyle} pr-12`}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword(!showPassword)}
                  className="tap-target absolute right-1 top-1/2 grid -translate-y-1/2 place-items-center rounded-lg text-slate-500 hover:text-blue-700"
                >
                  {showPassword ? <EyeOff aria-hidden="true" size={19} /> : <Eye aria-hidden="true" size={19} />}
                </button>
              </div>
            </div>}

            <div className="pt-1">
              <button
                type="submit" disabled={isLoading}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-base font-semibold text-white shadow-md shadow-blue-500/20 transition-colors hover:bg-blue-700 disabled:opacity-60"
              >
                {isLoading ? 'Processing…' : forgot ? 'Send reset link' : signingIn ? 'Sign in' : 'Create account'}
                <ArrowRight aria-hidden="true" size={18} />
              </button>
            </div>
          </form>

          <p className="text-center text-sm text-slate-600">
            {forgot ? '' : signingIn ? 'Don’t have an account?' : 'Already have an account?'}{' '}
            <button
              type="button" disabled={isLoading}
              onClick={() => {
                setMode(forgot || !signingIn ? 'signin' : 'signup');
                setForgot(false);
                setShowPassword(false);
                setPassword('');
                setMessage(null);
              }}
              className="min-h-11 font-semibold text-blue-700 hover:underline"
            >
              {forgot ? 'Back to sign in' : signingIn ? 'Sign up for free' : 'Sign in'}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}
