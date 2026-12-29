import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { asUser, createTestDatabase, TEST_USERS } from './fixtures';

it('publishes immutable sets, grades as the learner and isolates progress', async () => {
  const db = await createTestDatabase();
  try {
    const as = asUser(db),
      { a, b, c } = TEST_USERS;
    const call = async (user: string, op: string, p: unknown = {}) =>
      (
        await as(user, "select public.grammar_request($1,$2,'Asia/Ho_Chi_Minh') as data", [op, JSON.stringify(p)])
      )[0].data;
    await db.query('insert into grammar.publishers values ($1)', [a]);
    const id = crypto.randomUUID();
    const row = {
      topic: 'T03',
      type: 'gap',
      prompt: 'We ___ yesterday.',
      answer: 'left',
      options: [],
      alternatives: ['went away'],
      explanation: 'Yesterday',
      externalId: '1',
    };
    const batch = { id, title: 'Past', source: 'test.csv', rows: [row] };
    await expect(call(b, 'import', batch)).rejects.toThrow('Publisher');
    await expect(
      call(a, 'import', { ...batch, rows: [row, { ...row, prompt: '___ ___', externalId: '2' }] }),
    ).rejects.toThrow('Invalid');
    expect(await call(a, 'editor')).toHaveLength(0);
    expect(await call(a, 'import', batch)).toBe(id);
    expect(await call(a, 'import', batch)).toBe(id);
    expect((await call(b, 'catalog')).items).toHaveLength(0);
    await expect(call(b, 'publish', { id })).rejects.toThrow('Publisher');
    await call(a, 'publish', { id });
    const { items } = await call(b, 'catalog');
    expect(items).toHaveLength(1);
    expect(items[0].answer).toBeUndefined();
    const play = async (mode = 'scheduled') => {
      const session = crypto.randomUUID();
      const start = await call(b, 'begin', {
        id: session,
        mode,
        versions: [(await call(b, 'catalog')).items[0].version],
      });
      expect(start.questions[0].answer).toBeUndefined();
      return session;
    };
    const session = await play();
    const update = {
      ...batch,
      id: crypto.randomUUID(),
      rows: [{ ...row, base: items[0].version, answer: 'arrived', replace: true }],
    };
    await call(a, 'import', update);
    await call(a, 'publish', { id: update.id });
    await expect(call(c, 'resume', { id: session })).rejects.toThrow();
    const answer = { id: session, index: 0, response: ' LEFT ' };
    expect((await call(b, 'answer', answer)).correct).toBe(true);
    await expect(call(b, 'answer', answer)).rejects.toThrow('Session changed');
    expect((await call(b, 'finish', answer))[0].correct).toBe(true);
    await call(b, 'finish', answer);
    expect((await call(c, 'catalog')).history).toEqual([]);
    const catalog = await call(b, 'catalog');
    expect(catalog.items[0].due).toBe(catalog.today);
    const next = await play('quick');
    await call(b, 'hint', { id: next, index: 0 });
    expect((await call(b, 'resume', { id: next })).questions[0].hinted).toBe(true);
    expect(
      (await call(b, 'answer', { id: next, index: 0, response: 'left', correct: true })).correct,
    ).toBeUndefined();
    expect((await call(b, 'finish', { id: next }))[0]).toMatchObject({ correct: false, hinted: true });
    expect((await call(b, 'catalog')).items[0].mistake).toBe(catalog.today);
    const excluded = await play();
    await call(b, 'answer', { id: excluded, index: 0, response: '', excluded: true });
    await call(b, 'finish', { id: excluded });
    expect((await as(b, "select * from public.learning_rewards_v2('Asia/Ho_Chi_Minh',5)"))[0]).toMatchObject({
      grammar_total: 1,
      grammar_today: 1,
      today_credits: 0,
    });
    expect((await as(b, "select * from public.activity_summary_v2('Asia/Ho_Chi_Minh')"))[0]).toMatchObject({
      current_streak: 1,
      reviews_today: 0,
      new_today: 0,
    });
    expect(await as(c, 'select * from grammar.results')).toHaveLength(0);
    await expect(as(c, 'select * from grammar.versions')).rejects.toThrow();
    const [word] = await as(
      b,
      "insert into public.vocabularies(user_id,word,meaning) values ($1,'rain','mưa') returning id",
      [b],
    );
    await as(
      b,
      `insert into public.review_logs(user_id,vocabulary_id,source,rating,relearn,reviewed_at)
      values($1,$2,'study','good',false,now()),
        ($1,$2,'study','good',false,((now() at time zone 'Asia/Ho_Chi_Minh')::date::timestamp at time zone 'Asia/Ho_Chi_Minh')-interval '1 second')`,
      [b, word.id],
    );
    const [mixed] = await as(b, "select * from public.learning_rewards_v2('Asia/Ho_Chi_Minh',5)");
    expect(mixed).toMatchObject({ today_credits: 1, grammar_today: 1, active_days: 2 });
    expect((await as(b, "select * from public.activity_summary_v2('Asia/Ho_Chi_Minh')"))[0]).toMatchObject({
      current_streak: 2,
      reviews_today: 1,
      new_today: 0,
    });
    expect(
      (
        await db.query(
          "select has_function_privilege('anon','public.grammar_request(text,jsonb,text)','execute') as allowed",
        )
      ).rows,
    ).toEqual([{ allowed: false }]);
    const report = await db.query(readFileSync('docs/grammar-pilot.sql', 'utf8'));
    expect(report.rows.length).toBeGreaterThanOrEqual(4);
    const backup = await call(b, 'export');
    await expect(call(c, 'restore', { backup })).rejects.toThrow('unmodified');
    expect(await call(b, 'restore', { backup })).toMatchObject({ duplicates: 2, new: 0 });
    await db.query('delete from grammar.sessions where user_id=$1', [b]);
    expect(await call(b, 'restore', { backup })).toMatchObject({ duplicates: 0, new: 2 });
    await call(a, 'archive', { id: update.id });
    expect((await call(b, 'catalog')).items[0].version).toBe(items[0].version);
    await call(a, 'archive', { id });
    expect((await call(b, 'catalog')).items).toEqual([]);
  } finally {
    await db.close();
  }
}, 60000);

