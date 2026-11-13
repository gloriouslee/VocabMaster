import { Vocabulary } from '@/types';
import { looseKey } from './normalizeWord';
import type { Rating } from './spacedRepetition';

export type CardMode = 'classic' | 'reverse' | 'cloze' | 'typing';
export type StudyMode = CardMode | 'mixed';

export const STUDY_MODE_LABELS: Record<StudyMode, string> = {
  mixed: 'Mixed (recommended)',
  classic: 'Word → meaning',
  reverse: 'Meaning → word',
  cloze: 'Fill in the blank',
  typing: 'Type the word',
};

/** One-line reminder of which direction the learner has to recall on this card. */
export const CARD_MODE_DIRECTION: Record<CardMode, string> = {
  classic: 'Recall: word → meaning',
  reverse: 'Recall: meaning → word',
  cloze: 'Recall: sentence → word',
  typing: 'Recall: meaning → word, typed',
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches the word (and simple inflections for single words) inside its example. */
function wordPattern(word: string): RegExp {
  const parts = word.trim().split(/\s+/).map(escapeRegExp);
  const body = parts.length === 1 ? `${parts[0]}\\w{0,3}` : parts.join('\\s+');
  return new RegExp(`\\b${body}\\b`, 'i');
}

/** Returns the example with the target word replaced by a blank, or null if it does not appear. */
export function maskExample(vocab: Vocabulary): string | null {
  if (!vocab.example) return null;
  const pattern = wordPattern(vocab.word);
  return pattern.test(vocab.example) ? vocab.example.replace(pattern, '_____') : null;
}

export interface ExamplePart {
  text: string;
  /** True for the pieces that are the target word (or an inflection of it). */
  isWord: boolean;
}

/**
 * Splits the example into plain text and occurrences of the word, so screens can
 * highlight the word in place (and show a cloze sentence filled in after the reveal).
 * Without an example this is empty; without a match it is the whole sentence, unmarked.
 */
export function splitExample(vocab: Vocabulary): ExamplePart[] {
  const example = vocab.example?.trim();
  if (!example) return [];
  const pattern = new RegExp(wordPattern(vocab.word).source, 'gi');
  const parts: ExamplePart[] = [];
  let cursor = 0;
  for (const match of example.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) parts.push({ text: example.slice(cursor, start), isWord: false });
    parts.push({ text: match[0], isWord: true });
    cursor = start + match[0].length;
  }
  if (cursor < example.length) parts.push({ text: example.slice(cursor), isWord: false });
  return parts;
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
 * repetitions 0-1 are recognition (classic), 2-3 are production (reverse or cloze),
 * and from 4 on about 60% are typed. The choice is a stable hash of the card and its
 * repetition count so the same card does not flip formats between renders.
 */
export function pickCardMode(vocab: Vocabulary, mode: StudyMode, options: PickCardModeOptions = {}): CardMode {
  const repetitions = vocab.repetitions || 0;
  const roll = hash(`${vocab.id}:${repetitions}`);
  const production: CardMode = roll % 2 === 0 ? 'cloze' : 'reverse';
  let resolved: CardMode;
  if (mode !== 'mixed') resolved = mode;
  else if (repetitions < 2) resolved = 'classic';
  else if (repetitions < TYPING_FROM_REPETITIONS) resolved = production;
  else resolved = roll % 100 < TYPING_SHARE * 100 ? 'typing' : production;
  if (mode === 'mixed' && options.relearn && resolved === 'classic') resolved = 'reverse';
  if (resolved === 'cloze' && !maskExample(vocab)) return 'reverse';
  return resolved;
}
