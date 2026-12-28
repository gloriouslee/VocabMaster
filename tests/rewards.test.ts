import { describe, expect, it } from 'vitest';
import { learningProgress, quizCombo } from '@/lib/rewards';
import { buildQuestion } from '@/lib/quizBuilder';
import { asUser, createTestDatabase, makeWord, TEST_USERS } from './fixtures';

describe('learning rewards', () => {
  it('levels up on the boundary and caps only the challenge, never today’s XP', () => {
    const initial = { total_credits: 0, today_credits: 0, best_quiz_day: 0, active_days: 0, challenge_ids: ['a'] };
    expect(learningProgress(initial).target).toBe(1);
    expect(learningProgress(initial)).toMatchObject({ xp: 0, level: 1, remaining: 100 });
    expect(learningProgress({ ...initial, total_credits: 19 })).toMatchObject({ level: 1, remaining: 5 });
    const result = learningProgress({ total_credits: 20, today_credits: 6, best_quiz_day: 10, active_days: 7, challenge_ids: [] });
    expect(result).toMatchObject({ level: 2, remaining: 100, xp: 100, today: 30, challenge: 5 });
    expect(result.achievements.every(item => item.unlocked)).toBe(true);
  });

  it('ignores excluded answers and breaks a combo on a hint or miss', () => {
    const question = buildQuestion(makeWord({ id: 'a' }), 'typing', [], 'a');
    const hit = { question, selectedAnswer: 'word-a', isCorrect: true };
    const miss = { ...hit, isCorrect: false };
    expect(quizCombo([hit, { ...miss, flagged: true }, hit, { ...hit, hinted: true }, hit]))
      .toEqual({ current: 1, best: 2 });
    expect(quizCombo([hit, miss])).toEqual({ current: 0, best: 1 });
  });

  it('counts each word once per local day across both modes and isolates accounts', async () => {
    const db = await createTestDatabase();
    const as = asUser(db);
    const { a, b } = TEST_USERS;
    const rewards = (user: string = a) => as(user, "select * from public.learning_rewards('Asia/Ho_Chi_Minh', 5)");
    try {
      const rows = await as(a, `insert into public.vocabularies (user_id, word, meaning)
        select $1, 'word-' || i, 'meaning' from generate_series(1, 5) i returning id`, [a]);
      const [one, two, three, four, five] = rows.map(row => row.id);
      await as(a, `insert into public.review_logs (user_id, vocabulary_id, source, rating, relearn, reviewed_at)
        values ($1,$2,'study','forgot',false,now()),
               ($1,$2,'study','good',false,now()),
               ($1,$2,'study','good',false,((now() at time zone 'Asia/Ho_Chi_Minh')::date::timestamp at time zone 'Asia/Ho_Chi_Minh') - interval '1 second'),
               ($1,$3,'study','good',true,now()),
               ($1,$4,'quiz','hard',false,now())`, [a, one, three, four]);
      expect((await rewards())[0]).toMatchObject({ total_credits: 2, today_credits: 1, active_days: 2, best_quiz_day: 0 });
      const answers = [one, two, three, four, five].map((id, i) => ({
        vocabulary_id: id, correct: i !== 4, flagged: i === 2, hinted: i === 3,
        mode: 'typing', response: 'response', answer: 'word',
      }));
      const save = (attempt: string) => as(a, `select * from public.save_quiz_once($1, '{}', 'random', 'typing', $2, '[]')`,
        [attempt, JSON.stringify(answers)]);
      await save(one);
      await save(one);
      await save(two);
      await as(a, 'update public.vocabularies set suspended_at = now() where id = $1', [five]);
      const [result] = await rewards();
      expect(result).toMatchObject({ total_credits: 3, today_credits: 2, active_days: 2, best_quiz_day: 2 });
      expect(result.challenge_ids.sort()).toEqual([three, four].sort());
      expect((await rewards(b))[0]).toEqual({ total_credits: 0, today_credits: 0, active_days: 0, best_quiz_day: 0, challenge_ids: [] });
      expect((await db.query("select has_function_privilege('anon','public.learning_rewards(text,integer)','execute') as allowed")).rows)
        .toEqual([{ allowed: false }]);
    } finally {
      await db.close();
    }
  }, 30000);
});
