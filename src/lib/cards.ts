import { Vocabulary } from '@/types';
import { looseKey } from './normalizeWord';
import { calculateNextReview, type Rating } from './spacedRepetition';

/** `collocationCloze` is also the `card_mode` sent to the server, so the name must stay stable. */
export type CardMode = 'classic' | 'reverse' | 'cloze' | 'collocationCloze' | 'typing';
export type StudyMode = CardMode | 'mixed';

export const STUDY_MODE_LABELS: Record<StudyMode, string> = {
  mixed: 'Mixed (recommended)',
  classic: 'Word → meaning',
  reverse: 'Meaning → word',
  cloze: 'Fill in the blank',
  collocationCloze: 'Complete the collocation',
  typing: 'Type the word',
};

/** One-line reminder of which direction the learner has to recall on this card. */
export const CARD_MODE_DIRECTION: Record<CardMode, string> = {
  classic: 'Recall: word → meaning',
  reverse: 'Recall: meaning → word',
  cloze: 'Recall: sentence → word',
  collocationCloze: 'Recall: collocation → word',
  typing: 'Recall: meaning → word, typed',
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BLANK = '_____';

// Bound matches to known forms. An arbitrary suffix can turn "art" into "artist".
const IRREGULAR: Record<string, string> = {
  be: 'am is are was were been being', have: 'has had having', do: 'does did done doing',
  go: 'goes went gone going', make: 'makes made making', take: 'takes took taken taking',
  get: 'gets got gotten getting', give: 'gives gave given giving', come: 'comes came coming',
  see: 'sees saw seen seeing', say: 'says said saying', tell: 'tells told telling',
  write: 'writes wrote written writing', read: 'reads reading', know: 'knows knew known knowing',
  think: 'thinks thought thinking', speak: 'speaks spoke spoken speaking', buy: 'buys bought buying',
  bring: 'brings brought bringing', teach: 'teaches taught teaching', learn: 'learns learnt learned learning',
  find: 'finds found finding', leave: 'leaves left leaving', feel: 'feels felt feeling',
  run: 'runs ran running', grow: 'grows grew grown growing', become: 'becomes became becoming',
  build: 'builds built building', lead: 'leads led leading', choose: 'chooses chose chosen choosing',
  rise: 'rises rose risen rising', drive: 'drives drove driven driving', break: 'breaks broke broken breaking',
  eat: 'eats ate eaten eating', drink: 'drinks drank drunk drinking', begin: 'begins began begun beginning',
  person: 'people persons', child: 'children', woman: 'women', man: 'men', foot: 'feet', tooth: 'teeth',
  analysis: 'analyses', crisis: 'crises', criterion: 'criteria', phenomenon: 'phenomena', mouse: 'mice',
};

function forms(base: string): string[] {
  if (!/^[a-z]+$/.test(base)) return [base];
  if (Object.hasOwn(IRREGULAR, base)) return [base, ...IRREGULAR[base].split(' ')];
  const y = /[^aeiou]y$/.test(base);
  const doubled = /^[^aeiou]*[aeiou][bdgmnprt]$/.test(base) || /(?:admit|commit|occur|prefer|regret|refer|submit)$/.test(base);
  const stem = doubled ? base + base.slice(-1) : base;
  return [
    base,
    y ? base.slice(0, -1) + 'ies' : base + (/(?:s|x|z|ch|sh)$/.test(base) ? 'es' : 's'),
    y ? base.slice(0, -1) + 'ied' : base.endsWith('e') ? base + 'd' : stem + 'ed',
    (base.endsWith('ie') ? base.slice(0, -2) + 'y' : stem.replace(/([^e])e$/, '$1')) + 'ing',
  ];
}

function wordPattern(word: string): RegExp {
  const parts = word.trim().toLowerCase().split(/\s+/);
  const variants = parts.length === 1 ? forms(parts[0]) : [parts.join(' ')];
  const body = variants.map(value => value.split(' ').map(escapeRegExp).join('\\s+')).join('|');
  return new RegExp('(?<![\\p{L}\\p{N}_])(?:' + body + ')(?![\\p{L}\\p{N}_])', 'iu');
}

/** Keep the actual span so a blank for "peers" cannot be graded against "peer". */
export function exampleGap(vocab: Pick<Vocabulary, 'word' | 'example'>): { prompt: string; answer: string } | null {
  if (!vocab.example || !vocab.word.trim()) return null;
  const match = wordPattern(vocab.word).exec(vocab.example);
  if (!match) return null;
  const answer = match[0];
  return {
    prompt: vocab.example.slice(0, match.index) + BLANK + vocab.example.slice(match.index + answer.length),
    answer,
  };
}

export function maskExample(vocab: Pick<Vocabulary, 'word' | 'example'>): string | null {
  return exampleGap(vocab)?.prompt ?? null;
}

/** Collocation cues shown on one card; more would give the word away without adding recall. */
export const MAX_COLLOCATION_CUES = 3;

export interface CollocationCue {
  /** The collocation as stored, e.g. "heavy rain". */
  full: string;
  /** The same with the word blanked out, e.g. "heavy _____". */
  masked: string;
}

/**
 * The word's collocations that contain the word itself, in stored order, each with a
 * blanked-out form for the prompt side. Empty when none can be masked, which is when
 * the collocation cloze card falls back to a plain reverse card.
 */
export function collocationCues(vocab: Vocabulary): CollocationCue[] {
  const pattern = wordPattern(vocab.word);
  return (vocab.collocations || [])
    .filter((collocation) => pattern.test(collocation))
    .slice(0, MAX_COLLOCATION_CUES)
    .map((full) => ({ full, masked: full.replace(pattern, BLANK) }));
}

/** Just the blanked-out cues, e.g. ["heavy _____", "_____ forecast"]. */
export function maskCollocations(vocab: Vocabulary): string[] {
  return collocationCues(vocab).map((cue) => cue.masked);
}

export interface ExamplePart {
  text: string;
  /** True for the pieces that are the target word (or an inflection of it). */
  isWord: boolean;
}

/**
 * Splits a text into plain pieces and occurrences of the word, so screens can highlight
 * the word in place. Empty for blank text; the whole text, unmarked, when the word is absent.
 */
export function splitByWord(text: string | undefined, word: string): ExamplePart[] {
  const trimmed = text?.trim();
  if (!trimmed) return [];
  const pattern = new RegExp(wordPattern(word).source, 'giu');
  const parts: ExamplePart[] = [];
  let cursor = 0;
  for (const match of trimmed.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) parts.push({ text: trimmed.slice(cursor, start), isWord: false });
    parts.push({ text: match[0], isWord: true });
    cursor = start + match[0].length;
  }
  if (cursor < trimmed.length) parts.push({ text: trimmed.slice(cursor), isWord: false });
  return parts;
}

