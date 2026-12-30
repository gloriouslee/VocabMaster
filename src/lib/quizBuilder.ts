import { DashboardWord, WeakWordStats } from '@/types';
import type { QuizReviewOutcome } from './storage';
import { shuffle } from './shuffle';
import { senseKey } from './content';
import { exampleGap, maskExample } from './cards';
import { looseKey, normalizeWord } from './normalizeWord';
import { canSpeak } from './speech';

export type QuizQuestionType = 'mcq' | 'reverse' | 'cloze' | 'typing' | 'listening' | 'dictation' | 'clozeTyping';
export type QuizFormat = 'mixed' | QuizQuestionType;
export type QuizSource = 'random' | 'weak' | 'due' | 'mastered';

export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  subPrompt?: string;
  /** Text read aloud for listening and dictation questions. */
  audioText?: string;
  /** Extra help shown only after the learner asks for it ("Show hint"). */
  hint?: string;
  correctAnswer: string;
  /** Empty for typed questions. */
  options: string[];
  vocab: DashboardWord;
}

/** Question types answered by typing instead of choosing an option. */
const TYPED_TYPES: ReadonlySet<QuizQuestionType> = new Set(['typing', 'dictation', 'clozeTyping']);
/** Question types that only work when the device can read the word aloud. */
const SPEECH_TYPES: ReadonlySet<QuizQuestionType> = new Set(['listening', 'dictation']);

export function isTypedType(type: QuizQuestionType): boolean {
  return TYPED_TYPES.has(type);
}

/** True for formats that need text-to-speech (see canSpeak in speech.ts). */
export function needsSpeech(format: QuizFormat): boolean {
  return format !== 'mixed' && SPEECH_TYPES.has(format);
}

export interface QuizAnswer {
  adaptive?: import('./adaptive').Trial[];
  question: QuizQuestion;
  selectedAnswer: string;
  isCorrect: boolean;
  hinted?: boolean;
  flagged?: boolean;
}

export const FORMAT_LABELS: Record<QuizFormat, string> = {
  mixed: 'Mixed (matched to how well you know each word)',
  mcq: 'Multiple choice (English → Vietnamese)',
  reverse: 'Reverse (Vietnamese → English)',
  cloze: 'Fill in the blank',
  typing: 'Type the word',
  listening: 'Listening (hear it, pick the spelling)',
  dictation: 'Dictation (hear it, type it)',
  clozeTyping: 'Fill in the blank, typed',
};

export const SOURCE_LABELS: Record<QuizSource, string> = {
  random: 'Random words',
  weak: 'My weak words',
  due: 'Words due for review',
  mastered: 'Check mastered words',
};

/** Question-count choices offered in the quiz setup (0 = every matching word). */
export const COUNT_OPTIONS = [5, 10, 15, 20, 30, 0] as const;

/** Smallest question-count option that covers `wordCount` words, or "all" (0) when none is large enough. */
export function quizCountFor(wordCount: number): number {
  return COUNT_OPTIONS.find((option) => option > 0 && option >= wordCount) ?? 0;
}

export const TYPE_LABELS: Record<QuizQuestionType, string> = {
  mcq: 'Multiple choice',
  reverse: 'Reverse translation',
  cloze: 'Fill in the blank',
  typing: 'Type the word',
  listening: 'Listening',
  dictation: 'Dictation',
  clozeTyping: 'Typed blank',
};

/**
 * Per-word weakness signals from `StorageService.getWeakWordStats()`: only words with a
 * lapse in the last 60 days or an open quiz mistake have an entry.
 */
export type WeaknessInfo = ReadonlyMap<string, WeakWordStats>;

export const NO_WEAKNESS_INFO: WeaknessInfo = new Map();

// Mixed mode climbs this ladder as a word matures: recognise it, then produce it with help
// (dictation gives the sound and asks for the spelling), then recall it unaided.
const RECOGNITION_TYPES: QuizQuestionType[] = ['mcq', 'listening'];
const PRODUCTION_TYPES: QuizQuestionType[] = ['reverse', 'cloze', 'dictation'];
const RECALL_TYPES: QuizQuestionType[] = ['typing', 'clozeTyping'];

export type RecallStage = 'recognise' | 'produce' | 'recall';

/** How far along the learner is with a word, which decides how demanding its question may be. */
export function recallStage(vocab: DashboardWord): RecallStage {
  if (vocab.status === 'mastered' || vocab.intervalDays >= 7) return 'recall';
  if (vocab.status === 'new' || vocab.repetitions < 2) return 'recognise';
  return 'produce';
}

