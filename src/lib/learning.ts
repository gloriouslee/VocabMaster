import type { DashboardWord, Vocabulary } from '@/types';
import { exampleGap, splitExample } from './cards';
import { buildQuestion, isAnswerCorrect, isNearSpelling, type QuizAnswer, type QuizQuestion, type QuizQuestionType } from './quizBuilder';
import { looseKey } from './normalizeWord';
import type { QuizReviewOutcome } from './storage';

export type LearningWord = DashboardWord & Pick<Vocabulary, 'lastReviewedAt' | 'collocations'>;
type Stage = 'intro' | 'choose' | 'letters' | 'recall';
interface Task {
  index: number;
  stage: Stage;
  after: number;
  misses: number;
  assisted: boolean;
  checks: number;
}
export interface Check {
  type: QuizQuestionType;
  prompt: string;
  correctAnswer: string;
  options: string[];
  mask?: string;
  missing?: string;
}
interface Result {
  index: number;
  type: QuizQuestionType;
  answer: string;
  response: string;
  correct: boolean;
  assisted: boolean;
  excluded: boolean;
}
export interface LearningSession {
  id: string;
  owner: string;
  revision: number;
  practice: boolean;
  words: LearningWord[];
  queue: Task[];
  results: Result[];
  turn: number;
  questions: number;
  check?: Check;
  hinted?: boolean;
  feedback?: { response: string; correct: boolean; near: boolean; skip: boolean };
  finished?: boolean;
}

export const MAX_MISSES = 3;
export const MAX_CHECKS = 6;

// Keep the first/last letters, punctuation and word breaks intact. Accept the full word too.
export function letterGap(word: string) {
  const chars = Array.from(word);
  const letters = chars.flatMap((c, i) => /[a-z]/i.test(c) ? [i] : []);
  if (letters.length < 3) return null;
  const count = Math.min(4, Math.ceil(letters.length / 4));
  let missing = '';
  for (let n = 1; n <= count; n++) {
    const i = letters[Math.floor(n * letters.length / (count + 1))];
    missing += chars[i];
    chars[i] = '_';
  }
  return { mask: chars.join(''), missing };
}

export function safeGap(word: DashboardWord) {
  const gap = exampleGap(word);
  // A repeated inflection elsewhere in the sentence gives away the answer.
  return gap && splitExample(word).filter(part => part.isWord).length === 1 ? gap : null;
}

function present(s: LearningSession): LearningSession {
  const task = s.queue[0];
  if (!task || task.stage === 'intro') return s;
  const word = s.words[task.index];
  const gap = safeGap(word);
  const letters = letterGap(word.word);
  let type: QuizQuestionType = 'typing';
  if (task.stage === 'choose') {
    const options: QuizQuestionType[] = gap ? ['reverse', 'mcq', 'cloze'] : ['reverse', 'mcq'];
    type = options[(task.index + task.misses) % options.length];
  } else if (task.stage === 'recall' && gap && (task.index + task.checks) % 2 === 1) {
    type = 'clozeTyping';
  }
  const pool = task.stage === 'choose' ? [...s.queue, ...s.results].map(t => s.words[t.index]) : [];
  let q = buildQuestion(word, type, pool, String(s.turn));
  const smallPool = task.stage === 'choose' && q.options.length < 2;
  if (smallPool) q = buildQuestion(word, 'typing', [], String(s.turn));
  const check: Check = { type: q.type, prompt: q.prompt, correctAnswer: q.correctAnswer, options: q.options };
  if ((task.stage === 'letters' || smallPool) && letters) Object.assign(check, letters);
  return { ...s, check };
}

export function beginLearning(owner: string, words: Vocabulary[], practice: boolean): LearningSession {
  // Whitelist public study fields. Notes and unrelated private metadata never enter this draft.
  const seen = new Set<string>();
  const targets = words.filter(w => {
    if (w.suspendedAt || seen.has(w.id)) return false;
    seen.add(w.id);
    return true;
  })
    .map(({ id, folderId, word, meaning, phonetic, wordType, level, example, status, nextReviewAt,
      intervalDays, repetitions, easeFactor, suspendedAt, createdAt, lastReviewedAt, collocations }) =>
      ({ id, folderId, word, meaning, phonetic, wordType, level, example, status, nextReviewAt,
        intervalDays, repetitions, easeFactor, suspendedAt, createdAt, lastReviewedAt, collocations }));
  if (!targets.length) throw Error('No active words in this session.');
  return present({
    id: crypto.randomUUID(), owner, revision: 0, practice, words: targets, results: [], turn: 0, questions: 0,
    queue: targets.map((word, index) => ({
      index, stage: word.status === 'new' ? 'intro' : 'recall', after: 0, misses: 0, assisted: false, checks: 0,
    })),
  });
}

function asQuestion(s: LearningSession): QuizQuestion {
  return { ...s.check!, id: String(s.turn), vocab: s.words[s.queue[0].index] };
}

