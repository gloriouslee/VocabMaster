import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageService } from '@/lib/storage';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'student' } } } }) },
    from, rpc,
  },
}));

beforeEach(() => vi.resetAllMocks());

describe('dashboard data', () => {
  it('reads reduced columns and assembles concurrent pages in order even under a lower server limit', async () => {
    const range = vi.fn(async (start: number, end: number) => {
      const data = Array.from({ length: Math.min(2, end - start + 1, 7 - start) }, (_, i) => ({ id: String(i + start) }));
      return { data, count: start === 0 ? 7 : null, error: null };
    });
    const select = vi.fn().mockReturnThis();
    from.mockReturnValue({ select, eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range });
    const words = await StorageService.getDashboardWords();
    expect(words.map(w => w.id)).toEqual(['0', '1', '2', '3', '4', '5', '6']);
    expect(select.mock.calls[0][0]).not.toMatch(/notes|collocations|\*/);
    expect(range.mock.calls).toEqual([[0, 999], [2, 3], [4, 5], [6, 7]]);
  });

  it('shares in-flight summary calls only, so a later study session refreshes the counts', async () => {
    rpc.mockReturnValue({ single: async () => ({
      data: { reviews_today: 3, new_today: 1, due_now: 5, answers_today: 7 }, error: null,
    }) });
    const [stats, activity, due] = await Promise.all([
      StorageService.getUserStats(), StorageService.getTodayActivity(), StorageService.getDueCount(),
    ]);
    expect(stats.wordsStudiedToday).toBe(7);
    expect(activity).toEqual({ reviewsToday: 3, newToday: 1 });
    expect(due).toBe(5);
    expect(rpc).toHaveBeenCalledTimes(1);
    await StorageService.getDueCount();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('falls back only for a missing summary function and avoids double counting quiz answers', async () => {
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const history = [
      { reviewed_at: yesterday.toISOString(), vocabulary_id: 'old', source: 'study' },
      { reviewed_at: today.toISOString(), vocabulary_id: 'old', source: 'study' },
      { reviewed_at: today.toISOString(), vocabulary_id: 'new', source: 'quiz' },
    ];
    rpc.mockReturnValue({ single: async () => ({ error: { code: 'PGRST202' } }) });
    from.mockImplementation(table => ({
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), lte: async () => ({ count: 7 }),
      range: async () => ({ data: table === 'review_logs' ? history : [{ created_at: today.toISOString(), total_questions: 5 }] }),
    }));
    const [stats, activity, due] = await Promise.all([
      StorageService.getUserStats(), StorageService.getTodayActivity(), StorageService.getDueCount(),
    ]);
    expect(stats).toMatchObject({ currentStreak: 2, bestStreak: 2, wordsStudiedToday: 6 });
    expect(activity).toEqual({ newToday: 1, reviewsToday: 2 });
    expect(due).toBe(7);
    rpc.mockReturnValue({ single: async () => ({ error: { code: '42501' } }) });
    await expect(StorageService.getUserStats()).rejects.toMatchObject({ code: '42501' });
  });
});
