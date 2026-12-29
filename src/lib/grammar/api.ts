import { supabase } from '@/lib/supabase';
import type { Json } from '@/types/database';
import type { Home, Catalog, Feedback, Release, Session } from './model';
export const grammarEnabled = process.env.NEXT_PUBLIC_GRAMMAR_ENABLED !== 'false';
export type RestoreCounts = { new: number; duplicates: number; conflicts: number };
type Replies = {
  home: Home;
  catalog: Catalog;
  editor: Release[];
  import: string;
  publish: string;
  archive: string;
  begin: Session;
  resume: Session;
  discard: boolean;
  answer: Feedback;
  hint: boolean;
  finish: Feedback[];
  plan: boolean;
  read: boolean;
  flag: boolean;
  export: Json;
  preview: RestoreCounts;
  restore: RestoreCounts;
};
export async function grammar<K extends keyof Replies>(op: K, p: object = {}): Promise<Replies[K]> {
  if (!supabase || !grammarEnabled) throw Error('Grammar is not enabled.');
  const { data, error } = await supabase.rpc('grammar_request', {
    op,
    p: p as Json,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  });
  if (
    error ||
    !data ||
    (op === 'home' && !(data as unknown as Home).plan) ||
    (op === 'catalog' && !(data as unknown as Catalog).items)
  )
    throw Error(
      error?.code === 'PGRST202'
        ? 'Grammar sync is unavailable. You can still read the lessons.'
        : error?.message || 'Could not load grammar practice.',
    );
  return data as unknown as Replies[K];
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Could not save. Please try again.');
