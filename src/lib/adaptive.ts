import type { QuizResult, StudyWord } from '@/types';
import type { Check } from './learning';

export const skills = {
  meaning: 'Recognition', recall: 'Recall', spelling: 'Spelling',
  listening: 'Listening', phrase: 'Collocations', context: 'Context',
};
export type Skill = keyof typeof skills;
export type Trial = {
  skill: Skill;
  outcome: 'pass' | 'help' | 'miss';
  peer?: string;
  round?: 'final' | 'yesterday';
};
export type Profile = Partial<Record<Skill, Trial[]>>;
export const HISTORY_LIMIT = 100;

// Answer details are user-owned JSON. Keep a bounded, validated subset and no free text.
export function readTrials(value: unknown): Trial[] | undefined {
  if (!Array.isArray(value)) return;
  const trials: Trial[] = [];
  for (const item of value.slice(0, 6)) {
    if (!item || typeof item.skill !== 'string' || !Object.hasOwn(skills, item.skill)
      || !['pass', 'help', 'miss'].includes(item.outcome)) continue;
    const trial: Trial = { skill: item.skill, outcome: item.outcome };
    if (typeof item.peer === 'string' && /^[0-9a-f-]{36}$/i.test(item.peer)) trial.peer = item.peer;
    if (item.round === 'final' || item.round === 'yesterday') trial.round = item.round;
    trials.push(trial);
  }
  return trials.length ? trials : undefined;
}

export function skillFor(mode: string): Skill | undefined {
  switch (mode) {
    case 'reverse': case 'mcq': return 'meaning';
    case 'typing': return 'recall';
    case 'dictation': case 'listening': return 'listening';
    case 'cloze': case 'clozeTyping': return 'context';
  }
}

// Newest sessions first. A correction within a session is newer than the mistake.
export function profilesFor(results: QuizResult[]) {
  const profiles = new Map<string, Profile>();
  for (const result of results.slice(0, HISTORY_LIMIT)) {
    for (const answer of [...(result.answers ?? [])].reverse()) {
      if (answer.flagged) continue;
      const skill = skillFor(answer.mode);
      const trials: Trial[] = answer.adaptive ?? (skill ? [{
        skill, outcome: !answer.correct ? 'miss' : answer.hinted ? 'help' : 'pass',
      }] : []);
      const profile = profiles.get(answer.vocabularyId) ?? {};
      for (const trial of [...trials].reverse()) {
        const recent = profile[trial.skill] ??= [];
        if (recent.length < 8) recent.push(trial);
      }
      if (trials.length) profiles.set(answer.vocabularyId, profile);
    }
  }
  return profiles;
}

// Recent misses matter most. Two consecutive independent successes retire a focus.
export function focusFor(profile: Profile, available: Skill[]): Skill | undefined {
  let highest = 0;
  let focus: Skill | undefined;
  for (const skill of available) {
    const recent = profile[skill];
    if (!recent?.length || recent.slice(0, 2).every(t => t.outcome === 'pass')) continue;
    const score = recent.reduce((sum, t, i) =>
      sum + (t.outcome === 'miss' ? 2 : t.outcome === 'help' ? 1 : 0) / (2 ** i), 0);
    if (score > highest) { highest = score; focus = skill; }
  }
  return focus;
}

export function isNextDayCheck(word: Pick<StudyWord, 'status' | 'lastReviewedAt' | 'nextReviewAt'>, now = new Date()) {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return word.status !== 'new' && !!word.lastReviewedAt && Date.parse(word.nextReviewAt) <= now.getTime()
    && new Date(word.lastReviewedAt).toDateString() === yesterday.toDateString();
}

export function hintsFor(q: Check, meaning: string, wordType: string) {
  const target = Array.from(q.missing || q.correctAnswer);
  const n = target.length;
  const clues = [
    q.type === 'dictation' || q.type === 'listening' ? meaning : [wordType, n + (q.missing ? ' missing' : '') + (n === 1 ? ' character' : ' characters')].filter(Boolean).join(' · '),
    n > 1 ? 'Starts with ' + target[0] : '',
    n > 2 ? target.map((c, i) => !i || i === n - 1 || c === ' ' ? c : '_').join(' ') : '',
  ];
  return clues.filter(Boolean);
}

// Only diagnose unambiguous single edits. Reconstruct a partial answer before comparing.
export function spellingError(q: Check, response: string) {
  if (q.options.length || !/^[a-z]+$/i.test(q.correctAnswer)) return;
  const target = q.correctAnswer.toLowerCase();
  let typed = response.trim().toLowerCase();
  if (q.mask && q.missing && typed.replace(/\s/g, '').length === q.missing.length) {
    let i = 0;
    const letters = typed.replace(/\s/g, '');
    typed = q.mask.toLowerCase().replace(/_/g, () => letters[i++]);
  }
  if (!/^[a-z]+$/.test(typed) || typed === target) return;
  let i = 0;
  while (target[i] === typed[i]) i++;
  const a = target.slice(i), b = typed.slice(i);
  const at = ' at position ' + (i + 1);
  if (a.slice(1) === b) return { positions: [i], message: 'Add “' + a[0] + '”' + at };
  if (b.slice(1) === a) return { positions: [Math.min(i, target.length - 1)], message: 'Remove “' + b[0] + '”' + at };
  if (a.slice(1) === b.slice(1)) return { positions: [i], message: 'Use “' + a[0] + '” instead of “' + b[0] + '”' + at };
  if (a.length >= 2 && a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2))
    return { positions: [i, i + 1], message: 'Swap “' + b.slice(0, 2) + '” to “' + a.slice(0, 2) + '”' + at };
}