/** The example sentence split around the word (and shown filled in after a cloze reveal). */
export function splitExample(vocab: Pick<Vocabulary, 'word' | 'example'>): ExamplePart[] {
  return splitByWord(vocab.example, vocab.word);
}

/** Case-, spacing- and accent-insensitive, so a phone keyboard without diacritics is not marked wrong. */
export function isCorrectAnswer(input: string, vocab: Vocabulary): boolean {
  return looseKey(input) === looseKey(vocab.word);
}

/** What happened on a typing card before the answer was revealed. */
export type TypedOutcome = 'correct' | 'wrong' | 'skipped';

/**
 * Ratings the learner may not pick after a typing attempt. A wrong answer cannot be
 * Good or Easy, and "I don't know" is a Forgot, so only Forgot stays open.
 */
export function lockedRatings(outcome: TypedOutcome | null): ReadonlySet<Rating> {
  if (outcome === 'wrong') return new Set<Rating>(['good', 'easy']);
  if (outcome === 'skipped') return new Set<Rating>(['hard', 'good', 'easy']);
  return new Set<Rating>();
}

/** The rating to highlight after a typing attempt, or null when nothing was typed. */
export function suggestedRating(outcome: TypedOutcome | null): Rating | null {
  if (outcome === 'correct') return 'good';
  if (outcome === 'wrong' || outcome === 'skipped') return 'forgot';
  return null;
}

function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index += 1) result = (result * 31 + value.charCodeAt(index)) >>> 0;
  return result;
}

/** Share of mature cards (repetitions >= TYPING_FROM_REPETITIONS) shown as typing in mixed mode. */
export const TYPING_SHARE = 0.6;
export const TYPING_FROM_REPETITIONS = 4;

export interface PickCardModeOptions {
  /** Same-session repeat of a Forgot/Hard answer: always ask for the word, never show it. */
  relearn?: boolean;
}

/**
 * Picks how a card is presented. Mixed mode climbs a ladder with the card's maturity:
 * repetitions 0-1 are recognition (classic), 2-3 are production (reverse, cloze, or a
 * collocation cloze when the word has collocations), and from 4 on about 60% are typed.
 * The choice is a stable hash of the card and its repetition count so the same card
 * does not flip formats between renders.
 */
export function pickCardMode(vocab: Vocabulary, mode: StudyMode, options: PickCardModeOptions = {}): CardMode {
  const repetitions = vocab.repetitions || 0;
  const roll = hash(`${vocab.id}:${repetitions}`);
  const hasCollocationCue = maskCollocations(vocab).length > 0;
  const production: CardMode = hasCollocationCue
    ? (['cloze', 'reverse', 'collocationCloze'] as const)[roll % 3]
    : roll % 2 === 0 ? 'cloze' : 'reverse';
  let resolved: CardMode;
  if (mode !== 'mixed') resolved = mode;
  else if (repetitions < 2) resolved = 'classic';
  else if (repetitions < TYPING_FROM_REPETITIONS) resolved = production;
  else resolved = roll % 100 < TYPING_SHARE * 100 ? 'typing' : production;
  if (mode === 'mixed' && options.relearn && resolved === 'classic') resolved = 'reverse';
  if (resolved === 'cloze' && !maskExample(vocab)) return 'reverse';
  if (resolved === 'collocationCloze' && !hasCollocationCue) return 'reverse';
  return resolved;
}