it('keeps the schedule separate from quick checks, hints, same-day corrections and new contexts', async () => {
  const db = await createTestDatabase();
  try {
    const as = asUser(db),
      { a, b } = TEST_USERS;
    await db.query('insert into grammar.publishers values ($1)', [a]);
    const call = async (user: string, op: string, p: unknown = {}) =>
      (await as(user, "select public.grammar_request($1,$2,'UTC') as data", [op, JSON.stringify(p)]))[0].data;
    const id = crypto.randomUUID();
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      topic: 'C02',
      type: 'rewrite',
      prompt: 'Rewrite ' + i,
      answer: 'Despite the rain, we stayed.',
      alternatives: ['We didn’t leave.'],
      options: [],
      explanation: '',
      externalId: 'R' + i,
    }));
    await call(a, 'import', { id, title: 'Large set', source: 'test.csv', rows });
    await call(a, 'publish', { id });
    const catalog = await call(b, 'catalog');
    expect(catalog.items).toHaveLength(1000);
    const version = catalog.items[0].version;
    const play = async (mode: string, response: string, hint = false) => {
      const sid = crypto.randomUUID();
      await call(b, 'begin', { id: sid, mode, versions: [version] });
      if (hint) await call(b, 'hint', { id: sid, index: 0 });
      await call(b, 'answer', { id: sid, index: 0, response });
      await call(b, 'finish', { id: sid });
      return (
        await db.query(
          "select step,due-(now() at time zone 'UTC')::date as days,mistake is not null as open from grammar.progress",
        )
      ).rows[0];
    };
    const correct = "We didn't leave.";
    expect(await play('scheduled', 'Despite the rain we stayed.')).toEqual({ step: 0, days: 1, open: true });
    expect(await play('quick', correct)).toEqual({ step: 0, days: 1, open: true });
    expect(await play('scheduled', correct)).toEqual({ step: 0, days: 1, open: true });
    expect((await call(b, 'catalog')).history[0].independent).toBe(false);
    expect(await call(b, 'home')).toMatchObject({ completed: 1, credits: 1 });
    await db.exec('update grammar.progress set mistake=mistake-1,due=due-1');
    expect(await play('scheduled', correct, true)).toEqual({ step: 0, days: 1, open: true });
    for (const [i, days] of [1, 3, 7, 14, 30, 30].entries()) {
      await db.exec("update grammar.progress set due=(now() at time zone 'UTC')::date");
      expect(await play('scheduled', correct)).toEqual({ step: Math.min(5, i + 1), days, open: false });
    }
    expect(await play('quick', '')).toEqual({ step: 5, days: 30, open: true });
    expect(await call(b, 'home')).toMatchObject({ completed: 1, credits: 1, resolved: 1 });
    await db.exec("update grammar.results set day=day-7,submitted_at=submitted_at-interval '7 days'");
    const later = crypto.randomUUID();
    await call(b, 'begin', { id: later, mode: 'quick', versions: [catalog.items[1].version] });
    await call(b, 'answer', { id: later, index: 0, response: correct });
    await call(b, 'finish', { id: later });
    expect((await call(b, 'catalog')).history.at(-1)).toMatchObject({
      independent: true,
      unseen: true,
      after_week: true,
    });
    expect((await call(b, 'home')).transfer).toBe(1);
    await call(b, 'plan', { subject: 'both', goal: 10 });
    await call(b, 'read', { topic: 'C02' });
    expect((await call(b, 'home')).plan).toMatchObject({ subject: 'both', goal: 10, readings: ['C02'] });
  } finally {
    await db.close();
  }
}, 90000);
