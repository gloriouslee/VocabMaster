import { Vocabulary } from '@/types';
import { shuffle } from './shuffle';
import { maskExample } from './cards';
import { looseKey, normalizeWord } from './normalizeWord';

export type QuizQuestionType = 'mcq' | 'reverse' | 'cloze' | 'typing' | 'listening';
export type QuizFormat = 'mixed' | QuizQuestionType;
export type QuizSource = 'random' | 'weak' | 'due' | 'mastered';

export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  subPrompt?: string;
  /** Text read aloud for listening questions. */
  audioText?: string;
  correctAnswer: string;
  /** Empty for typing questions. */
  options: string[];
  vocab: Vocabulary;
}

export interface QuizAnswer {
  question: QuizQuestion;
  selectedAnswer: string;
  isCorrect: boolean;
}

export const FORMAT_LABELS: Record<QuizFormat, string> = {
  mixed: 'Mixed (matched to how well you know each word)',
  mcq: 'Multiple choice (English → Vietnamese)',
  reverse: 'Reverse (Vietnamese → English)',
  cloze: 'Fill in the blank',
  typing: 'Type the word',
  listening: 'Listening (hear it, pick the spelling)',
};

export const SOURCE_LABELS: Record<QuizSource, string> = {
  random: 'Random words',
  weak: 'My weak words',
  due: 'Words due for review',
  mastered: 'Check long-term review words',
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
};

export interface WeaknessInfo {
  /** Times each word was rated "forgot" in flashcards. */
  lapses: Map<string, number>;
  /** Unresolved mistakes per word from earlier quizzes. */
  mistakes: Map<string, number>;
}

// Mixed mode climbs this ladder as a word matures: recognise it, then produce it with help, then recall it unaided.
const RECOGNITION_TYPES: QuizQuestionType[] = ['mcq', 'listening'];
const PRODUCTION_TYPES: QuizQuestionType[] = ['reverse', 'cloze'];

export type RecallStage = 'recognise' | 'produce' | 'recall';

/** How far along the learner is with a word, which decides how demanding its question may be. */
export function recallStage(vocab: Vocabulary): RecallStage {
  if (vocab.status === 'mastered' || vocab.intervalDays >= 7) return 'recall';
  if (vocab.status === 'new' || vocab.repetitions < 2) return 'recognise';
  return 'produce';
}

/**
 * Typed answers are compared case-, spacing- and accent-insensitively ("cafe" counts for
 * "café", "giam nhe" for "giảm nhẹ"); choice questions must match the option exactly.
 */
export function isAnswerCorrect(question: QuizQuestion, selected: string): boolean {
  return question.type === 'typing'
    ? looseKey(selected) === looseKey(question.correctAnswer)
    : selected === question.correctAnswer;
}

