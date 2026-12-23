import type { StudySession } from './storage';
import type { Rating } from './spacedRepetition';
import type { CardMode } from './cards';

export interface PendingReview {
  index: number;
  vocabId: string;
  rating: Rating;
  cardMode: CardMode;
  pause: boolean;
}

// Only ids and ratings. Never persist the card contents or notes here.
const key = (id: string) => 'vocabmaster.pending.' + id;

function read(id: string): PendingReview[] {
  const value = JSON.parse(localStorage.getItem(key(id)) || '[]');
  return Array.isArray(value) ? value : [];
}

function write(id: string, jobs: PendingReview[]) {
  if (jobs.length) localStorage.setItem(key(id), JSON.stringify(jobs));
  else localStorage.removeItem(key(id));
}

export function stageReview(id: string, job: PendingReview): boolean {
  try {
    write(id, [...read(id).filter(item => item.index < job.index), job]);
    return true;
  } catch {
    return false;
  }
}

export function removeReview(id: string, index: number): void {
  try {
    write(id, read(id).filter(item => item.index !== index));
  } catch {
    // Disabled storage cannot block a normal online session.
  }
}

/** Only replay a contiguous tail of the still-active server session. */
export async function recoverReviews(
  session: StudySession,
  send: (job: PendingReview) => Promise<StudySession>,
  pause: (id: string) => Promise<unknown>,
): Promise<StudySession> {
  let jobs: PendingReview[];
  try { jobs = read(session.id); } catch { return session; }
  let current = session;
  for (const job of jobs) {
    if (job.index > current.currentIndex || current.vocabularyIds[job.index] !== job.vocabId) {
      write(session.id, []);
      break;
    }
    if (job.index === current.currentIndex) {
      current = await send(job);
      if (job.pause) await pause(job.vocabId);
    }
    removeReview(session.id, job.index);
  }
  return current;
}

export async function waitForConnection() {
  if (navigator.onLine === false) {
    await new Promise<void>(resolve => window.addEventListener('online', () => resolve(), { once: true }));
  }
}
