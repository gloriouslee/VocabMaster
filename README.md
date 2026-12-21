# VocabMaster

Vocabulary study app built with Next.js and Supabase.

## Database setup

The schema is managed with Supabase CLI migrations for project
`pzpjzpigohjpuuvqvmqi`. It creates user-owned folders,
vocabulary, review history, quiz results, quiz folder links, and mistake logs.
Every exposed table has row-level security enabled. User-owned foreign keys also
prevent records from linking to another user's folders or vocabulary.

1. Install Docker and the [Supabase CLI](https://supabase.com/docs/guides/cli).
2. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key.
3. Start a local Supabase stack and apply the migration with `supabase start`.
   The CLI applies `supabase/migrations` automatically on first start; for an
   already-running local stack, run `supabase migration up`.
4. To apply to a hosted project, link the correct project with `supabase link`
   and run `supabase db push` after reviewing the migration.

The migrations include
`record_vocabulary_review`, which updates the spaced repetition schedule and
inserts its review log in one transaction. Generated database types are kept in
`src/types/database.ts`.

### December 2026 update

Apply the migrations in order before deploying the client. Review and back up
the database first. `20261220000100_private_collection_notes.sql` clears notes
from existing collection snapshots and blocks notes in future publications.
Original library notes and previously imported copies stay intact. Examples
and other word fields remain visible when shared. The updated client requires
`publish_collection_safe` for sharing and will refuse to publish on old servers.

`20261220000200_activity_summary.sql` computes activity, streaks and due counts
in the database. Until it is installed the client falls back to reading history
in pages, which may be slower for long-running accounts.

`20261220000300_study_sessions.sql` stores why a card repeats in a session and
adds transactional rescheduling. Repeats saved before the upgrade retain their
previous behaviour. Spreading a backlog requires the new function.

## Authentication and data

The sign-in page uses Supabase Auth (email/password and Google OAuth). Vocabulary,
folders, reviews, quiz results, and mistakes are read from and written to the
authenticated user's Supabase rows. Study activity and streaks are calculated
from persisted review and quiz history; accounts with no history start at zero.

Copy `.env.example` to `.env.local` if needed. The publishable key belongs in the
browser; never use a `service_role` key in this app. Existing browser-only data
is not automatically imported into an account.

## Explore (shared collections)

A learner can publish a folder as a collection from the share button in the
library. Publishing stores a snapshot of the words (never learning progress).
Other learners find it in **Explore** and subscribe: the words are copied into
their own library as a new folder with fresh progress, and they can sync words
the author adds later. Visibility is `private` (default), `unlisted` (anyone with
the link) or `public` (listed). Collections can be reported.

All cross-user access goes through the `SECURITY DEFINER` functions in
`supabase/migrations/20261009030000_explore_collections.sql`. The test
`tests/explore.db.test.ts` runs the real migrations on an in-process Postgres
(PGlite) and checks visibility, syncing and the row level security rules.
Reports are stored in `collection_reports`; review them in the Supabase dashboard.

## Tests

`npm test` runs the unit tests and the database test; `npm run typecheck` runs TypeScript and
`npm run lint` runs ESLint with the Next.js rules (`.eslintrc.json`). CI runs all three plus the build.

## Phase 2 migration (2026-11-15)

Apply `20261115090000_phase2_learning_engine.sql` to the hosted project (`supabase db push`)
before deploying the phase 2 client; the client calls RPC signatures and columns that only
exist after it. The migration:

- adds `lapses`, `lapse_interval_days`, `suspended_at`, `productive_successes`, `notes`,
  `collocations`, `word_family` and `synonyms` to `vocabularies` (and the content columns to
  `collection_words`), backfilling `lapses` from the flashcard review log and marking words
  already mastered with two productive successes;
- adds the review context columns (`interval_before`, `ease_before`, `elapsed_days`,
  `scheduled_interval`, `card_mode`, `relearn`) to `review_logs`;
- replaces `record_vocabulary_review` and `record_study_session_review` with versions that
  take `p_card_mode`, implement learning steps (a new card rated Good returns 10 cards later and
  earns its first day on that pass), lapses that keep 30% of the interval, ease recovery, interval
  fuzz and the "mastered needs two productive successes" rule, and resolve open quiz mistakes on a
  flashcard success;
- lets `record_quiz_attempt` accept `hard` and `recheck` outcomes and the `dictation` and
  `clozeTyping` formats;
- adds `set_vocabulary_suspended`, `weak_word_stats` and `review_retention_summary`.

The tests in `tests/*.db.test.ts` run every migration on an in-process Postgres (PGlite).

## Study scheduling update (2026-11-02)

Apply migration `20261103143035_persist_relearning.sql` before deploying the updated
client. It adds persisted relearning flags and a practice-only session flag, and
updates the study RPC signatures. Existing saved sessions are retained with their
original queue; relearning steps that existed only in an old browser cannot be recovered.

Forgot/Hard cards remain in the saved queue until Good/Easy. Completing a forgotten
card schedules a one-day check without adding another daily review or multiplying
the interval. Practice ahead never changes vocabulary schedules or daily review totals.
Quiz choice successes do not extend schedules; typed successes advance only new or
due words. Quiz failures still mark words for review when schedule updates are enabled.
