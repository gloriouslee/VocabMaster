import type { LearningSession } from './learning';

const key = (owner: string) => 'linguadesk.learn.v1.' + owner;
const conflict = 'This session changed in another tab. Reload to use the latest progress.';

export function readLearning(owner: string): LearningSession | null {
  const raw = localStorage.getItem(key(owner));
  if (!raw) return null;
  const s: LearningSession = JSON.parse(raw);
  if (s.owner !== owner || !s.id || !Number.isInteger(s.revision) || !Array.isArray(s.words) ||
    !Array.isArray(s.queue) || !Array.isArray(s.results) || (!s.finished && !s.queue.length) ||
    [...s.queue, ...s.results].some(t => !s.words[t.index]?.id)) {
    throw Error('Cannot read this learning draft. Your saved reviews are unchanged.');
  }
  return s;
}

export function writeLearning(next: LearningSession, previous?: LearningSession): LearningSession {
  const stored = readLearning(next.owner);
  if (stored?.id !== previous?.id || stored?.revision !== previous?.revision) throw Error(conflict);
  const updated = { ...next, revision: next.revision + 1 };
  localStorage.setItem(key(next.owner), JSON.stringify(updated));
  return updated;
}

export function clearLearning(s: LearningSession) {
  const stored = readLearning(s.owner);
  if (stored?.id === s.id && stored.revision === s.revision) localStorage.removeItem(key(s.owner));
}
