import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabasePublishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

// Read the implicit recovery callback before supabase-js consumes its fragment.
// Supabase can send links to the site root when only the site URL is allowed.
const callback = typeof window === 'undefined' ? null : new URLSearchParams(window.location.hash.slice(1));
export const recoveryLink = callback?.get('type') === 'recovery' || callback?.get('error_code') === 'otp_expired'
  || (typeof window !== 'undefined' && window.location.pathname === '/auth' && new URLSearchParams(window.location.search).has('reset'));

export const supabase = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl, supabasePublishableKey)
  : null;

// Subscribe immediately so a fast callback cannot be missed during hydration.
export const recoveryUser = recoveryLink && supabase ? new Promise<string | null>((resolve) => {
  const { data } = supabase!.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY' && session) resolve(session.user.id);
  });
  void supabase!.auth.getSession().finally(() => {
    // The SDK schedules the recovery event after processing the session.
    window.setTimeout(() => {
      data.subscription.unsubscribe();
      resolve(null);
    }, 1200);
  });
}) : null;

export function clearAuthTokensFromUrl() {
  if (typeof window === 'undefined') return;

  const hashParams = new URLSearchParams(window.location.hash.slice(1));
  if (!hashParams.has('access_token') && !hashParams.has('refresh_token')) return;

  window.history.replaceState(
    window.history.state,
    document.title,
    `${window.location.pathname}${window.location.search}`,
  );
}
