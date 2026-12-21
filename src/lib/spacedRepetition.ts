import { Vocabulary, VocabStatus } from '@/types';

export type Rating = 'forgot' | 'hard' | 'good' | 'easy';

export const RATINGS: readonly Rating[] = ['forgot', 'hard', 'good', 'easy'];

export interface SchedulingState {
  intervalDays: number;
  repetitions: number;
  easeFactor: number;
  /** Phase 2 fields; a missing value means zero. */
  lapses?: number;
  lapseIntervalDays?: number;
  productiveSuccesses?: number;
}

export interface ScheduleOptions {
  /** The card is a same-session repeat (relearn flag): a learning card now earns its date. */
  relearn?: boolean;
  /** Which side the learner produced; productive modes count towards mastery. */
  cardMode?: string | null;
}

export interface ScheduleResult extends Required<SchedulingState> {
  status: VocabStatus;
  /** The card has no date yet and comes back LEARNING_STEP_GAP cards later in this session. */
  learningStep: boolean;
}

export interface SpacedRepetitionResult extends ScheduleResult {
  nextReviewAt: string;
}

const MIN_EASE = 1.3;
const MAX_EASE = 3;
const MAX_INTERVAL_DAYS = 365;
/** Good brings ease back up by this much per answer until it reaches the default again. */
export const EASE_RECOVERY = 0.05;
export const DEFAULT_EASE = 2.5;
/** Share of the old interval a lapsed card returns to once relearned. */
export const LAPSE_KEEP = 0.3;
/** A word counts as mastered once it is scheduled at least this far ahead... */
export const MASTERED_INTERVAL_DAYS = 21;
/** ...and has been produced (not just recognised) at least this many times. */
export const MASTERED_PRODUCTIVE_SUCCESSES = 2;
/** Intervals from here on get a deterministic fuzz of up to 7% on the server, so previews are approximate. */
export const FUZZ_MIN_INTERVAL = 3;
/** Card sides where a Good/Easy answer proves the learner can use the word, not just recognise it. */
export const PRODUCTIVE_CARD_MODES: readonly string[] = ['reverse', 'cloze', 'collocationCloze', 'typing', 'dictation', 'clozeTyping'];
/**
 * How many cards later a Forgot card comes back inside the same session. Mirrors
 * `v_gap := 4` in `record_study_session_review`; Hard never re-queues.
 */
export const RELEARN_GAP: Partial<Record<Rating, number>> = { forgot: 4 };
/** A new card rated Good/Hard returns this many cards later to earn its first day (`v_gap := 10`). */
export const LEARNING_STEP_GAP = 10;

const roundEase = (value: number) => Math.round(value * 100) / 100;

export const isProductiveMode = (mode: string | null | undefined): boolean => Boolean(mode && PRODUCTIVE_CARD_MODES.includes(mode));

/**
 * SM-2 style scheduling with learning steps. This must stay in sync with the
 * `record_vocabulary_review` SQL function (supabase/migrations/20261115090000_phase2_learning_engine.sql),
 * which is the source of truth; this copy powers the interval previews on the buttons.
 * The server also fuzzes intervals of FUZZ_MIN_INTERVAL days or more by up to 7%, which this mirror leaves out.
 */
