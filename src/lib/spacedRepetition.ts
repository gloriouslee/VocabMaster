import { Vocabulary, VocabStatus } from '@/types';

export type Rating = 'forgot' | 'hard' | 'good' | 'easy';

export const RATINGS: readonly Rating[] = ['forgot', 'hard', 'good', 'easy'];

export interface SchedulingState {
  intervalDays: number;
  repetitions: number;
  easeFactor: number;
}

export interface SpacedRepetitionResult extends SchedulingState {
  nextReviewAt: string;
  status: VocabStatus;
}

const MIN_EASE = 1.3;
const MAX_EASE = 3;
const MAX_INTERVAL_DAYS = 365;
/** A word counts as mastered once it is scheduled at least this far ahead. */
export const MASTERED_INTERVAL_DAYS = 21;
/**
 * How many cards later a Forgot/Hard card comes back inside the same session. Mirrors
 * `case when p_rating = 'forgot' then 4 else 7 end` in `record_study_session_review`.
 */
export const RELEARN_GAP: Partial<Record<Rating, number>> = { forgot: 4, hard: 7 };

const roundEase = (value: number) => Math.round(value * 100) / 100;

/**
 * SM-2 style scheduling. This must stay in sync with the `record_vocabulary_review`
 * SQL function (supabase/migrations/20261103143035_persist_relearning.sql), which is
 * the source of truth; this copy powers the interval previews on the buttons.
 */
export function scheduleReview(state: SchedulingState, rating: Rating): SchedulingState & { status: VocabStatus } {
  const { intervalDays, repetitions, easeFactor } = state;
  let nextInterval: number;
  let nextEase = easeFactor;

  switch (rating) {
    case 'forgot':
      return {
        intervalDays: 0,
        repetitions: 0,
        easeFactor: roundEase(Math.max(MIN_EASE, easeFactor - 0.2)),
        status: 'learning',
      };
    case 'hard':
      nextInterval = repetitions === 0 || intervalDays < 1 ? 1 : Math.max(intervalDays + 1, Math.round(intervalDays * 1.2));
      nextEase = Math.max(MIN_EASE, easeFactor - 0.15);
      break;
    case 'good':
      nextInterval = repetitions === 0 ? 1 : repetitions === 1 ? Math.max(3, intervalDays + 1) : Math.max(intervalDays + 1, Math.round(intervalDays * easeFactor));
      break;
    case 'easy':
      nextInterval = repetitions === 0 ? 4 : repetitions === 1 ? Math.max(7, intervalDays + 1) : Math.max(intervalDays + 1, Math.round(intervalDays * easeFactor * 1.3));
      nextEase = Math.min(MAX_EASE, easeFactor + 0.15);
      break;
  }

  nextInterval = Math.min(MAX_INTERVAL_DAYS, nextInterval);
  return {
    intervalDays: nextInterval,
    repetitions: repetitions + 1,
    easeFactor: roundEase(nextEase),
    status: nextInterval >= MASTERED_INTERVAL_DAYS ? 'mastered' : 'learning',
  };
}

export function calculateNextReview(vocab: Vocabulary, rating: Rating): SpacedRepetitionResult {
  const next = scheduleReview(
    {
      intervalDays: vocab.intervalDays || 0,
      repetitions: vocab.repetitions || 0,
      easeFactor: vocab.easeFactor || 2.5,
    },
    rating,
  );
  return {
    ...next,
    nextReviewAt: new Date(Date.now() + next.intervalDays * 24 * 60 * 60 * 1000).toISOString(),
  };
}

export function formatInterval(days: number): string {
  if (days <= 0) return 'Again today';
  if (days === 1) return '1 day';
  if (days < 30) return `${days} days`;
  if (days < 365) return `${Math.round(days / 30)} mo`;
  return '1 year';
}

/** Interval label shown under each rating button for the given card. */
export function previewIntervals(vocab: Vocabulary): Record<Rating, string> {
  const state = {
    intervalDays: vocab.intervalDays || 0,
    repetitions: vocab.repetitions || 0,
    easeFactor: vocab.easeFactor || 2.5,
  };
  return {
    forgot: formatInterval(scheduleReview(state, 'forgot').intervalDays),
    hard: formatInterval(scheduleReview(state, 'hard').intervalDays),
    good: formatInterval(scheduleReview(state, 'good').intervalDays),
    easy: formatInterval(scheduleReview(state, 'easy').intervalDays),
  };
}

export interface RatingLabelOptions {
  /** The card is a same-session repeat of a Forgot/Hard answer. */
  relearn: boolean;
  /** Extra practice: nothing the learner rates touches the schedule. */
  practiceOnly: boolean;
}

const againIn = (rating: Rating) => `Again in ${RELEARN_GAP[rating]} cards`;

/**
 * Honest label under each rating button: what happens to this card next, in this
 * session first and on the calendar second. Mirrors `record_study_session_review`:
 * a relearn Good/Easy on a lapsed card (interval 0) earns a one-day check, while a
 * relearn of a card that still has a schedule leaves it alone.
 */
export function ratingLabels(vocab: Vocabulary, options: RatingLabelOptions): Record<Rating, string> {
  if (options.practiceOnly) return { forgot: againIn('forgot'), hard: againIn('hard'), good: 'Done', easy: 'Done' };
  if (options.relearn) {
    const done = (vocab.intervalDays || 0) === 0 ? '1 day' : 'Done';
    return { forgot: againIn('forgot'), hard: againIn('hard'), good: done, easy: done };
  }
  const intervals = previewIntervals(vocab);
  return {
    forgot: againIn('forgot'),
    hard: `${RELEARN_GAP.hard} cards later · then ${intervals.hard}`,
    good: intervals.good,
    easy: intervals.easy,
  };
}

/** Local-only counter of rated cards; the rating guide hides once it reaches RATING_HELP_CARDS. */
export const RATING_HELP_KEY = 'vocabmaster.ratingHelpSeen';
export const RATING_HELP_CARDS = 10;

/** The stored counter as a number; anything missing or unreadable counts as zero cards seen. */
export function ratingHelpCount(stored: string | null): number {
  const count = Number(stored);
  return Number.isFinite(count) ? count : 0;
}

/** Whether the guide explaining the four buttons should still be shown, given the stored counter. */
export function ratingHelpVisible(stored: string | null): boolean {
  return ratingHelpCount(stored) < RATING_HELP_CARDS;
}

export const RATING_HELP: ReadonlyArray<{ rating: Rating; title: string; text: string }> = [
  { rating: 'forgot', title: 'Forgot', text: 'Blank or wrong. The card comes back in a few cards and its schedule starts over.' },
  { rating: 'hard', title: 'Hard', text: 'Recalled, but slowly or only partly. It comes back later in this session and its next gap grows only a little.' },
  { rating: 'good', title: 'Good', text: 'Recalled correctly. The card is scheduled for the day shown on the button.' },
  { rating: 'easy', title: 'Easy', text: 'Instant and certain. A longer gap than Good, and the card becomes easier to grow.' },
];
