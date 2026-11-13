import { readdirSync, readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import type { Vocabulary } from '@/types';

export function makeWord(overrides: Partial<Vocabulary> & { id: string }): Vocabulary {
  return {
    folderId: null,
    word: `word-${overrides.id}`,
    meaning: `meaning ${overrides.id}`,
    wordType: 'noun',
    status: 'learning',
    nextReviewAt: new Date(0).toISOString(),
    intervalDays: 0,
    repetitions: 0,
    easeFactor: 2.5,
    lapses: 0,
    suspendedAt: null,
    productiveSuccesses: 0,
    notes: '',
    collocations: [],
    wordFamily: [],
    synonyms: [],
    createdAt: new Date(0).toISOString(),
    ...overrides,
  };
}

export const DAY_MS = 24 * 60 * 60 * 1000;

export const MIGRATIONS_DIR = 'supabase/migrations/';

/** The storage bucket migration needs Supabase's storage schema, which the in-process Postgres lacks. */
const SKIPPED_MIGRATIONS = new Set(['20261009020000_avatars_bucket.sql']);

/** Every migration file in the order Supabase applies them (the timestamp prefix sorts them). */
export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql') && !SKIPPED_MIGRATIONS.has(file)).sort();
}

export const TEST_USERS = {
  a: '00000000-0000-0000-0000-00000000000a',
  b: '00000000-0000-0000-0000-00000000000b',
  c: '00000000-0000-0000-0000-00000000000c',
} as const;

/**
 * An in-process Postgres (PGlite) with stand-ins for Supabase's auth schema and API roles,
 * with the given migrations applied (all of them by default) and the test users created.
 */
export async function createTestDatabase(options: { migrations?: string[]; users?: string[] } = {}): Promise<PGlite> {
  const { PGlite: Database } = await import('@electric-sql/pglite');
  const db = new Database();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `);
  await applyMigrations(db, options.migrations ?? migrationFiles());
  for (const user of options.users ?? Object.values(TEST_USERS)) {
    await db.exec(`insert into auth.users values ('${user}') on conflict do nothing`);
  }
  return db;
}

export async function applyMigrations(db: PGlite, files: string[]): Promise<void> {
  for (const file of files) {
    try {
      await db.exec(readFileSync(MIGRATIONS_DIR + file, 'utf8'));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }
}

/** Runs SQL as a signed-in user (RLS applies) and returns the rows. */
export function asUser(db: PGlite) {
  return async <T = any>(user: string, sql: string, params: unknown[] = []): Promise<T[]> => {
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false)`);
    try {
      return (await db.query<T>(sql, params)).rows;
    } finally {
      await db.exec('reset role');
    }
  };
}
