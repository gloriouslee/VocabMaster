import rows from './topics.json';

const names = [
  'Sentence elements',
  'Questions and negatives',
  'Subject–verb agreement',
  'There and it',
  'Word order',
  'Sentence boundaries',
  'Countable and uncountable nouns',
  'Articles',
  'Quantifiers',
  'Pronouns and possession',
  'Distributives',
  'Complex noun phrases',
  'Present simple and continuous',
  'Past simple and continuous',
  'Present perfect and past simple',
  'Perfect simple and continuous',
  'Past perfect',
  'Future forms',
  'Modal verbs',
  'Modal deduction',
  'Gerunds and infinitives',
  'Changes in meaning',
  'Passive voice',
  'Causative forms',
  'Adjectives and adverbs',
  'Time and place prepositions',
  'Dependent prepositions',
  'Comparatives and superlatives',
  'Equality and degree',
  'Degree and result',
  'Coordinating clauses',
  'Cause and concession',
  'Time and purpose',
  'Relative clauses',
  'Noun clauses and indirect questions',
  'Reduced clauses and participles',
  'Zero and first conditionals',
  'Second conditional',
  'Third and mixed conditionals',
  'Wish and if only',
  'Reported speech',
  'Inversion and emphasis',
  'Trends and figures',
  'Data comparisons',
  'Processes and changes',
  'Hedging',
  'Cohesion and reference',
  'Parallelism and editing',
];
export const topics = rows.map(([code, group, title, goal, example, prior], i) => ({
  code,
  group,
  title,
  goal,
  example,
  prior: prior === '–' ? [] : prior.split(', '),
  english: names[i],
  version: 1,
}));
export const byCode = new Map(topics.map((t) => [t.code, t]));
export const groups = Array.from(new Set(topics.map((t) => t.group)));
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
