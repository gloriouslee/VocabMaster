import type { DashboardWord, MistakeLog, QuizResult } from '@/types';
import { HISTORY_LIMIT, skillFor } from './adaptive';

// Only isolate a letter if the stored answer differs by a single substitution.
export function spellingGap(log: MistakeLog) {
  if (!['typing', 'dictation', 'clozeTyping'].includes(log.questionType ?? '')) return;
  const target = log.correctAnswer.trim().toLowerCase();
  const typed = log.userAnswer.trim().toLowerCase();
  if (target !== log.word.trim().toLowerCase() || target.length !== typed.length ||
      !/^[a-z]{3,}$/.test(target) || !/^[a-z]+$/.test(typed)) return;
  const i = [...target].findIndex((c, index) => typed[index] !== c);
  if (i < 0 || target.slice(i+1) !== typed.slice(i+1)) return;
  const letter = target[i];
  const extra = [...'aeioust'].find(c => c !== letter && c !== typed[i])!;
  return { prompt: target.slice(0,i) + '_' + target.slice(i+1), letter, options: [typed[i], extra, letter].sort() };
}

export function category(log: MistakeLog) {
  return spellingGap(log) ? 'spelling' : skillFor(log.questionType ?? '') ?? 'other';
}

export function insights(words: DashboardWord[], results: QuizResult[]) {
  const active = new Map(words.filter(w => !w.suspendedAt).map(w => [w.id,w]));
  const pairs = new Map<string, { left: DashboardWord; right: DashboardWord; count: number }>();
  let passed = 0, attempts = 0;
  for (const session of results.slice(0,HISTORY_LIMIT)) {
    for (const answer of session.answers ?? []) {
      const word = active.get(answer.vocabularyId);
      if (!word || answer.flagged) continue;
      if (!answer.adaptive && skillFor(answer.mode) === 'context') {
        attempts++;
        if (answer.correct && !answer.hinted) passed++;
      }
      for (const trial of answer.adaptive ?? []) {
        if (trial.skill === 'context' || trial.skill === 'phrase') {
          attempts++;
          if (trial.outcome === 'pass') passed++;
        }
        const peer = trial.peer && active.get(trial.peer);
        if (!peer || trial.outcome !== 'miss' || peer.id === word.id) continue;
        const key = [word.id,peer.id].sort().join(':');
        const pair = pairs.get(key) ?? { left: word, right: peer, count: 0 };
        pair.count++;
        pairs.set(key,pair);
      }
    }
  }
  return { passed, attempts, pairs: [...pairs.values()].sort((a,b) => b.count - a.count) };
}