/**
 * Typed answers are compared case-, spacing- and accent-insensitively ("cafe" counts for
 * "café", "giam nhe" for "giảm nhẹ"); choice questions must match the option exactly.
 */
export function isAnswerCorrect(question: QuizQuestion, selected: string): boolean {
  return isTypedType(question.type)
    ? looseKey(selected) === looseKey(question.correctAnswer)
    : selected === question.correctAnswer;
}

/** One insertion, deletion, or substitution away after loose normalization. */
export function isNearSpelling(question: QuizQuestion, selected: string): boolean {
  if (!isTypedType(question.type)) return false;
  const first = looseKey(selected);
  const second = looseKey(question.correctAnswer);
  if (first === second || first.length < 4 || second.length < 4 || /\s/.test(first) || /\s/.test(second) || Math.abs(first.length - second.length) > 1) return false;
  let left = 0;
  let right = 0;
  let edits = 0;
  while (left < first.length && right < second.length) {
    if (first[left] === second[right]) { left += 1; right += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (first.length > second.length) left += 1;
    else if (second.length > first.length) right += 1;
    else { left += 1; right += 1; }
  }
  if (left < first.length || right < second.length) edits += 1;
  return edits === 1;
}

const isDue = (vocab: DashboardWord, now: number) => vocab.status !== 'new' && new Date(vocab.nextReviewAt).getTime() <= now;

export function dedupeWords(words: DashboardWord[]): DashboardWord[] {
  const seen = new Set<string>();
  return words.filter((word) => {
    if (word.suspendedAt) return false;
    const key = senseKey(word);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Lapses still held against a word: each Good since the last lapse forgives one. */
export function effectiveLapses(stats: WeakWordStats | undefined): number {
  if (!stats) return 0;
  return Math.max(0, stats.recentLapses - stats.goodStreakSinceLapse);
}

/**
 * Higher means the learner struggles more with this word. Only lapses from the last
 * 60 days count, and a run of Good answers since the last lapse cancels them one by
 * one, so an old slip does not keep a word on the list. Being overdue only adds to a
 * word that has slipped at least once; on its own it is a scheduling matter, not weakness.
 */
export function weaknessScore(word: DashboardWord, info: WeaknessInfo, now = Date.now()): number {
  const stats = info.get(word.id);
  const lapses = effectiveLapses(stats);
  const mistakes = stats?.openMistakes || 0;
  const easePenalty = Math.max(0, 2.5 - (word.easeFactor || 2.5));
  const slipped = lapses > 0 || mistakes > 0;
  const overdue = slipped && word.status !== 'new' && new Date(word.nextReviewAt).getTime() <= now ? 0.5 : 0;
  return lapses * 2 + mistakes * 3 + easePenalty * 2 + overdue;
}

/** Score above which a word counts as weak (see `selectTargets` and the Weak Words page). */
export const WEAK_THRESHOLD = 0.5;

/** Weak-word criteria for a quiz; a paused (leech) word is out of the weak list until it is resumed. */
export function isWeakForQuiz(word: DashboardWord, info: WeaknessInfo, now = Date.now()): boolean {
  return !word.suspendedAt && weaknessScore(word, info, now) > WEAK_THRESHOLD;
}

/** Due for a quiz: scheduled, overdue and not paused, the same rule the study side uses. */
export function isDueForQuiz(word: DashboardWord, now = Date.now()): boolean {
  return !word.suspendedAt && isDue(word, now);
}

export function selectTargets(pool: DashboardWord[], source: QuizSource, count: number, info: WeaknessInfo): DashboardWord[] {
  const now = Date.now();
  const shuffled = shuffle(pool.filter((word) => !word.suspendedAt));
  let ordered: DashboardWord[];
  switch (source) {
    case 'weak': {
      const scored = shuffled.filter((word) => isWeakForQuiz(word, info, now)).map((word) => ({ word, score: weaknessScore(word, info, now) }));
      ordered = scored.sort((a, b) => b.score - a.score).map((item) => item.word);
      break;
    }
    case 'due':
      ordered = shuffled
        .filter((word) => isDueForQuiz(word, now))
        .sort((a, b) => new Date(a.nextReviewAt).getTime() - new Date(b.nextReviewAt).getTime());
      break;
    case 'mastered':
      ordered = shuffled.filter((word) => word.status === 'mastered');
      break;
    default:
      ordered = shuffled;
  }
  return count > 0 ? ordered.slice(0, count) : ordered;
}

function bigrams(text: string): Set<string> {
  const result = new Set<string>();
  for (let index = 0; index < text.length - 1; index += 1) result.add(text.slice(index, index + 2));
  return result;
}

/** Dice coefficient on character pairs: 1 means identical, 0 means nothing in common. */
function diceSimilarity(a: string, b: string): number {
  const first = bigrams(a);
  const second = bigrams(b);
  if (first.size === 0 || second.size === 0) return 0;
  let shared = 0;
  first.forEach((pair) => { if (second.has(pair)) shared += 1; });
  return (2 * shared) / (first.size + second.size);
}

function spellingSimilarity(a: string, b: string): number {
  return diceSimilarity(normalizeWord(a).replace(/\s/g, ''), normalizeWord(b).replace(/\s/g, ''));
}

/** Only the sound sequence: slashes, brackets, syllable dots and stress marks are not sounds. */
function phoneticKey(phonetic: string): string {
  return normalizeWord(phonetic).replace(/[/[\]().ˈˌ\s]/g, '');
}

/** How alike two words sound, judged by their phonetics when both have one, else by spelling. */
function soundSimilarity(a: DashboardWord, b: DashboardWord): number {
  const first = a.phonetic ? phoneticKey(a.phonetic) : '';
  const second = b.phonetic ? phoneticKey(b.phonetic) : '';
  return first && second ? diceSimilarity(first, second) : spellingSimilarity(a.word, b.word);
}

// CEFR levels mapped onto the IELTS scale, so a "B2" word can be compared with a "Band 6.5" one.
const CEFR_BANDS: Record<string, number> = { A1: 3, A2: 4, B1: 5, B2: 6, C1: 7, C2: 8 };

/** Numeric IELTS band for a level label such as "Band 7.0", "7.5", "band7" or "B2"; null when unknown. */
export function levelBand(level?: string | null): number | null {
  if (!level) return null;
  const text = level.trim().toUpperCase();
  const cefr = text.match(/\b([ABC][12])\b/);
  if (cefr) return CEFR_BANDS[cefr[1]];
  const numeric = text.match(/(\d+(?:\.\d+)?)/);
  if (!numeric) return null;
  const band = Number(numeric[1]);
  return band >= 1 && band <= 9 ? band : null;
}

/** Reward distractors at the same level and discourage ones more than a band away. */
function bandAffinity(a: number | null, b: number | null): number {
  if (a === null || b === null) return 0;
  const gap = Math.abs(a - b);
  if (gap === 0) return 1;
  return gap > 1 + 1e-9 ? -0.5 : 0;
}

/**
 * Picks wrong options that look plausible: same word type, topic and level, similar
 * length, and (for word options) similar spelling or sound, so they cannot be ruled out at a glance.
 * A candidate that shares the prompt (a synonym with the same meaning, or the same word in
 * another sense) would be a second correct answer, so it is never offered.
 */
export function pickDistractors(
  vocab: DashboardWord,
  pool: DashboardWord[],
  field: 'meaning' | 'word',
  count = 3,
  options: { /** Rank word options by how they sound (listening) instead of how they are spelt. */ bySound?: boolean } = {},
): string[] {
  const correctKey = normalizeWord(vocab[field]);
  const promptField = field === 'word' ? 'meaning' : 'word';
  const promptKey = normalizeWord(vocab[promptField]);
  const band = levelBand(vocab.level);
  const candidates = new Map<string, { text: string; score: number }>();
  for (const other of pool) {
    if (other.suspendedAt || other.id === vocab.id) continue;
    const text = other[field].trim();
    const key = normalizeWord(text);
    if (!key || key === correctKey || candidates.has(key)) continue;
    if (normalizeWord(other[promptField]) === promptKey) continue;
    const lengthGap = Math.abs(text.length - vocab[field].length) / Math.max(text.length, vocab[field].length, 1);
    let similarity = 0;
    if (field === 'word') similarity = options.bySound ? soundSimilarity(other, vocab) : spellingSimilarity(text, vocab.word);
    const score =
      (other.wordType === vocab.wordType ? 2 : 0) +
      (other.folderId && other.folderId === vocab.folderId ? 1 : 0) +
      bandAffinity(levelBand(other.level), band) -
      lengthGap * 1.5 +
      similarity * 3 +
      Math.random() * 0.8;
    candidates.set(key, { text, score });
  }
  return [...candidates.values()].sort((a, b) => b.score - a.score).slice(0, count).map((item) => item.text);
}

export interface TypeForOptions {
  /** False when the device cannot read words aloud: listening and dictation are swapped for silent types. */
  speech?: boolean;
}

/**
 * Question type for a word. Mixed mode follows the word's recall stage; `slot` rotates
 * through the types of a stage so a quiz does not repeat one format back to back.
 * A cloze without a usable example falls back to its choice/typed counterpart.
 */
export function typeFor(vocab: DashboardWord, format: QuizFormat, slot = 0, { speech = true }: TypeForOptions = {}): QuizQuestionType {
  let type = format === 'mixed' ? mixedTypeFor(vocab, slot) : format;
  if (!speech && type === 'listening') type = 'mcq';
  if (!speech && type === 'dictation') type = 'typing';
  if (type === 'cloze' && !maskExample(vocab)) return 'reverse';
  if (type === 'clozeTyping' && !maskExample(vocab)) return 'typing';
  return type;
}

function mixedTypeFor(vocab: DashboardWord, slot: number): QuizQuestionType {
  const stage = recallStage(vocab);
  const ladder = stage === 'recall' ? RECALL_TYPES : stage === 'produce' ? PRODUCTION_TYPES : RECOGNITION_TYPES;
  return ladder[slot % ladder.length];
}

/** The next rung up the recognise → produce → recall ladder, for retrying a word just missed. */
export function harderType(type: QuizQuestionType, vocab: DashboardWord): QuizQuestionType {
  switch (type) {
    case 'mcq':
    case 'listening':
      return 'reverse';
    case 'reverse':
      return maskExample(vocab) ? 'cloze' : 'typing';
    case 'cloze':
      // Same sentence, but now the word has to be produced rather than picked out.
      return 'clozeTyping';
    default:
      return 'typing';
  }
}

export function buildQuestion(vocab: DashboardWord, type: QuizQuestionType, pool: DashboardWord[], id: string): QuizQuestion {
  switch (type) {
    case 'mcq':
      return {
        id, type, prompt: vocab.word, subPrompt: vocab.phonetic || undefined, correctAnswer: vocab.meaning, vocab,
        options: shuffle([vocab.meaning, ...pickDistractors(vocab, pool, 'meaning')]),
      };
    case 'reverse':
      return {
        id, type, prompt: vocab.meaning, correctAnswer: vocab.word, vocab,
        options: shuffle([vocab.word, ...pickDistractors(vocab, pool, 'word')]),
      };
    case 'cloze':
    case 'clozeTyping': {
      const { prompt, answer: correctAnswer } = exampleGap(vocab) ?? { prompt: vocab.meaning, answer: vocab.word };
      if (type === 'clozeTyping') {
        return { id, type, prompt, correctAnswer, subPrompt: vocab.meaning, hint: vocab.phonetic || undefined, options: [], vocab };
      }
      const key = normalizeWord(correctAnswer);
      const distractors = pickDistractors(vocab, pool.filter((other) => normalizeWord(other.word) !== key), 'word');
      return { id, type, prompt, correctAnswer, subPrompt: vocab.meaning, options: shuffle([correctAnswer, ...distractors]), vocab };
    }
    case 'typing':
      return { id, type, prompt: vocab.meaning, hint: vocab.phonetic || undefined, correctAnswer: vocab.word, options: [], vocab };
    case 'listening':
      return {
        id, type, prompt: 'Listen and choose the word you hear', audioText: vocab.word, correctAnswer: vocab.word, vocab,
        options: shuffle([vocab.word, ...pickDistractors(vocab, pool, 'word', 3, { bySound: true })]),
      };
    case 'dictation':
      // The meaning is only a hint: the learner should spell what they hear, not translate.
      return { id, type, prompt: 'Listen and type the word you hear', audioText: vocab.word, hint: vocab.meaning, correctAnswer: vocab.word, options: [], vocab };
  }
}

/** A one-option question gives the answer away. Small mixed decks can still test recall. */
function playableQuestion(vocab: DashboardWord, type: QuizQuestionType, pool: DashboardWord[], id: string) {
  const question = buildQuestion(vocab, type, pool, id);
  if (isTypedType(type) || question.options.length >= 2) return question;
  const fallback = type === 'listening' ? 'dictation' : type === 'cloze' ? 'clozeTyping' : 'typing';
  return buildQuestion(vocab, fallback, pool, id);
}

export function buildQuiz(
  scope: DashboardWord[],
  options: {
    count: number;
    source: QuizSource;
    format: QuizFormat;
    /** Whether the device can read words aloud; checked on the spot when not given. */
    speech?: boolean;
    /** Quiz exactly these words (by id); the rest of the scope still supplies wrong options. */
    onlyIds?: ReadonlySet<string>;
  },
  info: WeaknessInfo,
): QuizQuestion[] {
  const pool = dedupeWords(scope);
  const only = options.onlyIds;
  const candidates = only ? dedupeWords(scope.filter(word => only.has(word.id))) : pool;
  const targets = selectTargets(candidates, options.source, options.count, info);
  const offset = Math.floor(Math.random() * 2);
  const speech = options.speech ?? canSpeak();
  return targets.map((vocab, index) => {
    const type = options.format === 'mixed' && pool.length < 4
      ? 'typing' : typeFor(vocab, options.format, index + offset, { speech });
    return playableQuestion(vocab, type, pool, `q-${index}`);
  });
}

/** Rebuilds every missed question one rung harder, with distractors drawn afresh from `pool`. */
export function buildRetryQuestions(answers: QuizAnswer[], pool: DashboardWord[]): QuizQuestion[] {
  return answers
    .filter((answer) => !answer.flagged && !answer.isCorrect && !answer.question.vocab.suspendedAt)
    .map((answer, index) => playableQuestion(answer.question.vocab, harderType(answer.question.type, answer.question.vocab), pool, `retry-${index}`));
}

/** Mixed can switch to typing. Explicit choice formats still request a full pool. */
export function minimumWords(format: QuizFormat): number {
  return format === 'mixed' || isTypedType(format) ? 1 : 4;
}

export type { QuizReviewOutcome };

type QuizRating = QuizReviewOutcome['rating'];

/** Question types that only play the word aloud: a miss says more about the ear than the memory. */
const AUDIO_TYPES: ReadonlySet<QuizQuestionType> = new Set(['listening', 'dictation']);

/** Most conservative first, matching `record_quiz_attempt` when a word was asked more than once. */
const RATING_SEVERITY: readonly QuizRating[] = ['forgot', 'hard', 'recheck', 'good'];

/**
 * What one quiz answer means for the word's schedule, or null when it should leave it alone.
 *
 * - A correct typed answer (typing, dictation, typed blank) proves recall: Good.
 * - A correct choice does not, but on a due word it still counts as a Hard pass so the
 *   due pile shrinks; on anything else it changes nothing.
 * - A wrong listening or dictation answer is logged as a mistake only.
 * - A near-miss spelling is Hard: the word was there, the letters were not.
 * - A wrong answer on a word that is not due yet is a Recheck (back tomorrow, interval
 *   and ease untouched); on a new or due word it is a lapse (Forgot).
 */
export function quizReviewOutcome(answer: QuizAnswer, now = Date.now()): QuizReviewOutcome | null {
  if (answer.flagged || answer.question.vocab.suspendedAt || (answer.isCorrect && answer.hinted)) return null;
  const { question, isCorrect, selectedAnswer } = answer;
  const vocab = question.vocab;
  const eligible = vocab.status === 'new' || isDue(vocab, now);
  const outcome = (rating: QuizRating): QuizReviewOutcome => ({ vocabularyId: vocab.id, rating, cardMode: question.type });
  if (isCorrect) {
    if (isTypedType(question.type)) return eligible ? outcome('good') : null;
    return isDue(vocab, now) ? outcome('hard') : null;
  }
  if (AUDIO_TYPES.has(question.type)) return null;
  if (isNearSpelling(question, selectedAnswer)) return eligible ? outcome('hard') : null;
  if (!eligible) return outcome('recheck');
  return outcome('forgot');
}

/** One outcome per word for `StorageService.saveQuizResult`; a word asked twice keeps its most conservative result. */
export function quizReviewOutcomes(answers: QuizAnswer[], now = Date.now()): QuizReviewOutcome[] {
  const outcomes = new Map<string, QuizReviewOutcome>();
  for (const answer of answers) {
    const next = quizReviewOutcome(answer, now);
    if (!next) continue;
    const current = outcomes.get(next.vocabularyId);
    if (current && RATING_SEVERITY.indexOf(current.rating) <= RATING_SEVERITY.indexOf(next.rating)) continue;
    outcomes.set(next.vocabularyId, next);
  }
  return [...outcomes.values()];
}
