import type { Database } from '@/types/database';
import type { QuizAnswer } from './quizBuilder';

export type Credits = Database['public']['Functions']['learning_rewards']['Returns'][number] & {grammar_total?:number;grammar_today?:number};
export const XP_PER_WORD = 5;
export const XP_PER_LEVEL = 100;
export const DAILY_CHALLENGE = 5;

export function learningProgress(credits: Credits) {
  const xp = (credits.total_credits + (credits.grammar_total || 0)) * XP_PER_WORD;
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const target = Math.min(DAILY_CHALLENGE, credits.today_credits + credits.challenge_ids.length);
  return {
    xp, level,
    today: (credits.today_credits + (credits.grammar_today || 0)) * XP_PER_WORD,
    remaining: XP_PER_LEVEL - xp % XP_PER_LEVEL,
    challenge: Math.min(credits.today_credits, target), target,
    achievements: [
      { name: 'First steps', goal: 'Earn your first XP', unlocked: xp > 0 },
      { name: 'Sharp recall', goal: 'Get 10 different quiz words right without hints in a day', unlocked: credits.best_quiz_day >= 10 },
      { name: 'Regular learner', goal: 'Earn XP on 7 different days', unlocked: credits.active_days >= 7 },
    ],
  };
}

/** An excluded question is invisible, including when it falls between two correct answers. */
export function quizCombo(answers: readonly QuizAnswer[]) {
  let current = 0;
  let best = 0;
  for (const answer of answers) {
    if (answer.flagged) continue;
    current = answer.isCorrect && !answer.hinted ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return { current, best };
}
