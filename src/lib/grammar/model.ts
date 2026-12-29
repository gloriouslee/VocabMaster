import { shuffle } from '@/lib/shuffle';
export type ExerciseType = 'gap' | 'mcq' | 'rewrite' | 'correct';
export interface Exercise {
  externalId: string;
  type: ExerciseType;
  prompt: string;
  options: string[];
  topic: string;
  answer: string;
  alternatives: string[];
  explanation: string;
}
export type Revision = Exercise & {
  version: string;
  base: string | null;
  live: string | null;
  previous: Exercise | null;
};
export type Release = { id: string; title: string; status: 'draft' | 'published'; rows: Revision[] };
export type Question = Pick<Exercise, 'type' | 'topic' | 'options' | 'prompt'> & {
  order: string[];
  hinted: boolean;
};
export type Feedback = Exercise & {
  response: string;
  correct: boolean;
  hinted: boolean;
  excluded: boolean;
  version: string;
};
export type Session = {
  id: string;
  mode: 'quick' | 'scheduled';
  index: number;
  questions: Question[];
  feedback: Feedback | null;
};
export type Home = {
  plan: Plan;
  hasSession: boolean;
  count: number;
  due: number;
  completed: number;
  credits: number;
  resolved: number;
  transfer: number;
};
export type Item = Pick<Exercise, 'type' | 'topic' | 'prompt'> & {
  id: string;
  flagged: boolean;
  version: string;
  sets: string[];
  last: string | null;
  due: string | null;
  mistake: string | null;
  resolved: string | null;
};
export type Plan = { subject: 'vocabulary' | 'grammar' | 'both'; goal: number; readings: string[] };
export interface Catalog {
  user: string;
  today: string;
  publisher: boolean;
  plan: Plan;
  items: Item[];
  sets: { id: string; title: string }[];
  history: {
    item_id: string;
    day: string;
    independent: boolean;
    topic: string;
    unseen: boolean;
    after_week: boolean;
  }[];
  todayCount: number;
  active: { id: string; count: number; answered: number } | null;
}
export const labels = {
  mcq: 'Choose one',
  gap: 'Fill the gap',
  correct: 'Correct the sentence',
  rewrite: 'Rewrite the sentence',
};
export const clean = (s: string) => s.normalize('NFC').trim().replace(/\s+/gu, ' ').replace(/[‘’]/g, "'");
export const answerText = (q: Exercise, value: string) =>
  q.type === 'mcq' ? q.options['ABCD'.indexOf(value)] || value : value;
export function matches(q: Exercise, response: string) {
  const norm = (s: string) => (q.type === 'gap' ? clean(s).toLowerCase() : clean(s));
  return [q.answer, ...q.alternatives].some((a) => norm(a) === norm(response));
}
export function topicStats(data: Catalog, code: string) {
  const items = data.items.filter((q) => q.topic === code);
  const attempts = data.history.filter((a) => a.topic === code);
  const distinct = new Set(attempts.map((a) => a.item_id)).size;
  const days = new Set(attempts.map((a) => a.day)).size;
  const correct = attempts.filter((a) => a.independent).length;
  const transfer = attempts.some((a) => a.unseen && a.independent && a.day > attempts[0].day);
  const week = attempts.filter((a) => a.unseen && a.after_week);
  const accuracy = attempts.length ? correct / attempts.length : 0;
  const done = items.filter((q) => q.last).length;
  return {
    done,
    total: items.length,
    due: items.filter((q) => q.due && q.due <= data.today).length,
    next: items
      .map((q) => q.due)
      .filter(Boolean)
      .sort()[0],
    errors: items.filter((q) => q.mistake).length,
    correct,
    weekCorrect: week.filter((a) => a.independent).length,
    weekTotal: week.length,
    count: attempts.length,
    status:
      distinct >= 10 && days >= 3 && accuracy >= 0.8 && transfer
        ? 'Applying well'
        : distinct >= 5 && accuracy < 0.7
          ? 'Needs review'
          : done
            ? 'Learning'
            : 'Not practised',
  };
}
export function pool(data: Catalog, codes: string[], set: string, source: string) {
  const scope = data.items.filter(
    (q) => (!codes.length || codes.includes(q.topic)) && (!set || q.sets.includes(set)),
  );
  const weak = new Set(scope.filter((q) => q.mistake).map((q) => q.topic));
  return scope.filter((q) =>
    source === 'due'
      ? q.due && q.due <= data.today
      : source === 'errors'
        ? q.mistake
        : source === 'weak'
          ? weak.has(q.topic)
          : true,
  );
}
export function selectItems(items: Item[], today: string, count: number) {
  const priority = (q: Item) => (q.due && q.due <= today ? 0 : !q.last ? 1 : q.last < today ? 2 : 3);
  return shuffle(items)
    .sort((a, b) => priority(a) - priority(b) || (a.last || '').localeCompare(b.last || ''))
    .slice(0, count || items.length);
}