export function answerCheck(s: LearningSession, response: string, skip = false): LearningSession {
  if (s.finished || s.feedback || !s.check || (!skip && !response.trim())) return s;
  const q = asQuestion(s);
  const correct = !skip && (isAnswerCorrect(q, response) ||
    (!!s.check.missing && looseKey(response.replace(/\s/g, '')) === looseKey(s.check.missing)));
  return { ...s, questions: s.questions + 1, feedback: {
    correct, response, skip, near: !correct && !skip && isNearSpelling(q, response),
  } };
}

// Prefer the earliest due repeat. If nothing else is left, shorten the gap instead of stalling.
function nextTask(tasks: Task[], turn: number, previous: number): Task[] {
  if (tasks.length < 2) return tasks;
  const candidates = tasks.filter(t => t.index !== previous);
  const chosen = candidates.find(t => t.after > 0 && t.after <= turn) ??
    candidates.find(t => !t.after) ?? candidates.reduce((a, b) => a.after <= b.after ? a : b);
  return [chosen, ...tasks.filter(t => t !== chosen)];
}

export function advance(s: LearningSession, action: 'next' | 'known' | 'exclude' = 'next'): LearningSession {
  if (s.finished || !s.queue.length || (s.check && !s.feedback && action !== 'exclude')) return s;
  const [current, ...rest] = s.queue;
  const task = { ...current };
  const word = s.words[task.index];
  const turn = s.turn + 1;
  const letters = letterGap(word.word);
  let results = s.results;
  const later = (stage: Stage, gap: number) => rest.push({ ...task, stage, after: turn + gap });
  const f = s.feedback;
  if (action === 'exclude') {
    results = [...results, { index: task.index, type: 'typing', response: '', answer: '', correct: false, assisted: false, excluded: true }];
  } else if (task.stage === 'intro') {
    later(action === 'known' ? 'recall' : 'choose', 2);
  } else if (f && s.check) {
    task.checks++;
    if (!f.correct) task.misses++;
    if (!f.correct || s.hinted) task.assisted = true;
    const recalled = task.stage === 'recall' && f.correct && !s.hinted;
    if (recalled || task.misses >= MAX_MISSES || task.checks >= MAX_CHECKS) {
      // Recognition, hints and partial spellings alone cannot graduate a word.
      results = [...results, {
        index: task.index, type: s.check.type, answer: s.check.correctAnswer,
        response: f.response, correct: recalled, assisted: task.assisted, excluded: !recalled && f.correct,
      }];
    } else if (!f.correct) {
      later(f.near && letters ? 'letters' : 'choose', 1);
    } else if (s.hinted) {
      later('recall', 3);
    } else if (task.stage === 'choose' && letters && !s.check.mask && task.checks < MAX_CHECKS - 1) {
      later('letters', 3);
    } else {
      later('recall', 4);
    }
  }
  return present({ ...s, turn, queue: nextTask(rest, turn, task.index), results,
    hinted: false, feedback: undefined, check: undefined, finished: rest.length === 0 });
}

// Keep the original question and option order across reloads. Skip inactive targets
// without turning an unanswered task into a wrong answer or a completed word.
export function resumeLearning(s: LearningSession, activeIds: Set<string>): LearningSession {
  if (s.finished) return s;
  const queue = s.queue.filter(t => activeIds.has(s.words[t.index].id));
  if (queue.length === s.queue.length) return s;
  if (queue[0] === s.queue[0]) return { ...s, queue };
  return present({ ...s, queue, check: undefined, hinted: false, feedback: undefined, finished: !queue.length });
}

// Keep one terminal answer per word. Only independent recall can earn a passing review.
// A corrected miss earns Hard, even if the final response was perfect.
export function learningOutcomes(s: LearningSession, current: Vocabulary[], now = Date.now()) {
  const answers: QuizAnswer[] = [];
  const reviews: QuizReviewOutcome[] = [];
  const live = new Map(current.map(v => [v.id, v]));
  const used = new Set<string>();
  for (const result of s.results) {
    if (s.practice || result.excluded) continue;
    const word = s.words[result.index];
    const fresh = live.get(word.id);
    if (!fresh || fresh.suspendedAt || used.has(word.id) || fresh.word !== word.word ||
      fresh.meaning !== word.meaning || fresh.example !== word.example ||
      fresh.lastReviewedAt !== word.lastReviewedAt || fresh.nextReviewAt !== word.nextReviewAt ||
      fresh.status !== word.status || (fresh.status !== 'new' && Date.parse(fresh.nextReviewAt) > now)) continue;
    used.add(word.id);
    answers.push({
      question: { id: word.id, type: result.type, prompt: '', options: [], correctAnswer: result.answer, vocab: fresh },
      selectedAnswer: result.response, isCorrect: result.correct,
    });
    reviews.push({ vocabularyId: word.id, cardMode: result.type,
      rating: !result.correct ? 'forgot' : result.assisted ? 'hard' : 'good' });
  }
  return { answers, reviews };
}
