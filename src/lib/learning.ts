import type { DashboardWord, Vocabulary } from '@/types';
import { focusFor, hintsFor, isNextDayCheck, skillFor, spellingError, type Profile, type Skill, type Trial } from './adaptive';
import { exampleGap, splitExample } from './cards';
import { buildQuestion, isAnswerCorrect, isNearSpelling, type QuizAnswer, type QuizQuestion, type QuizQuestionType } from './quizBuilder';
import { looseKey } from './normalizeWord';
import type { QuizReviewOutcome } from './storage';

export type LearningWord = DashboardWord & Pick<Vocabulary, 'lastReviewedAt' | 'collocations'>;
type Stage = 'intro' | 'choose' | 'letters' | 'recall' | 'phrase' | 'context' | 'audio' | 'contrast';
type Options = { profiles?: Map<string, Profile>; audio?: boolean; now?: Date; historyUnavailable?: boolean };
interface Task {
  index: number;
  stage: Stage;
  after: number;
  misses: number;
  assisted: boolean;
  checks: number;
  trials?: Trial[];
  focus?: Skill;
  peer?: number;
  positions?: number[];
  round?: Trial['round'];
  ready?: boolean;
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
  trials?: Trial[];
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
  adaptive?: boolean;
  audio?: boolean;
  historyUnavailable?: boolean;
  hinted?: boolean;
  hintLevel?: number;
  feedback?: { response: string; correct: boolean; near: boolean; skip: boolean; peer?: number; spelling?: ReturnType<typeof spellingError> };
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

function phraseGap(word: LearningWord) {
  for (const example of word.collocations) {
    const gap = safeGap({ ...word, example });
    if (gap && /[\p{L}\p{N}]/u.test(gap.prompt)) return gap;
  }
}

function focusedGap(word: string, positions?: number[]) {
  if (!positions?.length || positions.length >= word.length || positions.some(i => !/[a-z]/i.test(word[i]))) return letterGap(word);
  return { missing: positions.map(i => word[i]).join(''),
    mask: Array.from(word, (c, i) => positions.includes(i) ? '_' : c).join('') };
}

function present(s: LearningSession): LearningSession {
  const task = s.queue[0];
  if (!task || task.stage === 'intro') return s;
  const word = s.words[task.index];
  const gap = safeGap(word);
  const letters = focusedGap(word.word, task.positions);
  if (task.stage === 'phrase') {
    const cue = phraseGap(word);
    if (cue) return { ...s, check: { type: 'clozeTyping', prompt: cue.prompt, correctAnswer: cue.answer, options: [] } };
  }
  if (task.stage === 'contrast' && task.peer !== undefined) {
    const other = s.words[task.peer];
    const options = [word.word, other.word];
    if (Math.random() < 0.5) options.reverse();
    return { ...s, check: { type: 'reverse', prompt: word.meaning, correctAnswer: word.word, options } };
  }
  let type: QuizQuestionType = 'typing';
  if (task.stage === 'audio') type = 'dictation';
  else if (task.stage === 'context' && gap) type = 'clozeTyping';
  else if (task.stage === 'choose') {
    const options: QuizQuestionType[] = gap ? ['reverse', 'mcq', 'cloze'] : ['reverse', 'mcq'];
    type = task.focus === 'meaning' ? 'reverse' : options[(task.index + task.misses) % options.length];
    if (s.audio && !task.focus && !task.misses && task.index % 2 === 1) type = 'listening';
  } else if (task.stage === 'recall' && !task.round && task.focus !== 'recall' && gap && (task.index + task.checks) % 2 === 1) {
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

export function beginLearning(owner: string, words: Vocabulary[], practice: boolean, options?: Options): LearningSession {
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
  let cold = 0;
  const byId = new Map(targets.map((w, i) => [w.id, i]));
  const queue = targets.map((word, index): Task => {
    const task: Task = { index, stage: word.status === 'new' ? 'intro' : 'recall',
      after: 0, misses: 0, assisted: false, checks: 0 };
    if (!options) return task;
    if (!practice && cold < 5 && isNextDayCheck(word, options.now)) {
      task.round = 'yesterday';
      cold++;
      return task;
    }
    const profile = options.profiles?.get(word.id) ?? {};
    const available: Skill[] = ['recall'];
    if (targets.length > 1) available.push('meaning');
    if (letterGap(word.word)) available.push('spelling');
    if (options.audio) available.push('listening');
    if (phraseGap(word)) available.push('phrase');
    if (safeGap(word)) available.push('context');
    task.focus = focusFor(profile, available);
    const peer = task.focus && profile[task.focus]?.find(t => t.peer && byId.has(t.peer))?.peer;
    if (peer && task.focus) {
      const other = byId.get(peer)!;
      if (distinct(word, targets[other])) task.peer = other;
    }
    if (task.stage !== 'intro') {
      // Offer an untested phrase after the learner has already recalled the word.
      const samplePhrase = !profile.phrase && available.includes('phrase') && profile.recall?.[0]?.outcome === 'pass';
      task.stage = focusStage(task) ?? (options.audio && index % 2 === 0 ? 'audio' : samplePhrase ? 'phrase' : 'recall');
      task.ready = task.stage === 'recall';
    }
    return task;
  });
  queue.sort((a, b) => Number(!!b.round) - Number(!!a.round));
  return present({
    id: crypto.randomUUID(), owner, revision: 0, practice, words: targets, results: [], turn: 0, questions: 0,
    queue: options ? nextTask(queue, 0, -1) : queue,
    ...(options ? { adaptive: true, audio: options.audio, historyUnavailable: options.historyUnavailable } : {}),
  });
}

function focusStage(task: Task): Stage | undefined {
  if (task.peer !== undefined) return 'contrast';
  switch (task.focus) {
    case 'meaning': return 'choose';
    case 'spelling': return 'letters';
    case 'context': return 'context';
    case 'phrase': return 'phrase';
    case 'listening': return 'audio';
    case 'recall': return 'recall';
  }
}

function distinct(a: LearningWord, b: LearningWord) {
  return looseKey(a.word) !== looseKey(b.word) && looseKey(a.meaning) !== looseKey(b.meaning);
}

export function giveHint(s: LearningSession): LearningSession {
  if (!s.check || s.feedback || s.finished || s.queue[0].round) return s;
  const word = s.words[s.queue[0].index];
  const level = s.hintLevel ?? (s.hinted ? 1 : 0);
  if (level >= hintsFor(s.check, word.meaning, word.wordType).length) return s;
  return { ...s, hinted: true, hintLevel: level + 1 };
}

export function silence(s: LearningSession): LearningSession {
  if ((s.check?.type !== 'dictation' && s.check?.type !== 'listening') || s.feedback || s.finished) return s;
  const queue = s.queue.map(t => t.focus === 'listening' || t.stage === 'audio'
    ? { ...t, focus: undefined, stage: t.stage === 'audio' ? 'recall' as const : t.stage } : t);
  // A replay or technical failure is not a trial. Preserve help already taken.
  return present({ ...s, audio: false, queue, check: undefined, turn: s.turn + 1 });
}

function asQuestion(s: LearningSession): QuizQuestion {
  return { ...s.check!, id: String(s.turn), vocab: s.words[s.queue[0].index] };
}

export function answerCheck(s: LearningSession, response: string, skip = false): LearningSession {
  if (s.finished || s.feedback || !s.check || (!skip && !response.trim())) return s;
  const q = asQuestion(s);
  const correct = !skip && (isAnswerCorrect(q, response) ||
    (!!s.check.missing && looseKey(response.replace(/\s/g, '')) === looseKey(s.check.missing)));
  let peer: number | undefined;
  let spelling;
  if (s.adaptive && !correct && !skip) {
    const field = q.type === 'mcq' ? 'meaning' : 'word';
    const matches = [...s.queue, ...s.results].filter(t => looseKey(s.words[t.index][field]) === looseKey(response));
    if (matches.length === 1 && distinct(s.words[s.queue[0].index], s.words[matches[0].index])) peer = matches[0].index;
    else spelling = spellingError(s.check, response);
  }
  return { ...s, questions: s.questions + 1, feedback: {
    correct, response, skip, spelling, peer, near: !!spelling || (!correct && !skip && isNearSpelling(q, response)),
  } };
}

// Prefer the earliest due repeat. If nothing else is left, shorten the gap instead of stalling.
function nextTask(tasks: Task[], turn: number, previous: number): Task[] {
  if (!tasks.length) return [];
  // Hold back at most five independent recalls, giving recovered words priority.
  // Once the challenge starts, finish its first attempts before any retries.
  const waiting = tasks.filter(t => t.ready);
  const reserve = new Set(waiting.sort((a, b) => Number(b.assisted) - Number(a.assisted)).slice(0, 5));
  const normal = tasks.filter(t => !reserve.has(t));
  const challenge = tasks.some(t => t.round === 'final') || !normal.length;
  const pool = challenge ? waiting : normal;
  const candidates = pool.length === 1 ? pool : pool.filter(t => t.index !== previous);
  const chosen = candidates.find(t => t.round === 'yesterday') ??
    candidates.find(t => t.after > 0 && t.after <= turn) ??
    candidates.find(t => !t.after) ?? candidates.reduce((a, b) => a.after <= b.after ? a : b);
  const ordered = [chosen, ...tasks.filter(t => t !== chosen)];
  return challenge ? ordered.map(t => t.ready ? { ...t, round: 'final' } : t) : ordered;
}

export function advance(s: LearningSession, action: 'next' | 'known' | 'exclude' = 'next'): LearningSession {
  if (s.finished || !s.queue.length || (s.check && !s.feedback && action !== 'exclude')) return s;
  const [current, ...rest] = s.queue;
  const task = { ...current };
  const word = s.words[task.index];
  const turn = s.turn + 1;
  const letters = letterGap(word.word);
  let results = s.results;
  const later = (stage: Stage, gap: number) => rest.push({ ...task, stage, after: turn + gap,
    ready: s.adaptive && stage === 'recall' && !task.trials?.some(t => t.round), round: undefined,
    peer: stage === 'contrast' ? task.peer : undefined });
  const f = s.feedback;
  if (action === 'exclude') {
    results = [...results, { index: task.index, type: 'typing', response: '', answer: '', correct: false, assisted: false, excluded: true }];
  } else if (task.stage === 'intro') {
    later(action === 'known' ? 'recall' : focusStage(task) ?? 'choose', 2);
  } else if (f && s.check) {
    task.checks++;
    if (s.adaptive) {
      const skill = s.check.mask ? 'spelling' : task.stage === 'phrase' ? 'phrase' : skillFor(s.check.type)!;
      const trial: Trial = { skill, outcome: !f.correct ? 'miss' : s.hinted ? 'help' : 'pass' };
      if (task.round) trial.round = task.round;
      if (f.peer !== undefined) trial.peer = s.words[f.peer].id;
      task.trials = [...(task.trials ?? []), trial];
    }
    if (!f.correct) task.misses++;
    if (!f.correct || s.hinted) task.assisted = true;
    const recalled = task.stage === 'recall' && f.correct && !s.hinted;
    if (recalled || task.misses >= MAX_MISSES || task.checks >= MAX_CHECKS) {
      // Recognition, hints and partial spellings alone cannot graduate a word.
      results = [...results, {
        index: task.index, type: s.check.type, answer: s.check.correctAnswer,
        trials: task.trials, response: f.response, correct: recalled, assisted: task.assisted, excluded: !recalled && f.correct,
      }];
    } else if (!f.correct) {
      task.peer = f.peer;
      task.positions = s.check.correctAnswer.toLowerCase() === word.word.toLowerCase() ? f.spelling?.positions : undefined;
      later(f.peer !== undefined ? 'contrast' : f.near && letters ? 'letters' : 'choose', 1);
    } else if (s.hinted) {
      later('recall', 3);
    } else if (s.adaptive && task.stage === 'choose' && !task.misses && !task.focus && s.audio && task.index % 2 === 0) {
      later('audio', 3);
    } else if (s.adaptive && task.stage === 'choose' && !task.misses && !task.focus && phraseGap(word)) {
      later('phrase', 3);
    } else if (task.stage === 'choose' && letters && !s.check.mask && task.checks < MAX_CHECKS - 1) {
      later('letters', 3);
    } else {
      later('recall', 4);
    }
  }
  return present({ ...s, turn, queue: nextTask(rest, turn, task.index), results,
    hinted: false, hintLevel: 0, feedback: undefined, check: undefined, finished: rest.length === 0 });
}

// Keep the original question and option order across reloads. Skip inactive targets
// without turning an unanswered task into a wrong answer or a completed word.
export function resumeLearning(s: LearningSession, activeIds: Set<string>): LearningSession {
  if (s.finished) return s;
  const queue = s.queue.filter(t => activeIds.has(s.words[t.index].id)).map(t =>
    t.peer !== undefined && !activeIds.has(s.words[t.peer].id)
      ? { ...t, peer: undefined, stage: t.stage === 'contrast' ? 'recall' as const : t.stage } : t);
  if (queue.length === s.queue.length && queue.every((task, i) => task === s.queue[i])) return s;
  if (queue[0] === s.queue[0]) return { ...s, queue };
  return present({ ...s, queue, check: undefined, hinted: false, hintLevel: 0, feedback: undefined, finished: !queue.length });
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
      (result.trials?.some(t => t.skill === 'phrase') && JSON.stringify(fresh.collocations) !== JSON.stringify(word.collocations)) ||
      fresh.status !== word.status || (fresh.status !== 'new' && Date.parse(fresh.nextReviewAt) > now)) continue;
    used.add(word.id);
    answers.push({
      question: { id: word.id, type: result.type, prompt: '', options: [], correctAnswer: result.answer, vocab: fresh },
      ...(result.trials ? { adaptive: result.trials } : {}),
      selectedAnswer: result.response, isCorrect: result.correct,
    });
    reviews.push({ vocabularyId: word.id, cardMode: result.type,
      rating: !result.correct ? 'forgot' : result.assisted ? 'hard' : 'good' });
  }
  return { answers, reviews };
}