/** One insertion, deletion, or substitution away after loose normalization. */
export function isNearSpelling(question: QuizQuestion, selected: string): boolean {
  if (question.type !== 'typing') return false;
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

export function dedupeWords(words: Vocabulary[]): Vocabulary[] {
  const seen = new Set<string>();
  return words.filter((word) => {
    const key = normalizeWord(word.word);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Higher means the learner struggles more with this word. */
export function weaknessScore(word: Vocabulary, info: WeaknessInfo, now = Date.now()): number {
  // Flashcard lapses stop counting once the word is well learned again.
  const lapses = word.status === 'mastered' ? 0 : info.lapses.get(word.id) || 0;
  const mistakes = info.mistakes.get(word.id) || 0;
  const easePenalty = Math.max(0, 2.5 - (word.easeFactor || 2.5));
  const overdue = word.status !== 'new' && new Date(word.nextReviewAt).getTime() <= now ? 0.5 : 0;
  return lapses * 2 + mistakes * 3 + easePenalty * 2 + overdue;
}

export function selectTargets(pool: Vocabulary[], source: QuizSource, count: number, info: WeaknessInfo): Vocabulary[] {
  const now = Date.now();
  const shuffled = shuffle(pool);
  let ordered: Vocabulary[];
  switch (source) {
    case 'weak': {
      const scored = shuffled.map((word) => ({ word, score: weaknessScore(word, info, now) }));
      const weak = scored.filter((item) => item.score > 0.5).sort((a, b) => b.score - a.score).map((item) => item.word);
      ordered = weak;
      break;
    }
    case 'due':
      ordered = shuffled
        .filter((word) => word.status !== 'new' && new Date(word.nextReviewAt).getTime() <= now)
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
function soundSimilarity(a: Vocabulary, b: Vocabulary): number {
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
  vocab: Vocabulary,
  pool: Vocabulary[],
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
    if (other.id === vocab.id) continue;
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

/**
 * Question type for a word. Mixed mode follows the word's recall stage; `slot` alternates
 * between the two types of a stage so a quiz does not repeat one format back to back.
 */
export function typeFor(vocab: Vocabulary, format: QuizFormat, slot = 0): QuizQuestionType {
  const type = format === 'mixed' ? mixedTypeFor(vocab, slot) : format;
  return type === 'cloze' && !maskExample(vocab) ? 'reverse' : type;
}

function mixedTypeFor(vocab: Vocabulary, slot: number): QuizQuestionType {
  const stage = recallStage(vocab);
  if (stage === 'recall') return 'typing';
  const ladder = stage === 'produce' ? PRODUCTION_TYPES : RECOGNITION_TYPES;
  return ladder[slot % ladder.length];
}

/** The next rung up the recognise → produce → recall ladder, for retrying a word just missed. */
export function harderType(type: QuizQuestionType, vocab: Vocabulary): QuizQuestionType {
  switch (type) {
    case 'mcq':
    case 'listening':
      return 'reverse';
    case 'reverse':
      return maskExample(vocab) ? 'cloze' : 'typing';
    default:
      return 'typing';
  }
}

export function buildQuestion(vocab: Vocabulary, type: QuizQuestionType, pool: Vocabulary[], id: string): QuizQuestion {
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
      return {
        id, type, prompt: maskExample(vocab) || vocab.meaning, subPrompt: vocab.meaning, correctAnswer: vocab.word, vocab,
        options: shuffle([vocab.word, ...pickDistractors(vocab, pool, 'word')]),
      };
    case 'typing':
      return { id, type, prompt: vocab.meaning, subPrompt: vocab.phonetic || undefined, correctAnswer: vocab.word, options: [], vocab };
    case 'listening':
      return {
        id, type, prompt: 'Listen and choose the word you hear', audioText: vocab.word, correctAnswer: vocab.word, vocab,
        options: shuffle([vocab.word, ...pickDistractors(vocab, pool, 'word', 3, { bySound: true })]),
      };
  }
}

export function buildQuiz(
  scope: Vocabulary[],
  options: { count: number; source: QuizSource; format: QuizFormat },
  info: WeaknessInfo,
): QuizQuestion[] {
  const pool = dedupeWords(scope);
  const targets = selectTargets(pool, options.source, options.count, info);
  const offset = Math.floor(Math.random() * 2);
  return targets.map((vocab, index) => buildQuestion(vocab, typeFor(vocab, options.format, index + offset), pool, `q-${index}`));
}

/** Rebuilds every missed question one rung harder, with distractors drawn afresh from `pool`. */
export function buildRetryQuestions(answers: QuizAnswer[], pool: Vocabulary[]): QuizQuestion[] {
  return answers
    .filter((answer) => !answer.isCorrect)
    .map((answer, index) => buildQuestion(answer.question.vocab, harderType(answer.question.type, answer.question.vocab), pool, `retry-${index}`));
}

/** Minimum scope size: choice questions need three wrong options, typing does not. */
export function minimumWords(format: QuizFormat): number {
  return format === 'typing' ? 1 : 4;
}

/** Recognition choices cannot demonstrate unaided recall; failures still flag a lapse. */
export function quizReviewOutcomes(answers: QuizAnswer[]): { vocabularyId: string; rating: 'good' | 'forgot' }[] {
  const outcomes = new Map<string, { vocabularyId: string; rating: 'good' | 'forgot' }>();
  for (const answer of answers) {
    if (answer.isCorrect && answer.question.type !== 'typing') continue;
    const vocabularyId = answer.question.vocab.id;
    if (outcomes.get(vocabularyId)?.rating === 'forgot') continue;
    outcomes.set(vocabularyId, { vocabularyId, rating: answer.isCorrect ? 'good' : 'forgot' });
  }
  return [...outcomes.values()];
}