export function scheduleReview(state: SchedulingState, rating: Rating, options: ScheduleOptions = {}): ScheduleResult {
  const { intervalDays, repetitions, easeFactor } = state;
  let lapses = state.lapses ?? 0;
  let lapseIntervalDays = state.lapseIntervalDays ?? 0;
  let productiveSuccesses = state.productiveSuccesses ?? 0;
  const relearn = Boolean(options.relearn);
  const learning = intervalDays === 0;
  const statusFor = (interval: number, productive: number): VocabStatus =>
    interval >= MASTERED_INTERVAL_DAYS && productive >= MASTERED_PRODUCTIVE_SUCCESSES ? 'mastered' : 'learning';

  // A relearn step on a card that already has a date (another tab scheduled it) leaves it alone.
  if (relearn && !learning) {
    return { intervalDays, repetitions, easeFactor, lapses, lapseIntervalDays, productiveSuccesses, status: statusFor(intervalDays, productiveSuccesses), learningStep: false };
  }

  let nextInterval: number;
  let nextRepetitions: number;
  let nextEase = easeFactor;
  // A learning card earns its first date on the relearn pass; the first pass only re-queues it.
  const graduationInterval = Math.max(1, lapseIntervalDays);

  switch (rating) {
    case 'forgot':
      nextInterval = 0;
      nextRepetitions = 0;
      if (!learning) {
        // Lapse: keep part of the old interval for after relearning.
        lapses += 1;
        lapseIntervalDays = Math.max(1, Math.floor(intervalDays * LAPSE_KEEP));
        nextEase = Math.max(MIN_EASE, easeFactor - 0.2);
      }
      break;
    case 'hard':
      if (learning) {
        // Hard on a learning card behaves like Good without the ease change.
        nextInterval = relearn ? graduationInterval : 0;
        nextRepetitions = relearn ? 1 : 0;
      } else {
        nextInterval = Math.max(intervalDays + 1, Math.round(intervalDays * 1.2));
        nextRepetitions = repetitions + 1;
        nextEase = Math.max(MIN_EASE, easeFactor - 0.15);
      }
      break;
    case 'good':
      // Ease recovery: every Good wins back a little of what lapses took.
      if (nextEase < DEFAULT_EASE) nextEase = Math.min(DEFAULT_EASE, nextEase + EASE_RECOVERY);
      if (learning) {
        nextInterval = relearn ? graduationInterval : 0;
        nextRepetitions = relearn ? 1 : 0;
      } else if (repetitions <= 1) {
        nextInterval = Math.max(3, intervalDays + 1);
        nextRepetitions = repetitions + 1;
      } else {
        nextInterval = Math.max(intervalDays + 1, Math.round(intervalDays * nextEase));
        nextRepetitions = repetitions + 1;
      }
      break;
    case 'easy':
      if (learning) {
        // Easy on a new card skips the learning step; a relearn pass graduates at the lapse interval.
        nextInterval = relearn ? graduationInterval : 4;
        nextRepetitions = 1;
      } else if (repetitions <= 1) {
        nextInterval = Math.max(7, intervalDays + 1);
        nextRepetitions = repetitions + 1;
      } else {
        nextInterval = Math.max(intervalDays + 1, Math.round(intervalDays * nextEase * 1.3));
        nextRepetitions = repetitions + 1;
      }
      nextEase = Math.min(MAX_EASE, nextEase + 0.15);
      break;
  }

  // The stored lapse interval is spent once the card has a date again.
  if (nextInterval >= 1) lapseIntervalDays = 0;
  nextInterval = Math.min(MAX_INTERVAL_DAYS, nextInterval);
  if ((rating === 'good' || rating === 'easy') && !relearn && isProductiveMode(options.cardMode)) productiveSuccesses += 1;

  return {
    intervalDays: nextInterval,
    repetitions: nextRepetitions,
    easeFactor: roundEase(nextEase),
    lapses,
    lapseIntervalDays,
    productiveSuccesses,
    status: statusFor(nextInterval, productiveSuccesses),
    learningStep: nextInterval === 0 && rating !== 'forgot',
  };
}

export function schedulingStateOf(vocab: Vocabulary): SchedulingState {
  return {
    intervalDays: vocab.intervalDays || 0,
    repetitions: vocab.repetitions || 0,
    easeFactor: vocab.easeFactor || DEFAULT_EASE,
    lapses: vocab.lapses || 0,
    lapseIntervalDays: vocab.lapseIntervalDays || 0,
    productiveSuccesses: vocab.productiveSuccesses || 0,
  };
}

export function calculateNextReview(vocab: Vocabulary, rating: Rating, options: ScheduleOptions = {}): SpacedRepetitionResult {
  const next = scheduleReview(schedulingStateOf(vocab), rating, options);
  return {
    ...next,
    nextReviewAt: new Date(Date.now() + next.intervalDays * 24 * 60 * 60 * 1000).toISOString(),
  };
}

