import { expect, it } from 'vitest';
import { LEARNING_STEP_GAP, RELEARN_GAP } from '@/lib/spacedRepetition';
import { TEST_USERS, createTestDatabase } from './fixtures';

/*
 * Runs the real migrations on an in-process Postgres and walks through saved study
 * sessions: learning steps, relearning after Forgot, lapses that keep part of the
 * interval, practice-only sessions and stale progress.
 */
it('persists learning steps and relearning, isolates practice and rejects stale progress', async () => {
  const db = await createTestDatabase();
  try {
    const user = TEST_USERS.a;
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
    const query = async (sql: string, args: unknown[] = []) => (await db.query<any>(sql, args)).rows;
    const addWord = async (word: string) =>
      (await query(`insert into public.vocabularies(user_id,word,meaning) values ($1,$2,'nho') returning *`, [user, word]))[0];
    const start = async (ids: string[], practice = false) => (await query('select * from public.start_study_session($1,$2)', [ids, practice]))[0];
    const rate = async (sessionId: string, wordId: string, rating: string, index: number, mode: string | null = null) =>
      (await query('select * from public.record_study_session_review($1,$2,$3,$4,$5)', [sessionId, wordId, rating, index, mode]))[0];
    const wordById = async (id: string) => (await query('select * from public.vocabularies where id=$1', [id]))[0];
    const logCount = async (id: string) => (await query('select count(*)::int as n from public.review_logs where vocabulary_id=$1 and not relearn', [id]))[0].n;
    const hoursAhead = (iso: string) => (new Date(iso).getTime() - Date.now()) / (60 * 60 * 1000);

    // --- Forgot on a brand-new card: no lapse, no ease change, comes back in 4 cards, relearn pass earns 1 day ---
    const word = await addWord('remember');
    let session = await start([word.id]);
    session = await rate(session.id, word.id, 'forgot', 0);
    expect(session.vocabulary_ids).toEqual([word.id, word.id]);
    expect(session.relearn_flags).toEqual([false, true]);
    expect(session.current_index).toBe(1);
    expect(RELEARN_GAP.forgot).toBe(4);
    // Read it afresh, as when returning after Pause or a page reload.
    expect((await query('select * from public.study_sessions where id=$1', [session.id]))[0]).toEqual(session);
    await expect(rate(session.id, word.id, 'good', 0)).rejects.toThrow(/out of date/);
    let current = await wordById(word.id);
    expect(current).toMatchObject({ interval_days: 0, repetitions: 0, lapses: 0, status: 'learning' });
    expect(Number(current.ease_factor)).toBe(2.5);
    session = await rate(session.id, word.id, 'good', 1);
    expect(session.current_index).toBe(2);
    expect(session.vocabulary_ids).toHaveLength(2);
    expect(session.rating_counts).toEqual({ forgot: 1, hard: 0, good: 0, easy: 0 });
    const recovered = await wordById(word.id);
    expect(recovered).toMatchObject({ interval_days: 1, repetitions: 1, lapses: 0, status: 'learning' });
    expect(hoursAhead(recovered.next_review_at)).toBeGreaterThan(23);
    expect(await logCount(word.id)).toBe(1);
    const logs = await query('select * from public.review_logs where vocabulary_id=$1 order by reviewed_at, relearn', [word.id]);
    expect(logs.map((log: any) => [log.rating, log.relearn, log.interval_before, log.scheduled_interval, log.elapsed_days])).toEqual([
      ['forgot', false, 0, 0, null],
      ['good', true, 0, 1, 0],
    ]);
    expect(Number(logs[0].ease_before)).toBe(2.5);

    // --- Practice ahead never touches the schedule or the log ---
    session = await start([word.id], true);
    session = await rate(session.id, word.id, 'forgot', 0);
    expect(session.vocabulary_ids).toEqual([word.id, word.id]);
    await rate(session.id, word.id, 'easy', 1);
    expect(await wordById(word.id)).toEqual(recovered);
    expect((await query('select count(*)::int as n from public.review_logs'))[0].n).toBe(2);

    // --- A card that is not due is left alone (another tab may have reviewed it) ---
    session = await start([word.id]);
    await rate(session.id, word.id, 'easy', 0);
    expect(await wordById(word.id)).toEqual(recovered);
    await query("select public.record_vocabulary_review($1,'good','quiz')", [word.id]);
    expect(await wordById(word.id)).toEqual(recovered);
    // A new quiz failure on a scheduled card resets it: interval kept at 30% (min 1), ease lowered,
    // but the flashcard lapse counter is untouched (the quiz miss lives in mistake_logs).
    await query("select public.record_vocabulary_review($1,'forgot','quiz')", [word.id]);
    current = await wordById(word.id);
    expect(current).toMatchObject({ interval_days: 0, repetitions: 0, lapses: 0, lapse_interval_days: 1 });
    expect(Number(current.ease_factor)).toBe(2.3);

    // --- Learning step: Good on a new card gives no date and re-queues it 10 cards later ---
    const fillers = [];
    for (let i = 0; i < 12; i += 1) fillers.push((await addWord(`filler-${i}`)).id);
    const fresh = await addWord('fresh');
    session = await start([fresh.id, ...fillers]);
    session = await rate(session.id, fresh.id, 'good', 0);
    expect(session.vocabulary_ids).toHaveLength(14);
    expect(session.vocabulary_ids[1 + LEARNING_STEP_GAP]).toBe(fresh.id);
    expect(session.relearn_flags[1 + LEARNING_STEP_GAP]).toBe(true);
    expect(session.rating_counts.good).toBe(1);
    current = await wordById(fresh.id);
    expect(current).toMatchObject({ interval_days: 0, repetitions: 0, status: 'learning' });
    expect(hoursAhead(current.next_review_at)).toBeLessThan(0.01);
    expect(await logCount(fresh.id)).toBe(1);
    // Hard on a new card behaves the same way; Hard on a scheduled card never re-queues.
    const shy = await addWord('shy');
    session = await start([shy.id, fillers[0]]);
    session = await rate(session.id, shy.id, 'hard', 0);
    expect(session.vocabulary_ids).toEqual([shy.id, fillers[0], shy.id]);
    expect(Number((await wordById(shy.id)).ease_factor)).toBe(2.5);
    await rate(session.id, fillers[0], 'easy', 1);
    session = await rate(session.id, shy.id, 'hard', 2);
    expect(session.vocabulary_ids).toHaveLength(3);
    expect((await wordById(shy.id)).interval_days).toBe(1);
    const mature = await addWord('mature');
    await query('update public.vocabularies set interval_days=10, repetitions=4, next_review_at=now(), status=$2 where id=$1', [mature.id, 'learning']);
    session = await start([mature.id]);
    session = await rate(session.id, mature.id, 'hard', 0);
    expect(session.vocabulary_ids).toEqual([mature.id]);
    current = await wordById(mature.id);
    expect(current.repetitions).toBe(5);
    expect(current.interval_days).toBeGreaterThanOrEqual(11); // 12 days with up to 7% fuzz
    expect(current.interval_days).toBeLessThanOrEqual(13);
    expect(Number(current.ease_factor)).toBe(2.35);

    // --- Lapse keeps 30% of the interval for the relearn pass ---
    const lapsed = await addWord('lapsed');
    await query('update public.vocabularies set interval_days=30, repetitions=5, next_review_at=now(), status=$2 where id=$1', [lapsed.id, 'learning']);
    session = await start([lapsed.id]);
    session = await rate(session.id, lapsed.id, 'forgot', 0, 'typing');
    current = await wordById(lapsed.id);
    expect(current).toMatchObject({ interval_days: 0, repetitions: 0, lapses: 1, lapse_interval_days: 9 });
    expect(Number(current.ease_factor)).toBe(2.3);
    session = await rate(session.id, lapsed.id, 'good', 1, 'typing');
    current = await wordById(lapsed.id);
    expect(current.interval_days).toBeGreaterThanOrEqual(8); // 9 days with up to 7% fuzz
    expect(current.interval_days).toBeLessThanOrEqual(10);
    expect(current).toMatchObject({ repetitions: 1, lapses: 1, lapse_interval_days: 0 });
    expect(Number(current.ease_factor)).toBe(2.35); // Good recovers 0.05
    expect((await query('select card_mode from public.review_logs where vocabulary_id=$1', [lapsed.id])).map((row: any) => row.card_mode)).toEqual(['typing', 'typing']);
    expect(await logCount(lapsed.id)).toBe(1);
  } finally {
    await db.close();
  }
}, 30000);
