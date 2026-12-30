import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageService } from '@/lib/storage';
import { STARTER_PACK } from '@/lib/starterPack';
import { makeWord } from './fixtures';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'student' } } } }) },
    from, rpc,
  },
}));

beforeEach(() => vi.resetAllMocks());

describe('dashboard data', () => {
  it('reads only non-relearn reviews after a real gap of seven days within the report window', async () => {
    const start = new Date('2026-12-20T00:00:00Z');
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(), range: vi.fn().mockResolvedValue({data:[]}),
    };
    from.mockReturnValue(query);
    await StorageService.getDelayedReviews(start);
    expect(from).toHaveBeenCalledWith('review_logs');
    expect(query.eq.mock.calls).toEqual([['user_id','student'],['relearn',false]]);
    expect(query.gte.mock.calls).toEqual([['elapsed_days',7],['reviewed_at',start.toISOString()]]);
  });

  it('does not write existing starter words, progress or empty folders on reimport', async () => {
    const existing = STARTER_PACK.flatMap(t => t.words).map((w,i) => makeWord({
      id:String(i),word:w.word.toUpperCase(),status:'mastered',notes:'keep',phonetic:'custom',intervalDays:28,
    }));
    const snapshot = structuredClone(existing);
    const store = {...StorageService, getVocabularies:async () => existing, getFolders:async () => [],
      saveFolder:vi.fn().mockResolvedValue({id:'new'}), bulkAddVocabularies:vi.fn()};
    expect(await store.importStarterPack()).toEqual({added:0,skipped:40});
    expect(store.saveFolder).not.toHaveBeenCalled();
    expect(store.bulkAddVocabularies).not.toHaveBeenCalled();
    expect(existing).toEqual(snapshot);
    existing.shift();
    expect(await store.importStarterPack()).toEqual({added:1,skipped:39});
    expect(store.saveFolder).toHaveBeenCalledTimes(1);
    expect(store.bulkAddVocabularies).toHaveBeenCalledExactlyOnceWith([{...STARTER_PACK[0].words[0],folderId:'new'}]);
    expect(existing).toEqual(snapshot.slice(1));
  });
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