/**
 * How many cards later the card returns inside the session after this rating, or
 * undefined when it does not. Mirrors the `v_gap` logic in `record_study_session_review`.
 */
export function sessionRequeueGap(vocab: Vocabulary, rating: Rating, options: RatingLabelOptions): number | undefined {
  if (rating === 'forgot') return RELEARN_GAP.forgot;
  if (options.practiceOnly || options.relearn) return undefined;
  return scheduleReview(schedulingStateOf(vocab), rating).learningStep ? LEARNING_STEP_GAP : undefined;
}

export function formatInterval(days: number, approximate = false): string {
  if (days <= 0) return 'Again today';
  if (days === 1) return '1 day';
  const label = days < 30 ? `${days} days` : days < 365 ? `${Math.round(days / 30)} mo` : '1 year';
  return approximate ? `~${label}` : label;
}

/** Interval label shown under each rating button for the given card; "~" marks intervals the server fuzzes. */
export function previewIntervals(vocab: Vocabulary, options: ScheduleOptions = {}): Record<Rating, string> {
  const state = schedulingStateOf(vocab);
  const label = (rating: Rating) => {
    const { intervalDays } = scheduleReview(state, rating, options);
    return formatInterval(intervalDays, intervalDays >= FUZZ_MIN_INTERVAL);
  };
  return { forgot: label('forgot'), hard: label('hard'), good: label('good'), easy: label('easy') };
}

export interface RatingLabelOptions {
  /** The card is a same-session repeat of a Forgot answer or a learning step. */
  relearn: boolean;
  /** Extra practice: nothing the learner rates touches the schedule. */
  practiceOnly: boolean;
}

const againIn = (cards: number) => `Again in ${cards} cards`;

/**
 * Honest label under each rating button: what happens to this card next, in this
 * session first and on the calendar second. Mirrors `record_study_session_review`:
 * a new card rated Good comes back once more before it earns its first day, a relearn
 * pass on a lapsed card graduates at the kept interval, and a relearn of a card that
 * still has a schedule leaves it alone.
 */
export function ratingLabels(vocab: Vocabulary, options: RatingLabelOptions): Record<Rating, string> {
  const forgot = againIn(RELEARN_GAP.forgot ?? 0);
  if (options.practiceOnly) return { forgot, hard: 'Done', good: 'Done', easy: 'Done' };
  if (options.relearn) {
    const intervals = previewIntervals(vocab, { relearn: true });
    const done = (vocab.intervalDays || 0) === 0 ? intervals.good : 'Done';
    return { forgot, hard: done, good: done, easy: (vocab.intervalDays || 0) === 0 ? intervals.easy : 'Done' };
  }
  const intervals = previewIntervals(vocab);
  const learningStep = scheduleReview(schedulingStateOf(vocab), 'good').learningStep;
  if (learningStep) {
    const afterStep = previewIntervals(vocab, { relearn: true }).good;
    const step = `${againIn(LEARNING_STEP_GAP)} · then ${afterStep}`;
    return { forgot, hard: step, good: step, easy: intervals.easy };
  }
  return { forgot, hard: intervals.hard, good: intervals.good, easy: intervals.easy };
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
  { rating: 'forgot', title: 'Forgot', text: 'Blank or wrong. The card comes back in a few cards; a card that already had a schedule keeps part of it for after relearning.' },
  { rating: 'hard', title: 'Hard', text: 'Recalled slowly or partly. A new card returns in this session. A scheduled card gets a shorter interval than a Good answer.' },
  { rating: 'good', title: 'Good', text: 'Recalled correctly. A new card returns once more in this session before it earns its first day; otherwise it is scheduled for the day shown.' },
  { rating: 'easy', title: 'Easy', text: 'Instant and certain. A longer gap than Good, and the card becomes easier to grow.' },
];
