// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { recoverReviews, removeReview, stageReview } from '@/lib/pendingReviews';
import type { StudySession } from '@/lib/storage';

const session: StudySession = {
  id: 'a', currentIndex: 0, vocabularyIds: ['red', 'blue'], relearnFlags: [], practiceOnly: false,
  ratingCounts: { easy: 0, good: 0, hard: 0, forgot: 0 },
};
const job = { index: 0, vocabId: 'red', cardMode: 'classic', rating: 'easy', pause: false } as const;
beforeEach(() => localStorage.clear());

it('keeps an interrupted rating until confirmed, scoped to the active session', async () => {
  stageReview('a', job);
  const send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ ...session, currentIndex: 1 });
  await recoverReviews({ ...session, id: 'b' }, send, vi.fn());
  expect(send).not.toHaveBeenCalled();
  await expect(recoverReviews(session, send, vi.fn())).rejects.toThrow('offline');
  const saved = await recoverReviews(session, send, vi.fn());
  expect(saved.currentIndex).toBe(1);
  await recoverReviews(saved, send, vi.fn());
  expect(send).toHaveBeenCalledTimes(2);
});

it('never repeats acknowledged, undone or stale ratings', async () => {
  const send = vi.fn();
  stageReview('a', job);
  removeReview('a', 0);
  await recoverReviews(session, send, vi.fn());
  stageReview('a', job);
  await recoverReviews({ ...session, currentIndex: 1 }, send, vi.fn());
  stageReview('a', job);
  await recoverReviews({ ...session, vocabularyIds: ['green'] }, send, vi.fn());
  expect(send).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
});

it('replays ratings in order against the updated queue, including pauses', async () => {
  stageReview('a', job);
  stageReview('a', { ...job, vocabId: 'blue', index: 1, rating: 'forgot', pause: true });
  const pause = vi.fn();
  const result = await recoverReviews(session, async entry => ({ ...session, currentIndex: entry.index + 1 }), pause);
  expect(result.currentIndex).toBe(2);
  expect(pause).toHaveBeenCalledWith('blue');
  expect(localStorage.length).toBe(0);
});
