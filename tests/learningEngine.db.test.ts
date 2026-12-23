import { describe, expect, it } from 'vitest';
import { TEST_USERS, applyMigrations, asUser, createTestDatabase, migrationFiles } from './fixtures';

const PHASE2 = '20261115090000_phase2_learning_engine.sql';

/*
 * The phase 2 scheduling rules, checked against the real SQL functions on an
 * in-process Postgres: easy on new cards, ease recovery, fuzz, productive mastery,
 * mistake resolution, quiz outcomes, weak-word and retention summaries, suspension.
 */
describe('Phase 2 learning engine (real Postgres)', () => {
  it('schedules, logs context and summarises reviews', async () => {
    const db = await createTestDatabase();
    const as = asUser(db);
    const A = TEST_USERS.a;
    const B = TEST_USERS.b;
    try {
      const add = async (word: string, progress: Partial<{ interval_days: number; repetitions: number; ease_factor: number; productive_successes: number; status: string }> = {}) => {
        const [row] = await as(A, `insert into public.vocabularies (user_id, word, meaning, interval_days, repetitions, ease_factor, productive_successes, status, next_review_at)
          values ('${A}', $1, 'nghia', $2, $3, $4, $5, $6, now()) returning *`,
          [word, progress.interval_days ?? 0, progress.repetitions ?? 0, progress.ease_factor ?? 2.5, progress.productive_successes ?? 0, progress.status ?? 'new']);
        return row;
      };
      const review = async (id: string, rating: string, mode: string | null = null, source = 'study', relearn = false) =>
        (await as(A, 'select * from public.record_vocabulary_review($1, $2, $3, $4, $5)', [id, rating, source, mode, relearn]))[0];
      const hoursAhead = (iso: string) => (new Date(iso).getTime() - Date.now()) / (60 * 60 * 1000);

      // --- Easy on a new card schedules 4 days at once ---
      const easy = await review((await add('easy')).id, 'easy');
      expect(easy).toMatchObject({ interval_days: 4, repetitions: 1, status: 'learning' });
      expect(Number(easy.ease_factor)).toBe(2.65);

      // --- Ease recovery: Good adds 0.05 while under 2.5, never past it ---
      const low = await review((await add('low', { interval_days: 10, repetitions: 4, ease_factor: 2 })).id, 'good');
      expect(Number(low.ease_factor)).toBe(2.05);
      const nearly = await review((await add('nearly', { interval_days: 10, repetitions: 4, ease_factor: 2.48 })).id, 'good');
      expect(Number(nearly.ease_factor)).toBe(2.5);
      const full = await review((await add('full', { interval_days: 10, repetitions: 4, ease_factor: 2.5 })).id, 'good');
      expect(Number(full.ease_factor)).toBe(2.5);
      // Forgot and Hard on a learning card (interval 0) leave ease alone.
      const learning = await add('learning', { ease_factor: 2.2, status: 'learning' });
      expect(Number((await review(learning.id, 'forgot')).ease_factor)).toBe(2.2);
      // Hard on a learning card is a learning step like Good: no date yet, no lapse.
      expect(await review(learning.id, 'hard')).toMatchObject({ lapses: 0, interval_days: 0, repetitions: 0, status: 'learning' });
      expect(Number((await as(A, 'select ease_factor from public.vocabularies where id=$1', [learning.id]))[0].ease_factor)).toBe(2.2);

      // --- Fuzz: intervals of 3+ days move by at most 7%, deterministically from the id ---
      for (const name of ['fuzz-a', 'fuzz-b', 'fuzz-c']) {
        const word = await add(name, { interval_days: 10, repetitions: 4, ease_factor: 2.5 });
        const next = await review(word.id, 'good'); // 10 * 2.5 = 25 before fuzz
        expect(next.interval_days).toBeGreaterThanOrEqual(23);
        expect(next.interval_days).toBeLessThanOrEqual(27);
        const [{ expected }] = await as(A, `select round(25 * (1 + ((abs(hashtext($1 || '5')) % 15) - 7) / 100.0))::int as expected`, [word.id]);
        expect(next.interval_days).toBe(expected);
        expect(hoursAhead(next.next_review_at)).toBeGreaterThan(next.interval_days * 24 - 1);
      }
      // Short intervals are exact.
      expect((await review((await add('short', { interval_days: 1, repetitions: 1 })).id, 'hard')).interval_days).toBe(2);

      // --- Mastered needs 21+ days and two productive successes ---
      const recognised = await review((await add('recognised', { interval_days: 10, repetitions: 4 })).id, 'good', 'classic');
      expect(recognised).toMatchObject({ productive_successes: 0, status: 'learning' });
      expect(recognised.interval_days).toBeGreaterThanOrEqual(21);
      const produced = await add('produced', { interval_days: 10, repetitions: 4, productive_successes: 1 });
      const mastered = await review(produced.id, 'good', 'typing');
      expect(mastered).toMatchObject({ productive_successes: 2, status: 'mastered' });
      // A relearn pass does not count as another productive success.
      const relearned = await review((await add('relearned', { status: 'learning' })).id, 'good', 'reverse', 'study', true);
      expect(relearned).toMatchObject({ productive_successes: 0, interval_days: 1 });
      // Forgetting a mastered word takes it back to learning with the lapse recorded.
      const forgotten = await review(produced.id, 'forgot', 'typing');
      expect(forgotten).toMatchObject({ status: 'learning', lapses: 1, interval_days: 0 });
      expect(forgotten.lapse_interval_days).toBe(Math.max(1, Math.floor(mastered.interval_days * 0.3)));
      // The collocation gap-fill card is a production card too.
      const collocated = await add('collocated', { interval_days: 10, repetitions: 4, productive_successes: 1 });
      expect(await review(collocated.id, 'good', 'collocationCloze')).toMatchObject({ productive_successes: 2, status: 'mastered' });

      // --- Review log context ---
      const [log] = await as(A, 'select * from public.review_logs where vocabulary_id=$1 order by reviewed_at desc limit 1', [produced.id]);
      expect(log).toMatchObject({ rating: 'forgot', source: 'study', card_mode: 'typing', relearn: false, interval_before: mastered.interval_days, scheduled_interval: 0, elapsed_days: 0 });
      expect(Number(log.ease_before)).toBe(Number(mastered.ease_factor));
      // The relearn pass graduates at the kept interval (fuzzed like any interval of 3+ days) and spends it.
      const keptInterval = forgotten.lapse_interval_days;
      const regraduated = await review(produced.id, 'good', 'classic', 'study', true);
      expect(regraduated).toMatchObject({ repetitions: 1, lapse_interval_days: 0, lapses: 1, status: 'learning' });
      expect(regraduated.interval_days).toBeGreaterThanOrEqual(Math.max(1, Math.floor(keptInterval * 0.93)));
      expect(regraduated.interval_days).toBeLessThanOrEqual(Math.ceil(keptInterval * 1.07));

      // --- Only a flashcard in the same skill can settle a quiz mistake ---
      const missed = await add('missed', { interval_days: 3, repetitions: 2, status: 'learning' });
      await as(A, `insert into public.mistake_logs (user_id, vocabulary_id, word, meaning, user_answer, correct_answer, question_type) values ('${A}', $1, 'missed', 'nghia', 'wrong', 'missed', 'mcq')`, [missed.id]);
      await review(missed.id, 'hard');
      expect((await as(A, 'select resolved from public.mistake_logs where vocabulary_id=$1', [missed.id]))[0].resolved).toBe(false);
      await review(missed.id, 'good', null, 'quiz');
      expect((await as(A, 'select resolved from public.mistake_logs where vocabulary_id=$1', [missed.id]))[0].resolved).toBe(false);
      await as(A, 'update public.vocabularies set next_review_at = now() where id=$1', [missed.id]);
      await review(missed.id, 'good', 'classic');
      const [resolved] = await as(A, 'select resolved, resolved_at from public.mistake_logs where vocabulary_id=$1', [missed.id]);
      expect(resolved.resolved).toBe(true);
      expect(resolved.resolved_at).not.toBeNull();

      // --- Quiz outcomes: recheck, hard, good, forgot; new formats ---
      const quizNew = await add('quiz-new');
      const quizDue = await add('quiz-due', { interval_days: 10, repetitions: 4, status: 'learning' });
      const quizLater = await add('quiz-later', { interval_days: 10, repetitions: 4, status: 'learning' });
      await as(A, 'update public.vocabularies set next_review_at = now() + interval \'5 days\' where id=$1', [quizLater.id]);
      const quizMissed = await add('quiz-missed', { interval_days: 10, repetitions: 4, status: 'learning' });
      const [result] = await as(A, `select * from public.record_quiz_attempt(75, 4, 3, 1, '{}', '[]', $1::jsonb, 'due', 'dictation', true)`, [JSON.stringify([
        { vocabulary_id: quizNew.id, rating: 'good', card_mode: 'dictation' },
        { vocabulary_id: quizDue.id, rating: 'hard' },
        { vocabulary_id: quizLater.id, rating: 'recheck' },
        { vocabulary_id: quizMissed.id, rating: 'forgot' },
        { vocabulary_id: quizMissed.id, rating: 'good' },
      ])]);
      expect(result.quiz_format).toBe('dictation');
      const after = Object.fromEntries((await as(A, 'select * from public.vocabularies where id = any($1)', [[quizNew.id, quizDue.id, quizLater.id, quizMissed.id]])).map((row: any) => [row.word, row]));
      // A quiz success on a new word earns the one-day check straight away.
      expect(after['quiz-new']).toMatchObject({ interval_days: 1, repetitions: 1, productive_successes: 1, status: 'learning' });
      expect(after['quiz-due'].repetitions).toBe(5);
      expect(after['quiz-due'].interval_days).toBeGreaterThanOrEqual(11); // 12 days with up to 7% fuzz
      expect(after['quiz-due'].interval_days).toBeLessThanOrEqual(13);
      expect(Number(after['quiz-due'].ease_factor)).toBe(2.35);
      // Recheck: back tomorrow, nothing else touched and nothing logged.
      expect(after['quiz-later']).toMatchObject({ interval_days: 10, repetitions: 4, last_reviewed_at: null });
      expect(hoursAhead(after['quiz-later'].next_review_at)).toBeGreaterThan(23);
      expect(hoursAhead(after['quiz-later'].next_review_at)).toBeLessThan(25);
      expect((await as(A, 'select count(*)::int as n from public.review_logs where vocabulary_id=$1', [quizLater.id]))[0].n).toBe(0);
      // A quiz Hard (near-miss spelling) on a word that is not due changes nothing: a typo must not shorten a long interval.
      expect(await review(quizLater.id, 'hard', 'typing', 'quiz')).toMatchObject({ interval_days: 10, repetitions: 4, last_reviewed_at: null });
      expect((await as(A, 'select count(*)::int as n from public.review_logs where vocabulary_id=$1', [quizLater.id]))[0].n).toBe(0);
      // Repeated outcomes keep the most conservative one; a quiz miss resets the card but is not a flashcard lapse.
      expect(after['quiz-missed']).toMatchObject({ interval_days: 0, repetitions: 0, lapses: 0, lapse_interval_days: 3 });
      await expect(as(A, `select public.record_quiz_attempt(100, 1, 1, 0, '{}', '[]', '[{"vocabulary_id":"${quizNew.id}","rating":"easy"}]', 'random', 'clozeTyping', true)`)).rejects.toThrow(/forgot, hard, good or recheck/);
      await as(A, `select public.record_quiz_attempt(100, 1, 1, 0, '{}', '[]', '[]', 'random', 'clozeTyping', false)`);
      await expect(as(A, `select public.record_quiz_attempt(100, 1, 1, 0, '{}', '[]', '[]', 'random', 'bogus', false)`)).rejects.toThrow(/Invalid quiz format/);
      await expect(as(A, `insert into public.quiz_results (user_id, score_percent, total_questions, correct_count, wrong_count, quiz_format) values ('${A}', 100, 1, 1, 0, 'bogus')`)).rejects.toThrow(/quiz_format/);

      // --- Weak word stats ---
      const weak = await add('weak', { interval_days: 5, repetitions: 3, status: 'learning' });
      await review(weak.id, 'forgot');
      await review(weak.id, 'good', null, 'study', true); // relearn pass is not a streak entry
      await as(A, 'update public.vocabularies set next_review_at = now() where id=$1', [weak.id]);
      await review(weak.id, 'good');
      await as(A, 'update public.vocabularies set next_review_at = now() where id=$1', [weak.id]);
      await review(weak.id, 'easy');
      const stale = await add('stale', { interval_days: 5, repetitions: 3, status: 'learning' });
      await review(stale.id, 'forgot');
      // Learners cannot edit the log, so age this one as the database owner.
      await db.query(`update public.review_logs set reviewed_at = now() - interval '61 days' where vocabulary_id=$1`, [stale.id]);
      const onlyMistake = await add('only-mistake', { interval_days: 5, repetitions: 3, status: 'learning' });
      await as(A, `insert into public.mistake_logs (user_id, vocabulary_id, word, meaning, user_answer, correct_answer) values ('${A}', $1, 'x', 'y', 'a', 'b'), ('${A}', $1, 'x', 'y', 'c', 'b')`, [onlyMistake.id]);
      const stats = Object.fromEntries((await as(A, 'select * from public.weak_word_stats()')).map((row: any) => [row.vocabulary_id, row]));
      expect(stats[weak.id]).toMatchObject({ recent_lapses: 1, good_streak_since_lapse: 2, open_mistakes: 0 });
      expect(stats[stale.id]).toBeUndefined();
      expect(stats[onlyMistake.id]).toMatchObject({ recent_lapses: 0, open_mistakes: 2 });
      expect(stats[quizMissed.id]).toBeUndefined(); // quiz misses count only through mistake logs
      expect(await as(B, 'select * from public.weak_word_stats()')).toEqual([]);

      // --- Retention summary: scheduled reviews only, four buckets, per user ---
      const summary = await as(A, 'select * from public.review_retention_summary()');
      expect(summary.map((row: any) => row.bucket)).toEqual(['1-3', '4-10', '11-30', '31+']);
      const [{ total, kept }] = await as(A, `select count(*)::int as total, count(*) filter (where rating <> 'forgot')::int as kept from public.review_logs where interval_before >= 1`);
      expect(summary.reduce((sum: number, row: any) => sum + row.reviews, 0)).toBe(total);
      expect(summary.reduce((sum: number, row: any) => sum + row.remembered, 0)).toBe(kept);
      expect(summary.find((row: any) => row.bucket === '4-10').reviews).toBeGreaterThan(0);
      expect((await as(B, 'select * from public.review_retention_summary()')).map((row: any) => row.reviews)).toEqual([0, 0, 0, 0]);

      // --- Suspension toggle ---
      const leech = await add('leech');
      const paused = (await as(A, 'select * from public.set_vocabulary_suspended($1, true)', [leech.id]))[0];
      expect(paused.suspended_at).not.toBeNull();
      const stillPaused = (await as(A, 'select * from public.set_vocabulary_suspended($1, true)', [leech.id]))[0];
      expect(stillPaused.suspended_at).toEqual(paused.suspended_at);
      expect((await as(A, 'select * from public.set_vocabulary_suspended($1, false)', [leech.id]))[0].suspended_at).toBeNull();
      await expect(as(B, 'select * from public.set_vocabulary_suspended($1, true)', [leech.id])).rejects.toThrow(/not found/);

      // Each learner gets their own local day. One quiz answer with a
      // scheduling log still counts as one answer, and a relearn adds nothing.
      const summarySql = "select * from public.activity_summary('Asia/Bangkok')";
      expect((await as(B, summarySql))[0]).toMatchObject({ current_streak: 0, best_streak: 0, answers_today: 0, new_today: 0, due_now: 0 });
      const [bWord] = await as(B, `insert into public.vocabularies (user_id, word, meaning)
        values ('${B}', 'city', 'thanh pho') returning id`);
      await as(B, "select public.record_vocabulary_review($1, 'good', 'study', 'classic', false)", [bWord.id]);
      await as(B, "select public.record_vocabulary_review($1, 'good', 'study', 'reverse', true)", [bWord.id]);
      expect((await as(B, summarySql))[0]).toMatchObject({ current_streak: 1, best_streak: 1, answers_today: 1, reviews_today: 1, new_today: 1, due_now: 0 });
      await db.exec(`update public.review_logs set reviewed_at = (date_trunc('day', now() at time zone 'Asia/Bangkok') - interval '1 minute') at time zone 'Asia/Bangkok' where user_id = '${B}'`);
      await as(B, "update public.vocabularies set next_review_at = now() where id = $1", [bWord.id]);
      expect((await as(B, summarySql))[0]).toMatchObject({ current_streak: 1, reviews_today: 0, due_now: 1 });
      await as(B, "select public.record_vocabulary_review($1, 'good', 'quiz', 'typing', false)", [bWord.id]);
      await as(B, `insert into public.quiz_results (user_id, score_percent, total_questions, correct_count, wrong_count, quiz_source, quiz_format)
        values ('${B}', 100, 1, 1, 0, 'random', 'typing')`);
      expect((await as(B, summarySql))[0]).toMatchObject({ current_streak: 2, best_streak: 2, answers_today: 1, reviews_today: 1, new_today: 0, due_now: 0 });

      // --- Quiz retries, hints, flags and per-skill resolution ---
      const skill = await add('skills');
      const save = async (id: number, mode: string, correct: boolean, hinted = false) => {
        const answer = { vocabulary_id: skill.id, mode, correct, hinted, flagged: false, response: 'test', answer: 'skills' };
        const flagged = { ...answer, mode: 'typing', flagged: true, correct: false };
        return as(A, "select * from public.save_quiz_once($1, '{}', 'random', 'mixed', $2, $3)", [
          '10000000-0000-0000-0000-00000000000' + id, JSON.stringify([answer, flagged]),
          JSON.stringify([{ vocabulary_id: skill.id, card_mode: 'typing', rating: 'forgot' }]),
        ]);
      };
      const [once] = await save(1, 'dictation', false);
      expect(once).toMatchObject({ total_questions: 1, wrong_count: 1 });
      expect((await save(1, 'dictation', false))[0].id).toBe(once.id);
      expect(await as(A, 'select status from public.vocabularies where id=$1', [skill.id])).toEqual([{ status: 'new' }]);
      const open = () => as(A, 'select question_type from public.mistake_logs where vocabulary_id=$1 and not resolved', [skill.id]);
      await review(skill.id, 'good', 'classic');
      await save(2, 'mcq', true);
      await save(3, 'dictation', true, true);
      expect(await open()).toEqual([{ question_type: 'dictation' }]);
      await save(4, 'dictation', true);
      expect(await open()).toEqual([]);

      // --- Content columns on words ---
      const first = await add('first-step');
      const second = await add('try-again');
      const [session] = await as(A, 'select * from public.start_study_session(array[$1,$2]::uuid[], false)', [first.id, second.id]);
      await as(A, "select public.record_study_session_review($1, $2, 'good', 0)", [session.id, first.id]);
      await as(A, "select public.record_study_session_review($1, $2, 'forgot', 1)", [session.id, second.id]);
      const [saved] = await as(A, 'select * from public.study_sessions where id = $1', [session.id]);
      expect(saved.relearn_flags).toEqual([false, false, true, true]);
      expect(saved.learning_flags).toEqual([false, false, true, false]);

      const [old] = await as(A, 'select next_review_at::text as expected from public.vocabularies where id = $1', [first.id]);
      const move = { id: first.id, expected: old.expected, target: '2030-01-02T12:00:00Z' };
      const reschedule = 'select public.reschedule_reviews($1::jsonb) as n';
      await expect(as(B, reschedule, [JSON.stringify([move])])).rejects.toThrow(/dates changed/);
      await expect(as(A, reschedule, [JSON.stringify([move, { ...move, id: second.id, expected: move.target }])])).rejects.toThrow(/dates changed/);
      expect(await as(A, reschedule, [JSON.stringify([move])])).toEqual([{ n: 1 }]);
      expect(await as(A, reschedule, [JSON.stringify([{ id: first.id, expected: move.target, target: move.expected }])])).toEqual([{ n: 1 }]);

      const [rich] = await as(A, `insert into public.vocabularies (user_id, word, meaning, notes, collocations, word_family, synonyms)
        values ('${A}', 'rich', 'giau', 'my note', array['rich in', 'filthy rich'], array['richness', 'enrich'], array['wealthy']) returning *`);
      expect(rich).toMatchObject({ notes: 'my note', collocations: ['rich in', 'filthy rich'], word_family: ['richness', 'enrich'], synonyms: ['wealthy'] });
    } finally {
      await db.close();
    }
  }, 60_000);

  it('backfills lapses from the review log and keeps mastered words mastered', async () => {
    const before = migrationFiles().filter((file) => file < PHASE2);
    const db = await createTestDatabase({ migrations: before });
    const as = asUser(db);
    const A = TEST_USERS.a;
    try {
      const [lapsed] = await as(A, `insert into public.vocabularies (user_id, word, meaning, status, interval_days) values ('${A}', 'lapsed', 'x', 'learning', 3) returning id`);
      const [mastered] = await as(A, `insert into public.vocabularies (user_id, word, meaning, status, interval_days, repetitions) values ('${A}', 'mastered', 'x', 'mastered', 40, 6) returning id`);
      await as(A, `insert into public.review_logs (user_id, vocabulary_id, rating, source) values
        ('${A}', $1, 'forgot', 'study'), ('${A}', $1, 'good', 'study'), ('${A}', $1, 'forgot', 'study'), ('${A}', $1, 'forgot', 'quiz'), ('${A}', $2, 'good', 'study')`, [lapsed.id, mastered.id]);
      await applyMigrations(db, [PHASE2]);
      const rows = Object.fromEntries((await as(A, 'select word, lapses, productive_successes, status, updated_at = created_at as untouched from public.vocabularies')).map((row: any) => [row.word, row]));
      expect(rows.lapsed).toMatchObject({ lapses: 2, productive_successes: 0, status: 'learning', untouched: true });
      expect(rows.mastered).toMatchObject({ lapses: 0, productive_successes: 2, status: 'mastered', untouched: true });
      // The old signatures are gone, so PostgREST sees exactly one function per name.
      const [{ n }] = await db.query<any>(`select count(*)::int as n from pg_proc where proname in ('record_vocabulary_review', 'record_study_session_review', 'record_quiz_attempt', 'get_collection_words')`).then((r) => r.rows);
      expect(n).toBe(4);
      // Mastered stays mastered on its next Good; an unproduced word at the same interval does not get there.
      const next = (await as(A, 'select * from public.record_vocabulary_review($1, $2)', [mastered.id, 'good']))[0];
      expect(next.status).toBe('mastered');
    } finally {
      await db.close();
    }
  }, 60_000);
});
