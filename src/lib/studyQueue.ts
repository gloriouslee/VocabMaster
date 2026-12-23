import { StudyWord, Vocabulary } from '@/types';

export interface StudyQueue<T extends StudyWord = Vocabulary> {
  queue: T[];
  /** Reviews left out because of the per-session cap; they stay due for next time. */
  deferredReviews: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How likely a card is to be forgotten right now: days overdue relative to its
 * interval. A 1-day card that is 2 days late (2.0) is at more risk than a
 * 120-day card that is 10 days late (0.08), even though the latter is "more overdue".
 */
export function forgettingRisk(word: StudyWord, now = Date.now()): number {
  const overdueDays = (now - new Date(word.nextReviewAt).getTime()) / DAY_MS;
  return overdueDays / Math.max(1, word.intervalDays);
}

/** Small deterministic PRNG (mulberry32) so a shuffle can be repeated from the same seed. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed that changes once a day (local time), so reloading mid-session does not reorder the new cards. */
export function daySeed(now = Date.now()): number {
  const date = new Date(now);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const next = random(seed);
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(next() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

/**
 * Orders a study queue: reviews most at risk of being forgotten first (capped by
 * `maxReviews`, 0 = unlimited, dropping the safest cards), with new cards (capped
 * by `newLimit`, null = unlimited) interleaved roughly every third card so a
 * session never opens with a wall of unfamiliar words. New cards are shuffled
 * with a per-day seed so the order is stable across reloads on the same day.
 * Paused (leech) cards are left out until the learner resumes them.
 */
export function buildStudyQueue<T extends StudyWord>(allWords: T[], newLimit: number | null, maxReviews = 0, now = Date.now()): StudyQueue<T> {
  const words = allWords.filter((word) => !word.suspendedAt);
  const allReviews = words
    .filter((word) => word.status !== 'new')
    .map((word) => ({ word, risk: forgettingRisk(word, now) }))
    // Ties (same risk) fall back to the absolute due time so the order stays deterministic.
    .sort((a, b) => b.risk - a.risk || new Date(a.word.nextReviewAt).getTime() - new Date(b.word.nextReviewAt).getTime())
    .map((entry) => entry.word);
  const reviews = maxReviews > 0 ? allReviews.slice(0, maxReviews) : allReviews;
  const fresh = seededShuffle(words.filter((word) => word.status === 'new'), daySeed(now));
  const newCards = newLimit === null ? fresh : fresh.slice(0, newLimit);

  const queue: T[] = [];
  let newIndex = 0;
  reviews.forEach((word, index) => {
    queue.push(word);
    if ((index + 1) % 3 === 0 && newIndex < newCards.length) queue.push(newCards[newIndex++]);
  });
  return { queue: queue.concat(newCards.slice(newIndex)), deferredReviews: allReviews.length - reviews.length };
}