/** A card in the session queue; `relearn` marks a same-session repeat the server also expects. */
export interface QueuedCard {
  vocab: Vocabulary;
  relearn: boolean;
  /** The repeat is a learning step (a new card rated Good/Hard), not a Forgot; it earns the card's first day. */
  learningStep?: boolean;
}

export interface ApplyRatingOptions {
  relearn: boolean;
  cardMode: CardMode;
}

/**
 * The card as the server will store it after this rating, computed locally so the
 * deck can show the right labels and leech badge on a same-session repeat before the
 * round trip completes. `nextReviewAt` is approximate (the server adds fuzz).
 */
export function applyRatingLocally(vocab: Vocabulary, rating: Rating, options: ApplyRatingOptions): Vocabulary {
  const next = calculateNextReview(vocab, rating, options);
  return {
    ...vocab,
    status: next.status,
    nextReviewAt: next.nextReviewAt,
    intervalDays: next.intervalDays,
    repetitions: next.repetitions,
    easeFactor: next.easeFactor,
    lapses: next.lapses,
    lapseIntervalDays: next.lapseIntervalDays,
    productiveSuccesses: next.productiveSuccesses,
    lastReviewedAt: new Date().toISOString(),
  };
}

/** A card whose lapses reached the leech threshold; `null` means pausing is turned off. */
export function reachesLeechThreshold(before: Vocabulary, after: Vocabulary, threshold: number | null): boolean {
  return threshold !== null && after.lapses > before.lapses && after.lapses >= threshold;
}

export interface SendQueue<T> {
  /** Appends a job; it is sent after everything already queued, never in parallel. */
  push(job: T): void;
  /** Resolves true once every queued job is sent, false if a send failed (later jobs were dropped). */
  settle(): Promise<boolean>;
  /** Jobs waiting or in flight. */
  size(): number;
}

/**
 * Sends ratings one after another without making the learner wait for each round trip.
 * The server rejects a rating whose expected index is stale, so after a failure every job
 * behind it is dropped and `onFailure` gets the failed job to rewind the deck to.
 */
export function createSendQueue<T>(send: (job: T) => Promise<unknown>, onFailure: (job: T, error: unknown) => void): SendQueue<T> {
  let jobs: T[] = [];
  let running: Promise<boolean> | null = null;
  let inFlight = 0;

  const drain = async (): Promise<boolean> => {
    try {
      while (jobs.length > 0) {
        const job = jobs.shift() as T;
        inFlight = 1;
        try {
          await send(job);
        } catch (error) {
          jobs = [];
          onFailure(job, error);
          return false;
        } finally {
          inFlight = 0;
        }
      }
      return true;
    } finally {
      // Runs synchronously before the promise settles, so a push right after sees the queue idle.
      running = null;
    }
  };

  return {
    push(job) {
      jobs.push(job);
      if (!running) running = drain();
    },
    settle() {
      return running ?? Promise.resolve(true);
    },
    size() {
      return jobs.length + inFlight;
    },
  };
}

/** Time spent with the deck on screen; pauses while the tab is hidden so a break is not counted. */
export interface ActiveClock {
  activeMs: number;
  /** Timestamp the current running stretch began, or null while paused. */
  runningSince: number | null;
}

export function startClock(now: number, running = true): ActiveClock {
  return { activeMs: 0, runningSince: running ? now : null };
}

export function pauseClock(clock: ActiveClock, now: number): ActiveClock {
  if (clock.runningSince === null) return clock;
  return { activeMs: clock.activeMs + Math.max(0, now - clock.runningSince), runningSince: null };
}

export function resumeClock(clock: ActiveClock, now: number): ActiveClock {
  return clock.runningSince === null ? { ...clock, runningSince: now } : clock;
}

export function activeMs(clock: ActiveClock, now: number): number {
  return clock.activeMs + (clock.runningSince === null ? 0 : Math.max(0, now - clock.runningSince));
}

/**
 * Words the learner rated Forgot this session, each once in the order they were first
 * missed. Relearn entries are the repeats the deck inserted for those ratings, so they
 * are the record of what went wrong (and an undo removes them again). Learning steps
 * are repeats too, but of a card that was recalled, so they are left out.
 */
export function wordsToRevisit(items: ReadonlyArray<QueuedCard>): Vocabulary[] {
  const seen = new Set<string>();
  const words: Vocabulary[] = [];
  for (const item of items) {
    if (!item.relearn || item.learningStep || seen.has(item.vocab.id)) continue;
    seen.add(item.vocab.id);
    words.push(item.vocab);
  }
  return words;
}

/** Link to a quiz limited to these words; the quiz page reads `ids`. */
export function quizLink(ids: readonly string[]): string {
  // Ids are uuids, so a plain comma list stays readable and needs no encoding.
  return `/quiz?ids=${ids.join(',')}`;
}
