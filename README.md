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

### Learn & Practice

Practice → Vocabulary opens `/study`. New words start with an introduction,
then come back for guided practice and independent recall. Due words use recent
history to choose an exercise. Quick review takes up to ten due words. Test yourself opens the existing
`/quiz` screen. Customize session → Session style → Manual flashcards keeps
the original ratings and server-backed queue. Existing flashcard sessions
resume first, and existing quiz drafts keep their own keys.

Learn & Practice and Quick review keep an account-specific draft in this browser.
Finish on the same device before clearing browser storage. Finishing or ending
early submits only completed, scored words through the existing `save_quiz_once`
RPC using a stable attempt ID. Results appear in quiz history as a mixed review.
Only an independent final recall counts as a pass. Recovery after a hint or
miss earns Hard. Three misses stop that word and record Forgot. At six checks,
a word with only assisted success is excluded. Practice ahead in these modes
does not submit results. No additional migration or backfill is needed.

#### Adaptive Learning

- In Library, **Skills** shows independent answers out of the latest eight
  checks per skill for a word. The source is the 100 most recent quiz results,
  including completed Learn & Practice sessions. Old answers contribute only
  to the skill their mode tested. Missing evidence is shown as “Not tested”.
- Exercises focus on recent errors and hints across recognition, recall,
  spelling, listening, collocations and context. Two consecutive independent
  successes retire a focus. Examples and collocations need one unambiguous
  target. Listening and dictation are optional for each session. Switching
  to text skips the audio prompt without logging a failed attempt.
- Up to three hints are available during guided practice. A single-letter
  error or transposition can trigger a targeted gap. Confusing two different
  words in the session triggers a two-choice comparison when retries remain.
- Up to five selected words reviewed yesterday and due now get a first
  check without hints. The final challenge reserves up to five independent
  recalls, prioritising recovered words. These checks use the existing review
  slots. There is no second review, XP credit or change to due date eligibility.
- New sessions include compact skill outcomes in the optional
  `answer_details[].adaptive` JSON field, without response text. The app
  can start without history and keep adapting within the session. Phase 1
  drafts keep their queue and scoring. Practice ahead never saves skill data.

### Quiz, practice and rewards (2026-12-28)

Apply `20261228155334_learning_rewards.sql` before the web release. The read-only
`learning_rewards` function uses the caller's history and browser time zone.
An initial scheduled flashcard rating or a correct, unassisted, unflagged quiz
answer earns 5 XP per vocabulary ID per local day across both modes. Each 100 XP
adds a level. The daily challenge offers up to five words, prioritising due cards.
Older quizzes without answer details cannot earn XP. Deleting review history or
changing time zones can change totals. Rewards are personal feedback, calculated
from the same self-reported study data as the rest of the app.

Scheduled review and Quick check share quiz setup, scoring and history. Only
Scheduled review sends review outcomes. Links to specific IDs use Quick check.
Retry rounds and missed-word flashcards are local, leave saved sessions alone,
and never award XP. Flagged answers are skipped in combos. Hints and misses end a run.

### Quiz skills and recovery (2026-12-22)

Deploy `20261222123937_skill_reviews.sql` before the web app. It keeps the old
quiz RPC for clients already open and adds `save_quiz_once`. A client-generated
attempt ID prevents retries from duplicating results or applying a review twice.
The last five results supply question-type and hint breakdowns when available.
Legacy mistakes have no reliable question type and can be marked reviewed on
the Weak Words page. Flagging a question is private. An entirely excluded quiz
does not create a result.

The four October migration files marked as historical identifiers are no-ops.
Three map alternative hosted timestamps to the original local migrations. The
fourth documents a legacy hosted-only table that this app does not use. The
hosted migration history was aligned without rerunning the October DDL.
Run `supabase db push --linked --dry-run` to check pending changes before release.

Password reset uses Supabase Auth. Allow the deployed origin followed by
`/auth?reset=1` in Auth redirect URLs and check mail delivery on a test account.
A valid recovery event is required even when the user is already signed in.

An open deck can continue during a network outage. Ratings are staged in local
storage by session ID and replayed in order against the server's current index.
Reopen Study online after an interrupted session. Loading a fresh deck requires
a connection. Browsers that block local storage show a warning.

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

The optional Chromium check uses a local build and intercepted Supabase requests.
It does not send mail or require real accounts. In PowerShell run the following
in one terminal, then repeat the first two environment settings in a second
terminal and run `node tests/browser-smoke.cjs`. Set `RUNS=20` for a larger sample.

```powershell
$env:NODE_PATH = "$PWD\build\vm-browser-check\node_modules"
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD\build\vm-browser-check\browsers"
npm install --prefix build/vm-browser-check playwright --no-audit --no-fund
node build/vm-browser-check/node_modules/playwright/cli.js install chromium --only-shell
$env:NEXT_PUBLIC_SUPABASE_URL = 'https://vm-test.supabase.co'
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'test-key'
npm run build
node node_modules/next/dist/bin/next start -p 43197 -H 127.0.0.1
```

With Node 24, also run `node tests/learn-browser.cjs` and
`node tests/grammar-browser.cjs` against the same local build. They use
disposable Postgres databases. Set `CHROME_CHANNEL=chrome` to use installed
Chrome. Stop the test server and rebuild with normal settings in a fresh shell.
The smoke timings include navigating to the study page, selecting manual
flashcards and waiting for Show answer. The measurements include rendering and fixture handling on the test
machine and exclude production network latency.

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
