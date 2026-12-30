import type { DashboardWord, QuizResult } from '@/types';
import { exampleGap, splitByWord } from './cards';
import { normalizeWord } from './normalizeWord';
import { HISTORY_LIMIT, skillFor, type Skill } from './adaptive';

export type Entry = Pick<DashboardWord, 'word' | 'meaning' | 'example' | 'phonetic'> & { collocations?: string[] };
export function senseKey(w: Entry) {
  return JSON.stringify([normalizeWord(w.word), normalizeWord(w.meaning)]);
}

export function quality(rows: Entry[], existing: Entry[] = [], duplicates: Entry[] = []) {
  const seen = new Map<string,string>();
  const differences = new Set<string>();
  const remember = (row: Entry, flag: boolean) => {
    const word = normalizeWord(row.word);
    const meaning = normalizeWord(row.meaning);
    if (!word || !meaning) return;
    if (!seen.has(word)) seen.set(word,meaning);
    else if (flag && seen.get(word) !== meaning) differences.add(word);
  };
  existing.forEach(w => remember(w,false));
  let gaps = 0, missing = 0, mismatch = 0, phrases = 0, noIPA = 0;
  for (const w of rows) {
    remember(w,true);
    if (!w.example?.trim()) missing++;
    else if (w.word.trim() && splitByWord(w.example,w.word).filter(p => p.isWord).length === 1) gaps++;
    else mismatch++;
    if (!w.phonetic?.trim()) noIPA++;
    if (w.collocations?.some(c => c.trim())) phrases++;
  }
  duplicates.forEach(w => remember(w,true));
  return { gaps, missing, mismatch, phrases, noIPA, differences: [...differences] };
}

export function previewStats(rows: Entry[], library: DashboardWord[]) {
  const owned = new Set(library.map(senseKey));
  const mastered = new Set(library.filter(w => w.status === 'mastered').map(senseKey));
  return { owned: rows.filter(w => owned.has(senseKey(w))).length,
    mastered: rows.filter(w => mastered.has(senseKey(w))).length };
}

export function previewQuiz<T extends Entry>(rows: T[]) {
  const unique = new Map<string,T>();
  for (const w of rows) {
    const key = normalizeWord(w.word);
    if (key && w.meaning.trim() && !unique.has(key)) unique.set(key,w);
  }
  return Array.from(unique.values()).slice(0,5).map(target => {
    const choices = new Map([[normalizeWord(target.word),target.word]]);
    for (const w of unique.values()) {
      if (choices.size === 4) break;
      if (normalizeWord(w.meaning) !== normalizeWord(target.meaning))
        choices.set(normalizeWord(w.word), w.word);
    }
    return { target, options: [...choices.values()].sort((a,b) => a.localeCompare(b)) };
  });
}

// Authored contexts use explicit spans so the answer matches the actual inflection.
const passages = [
  ['Environment','To [mitigate] the effects of [deforestation], our town decided to [conserve] the remaining forest. The council backed [sustainable] farming and invested in [renewable] energy. As carbon [emissions] fell, scientists measured fewer [pollutants] in the air and saw signs of greater [biodiversity].'],
  ['Education','Our school added digital [literacy] to the [curriculum]. The first course was [compulsory], but students could also [enrol] in [vocational] classes without paying extra [tuition] fees. Teachers used [peer] feedback to [assess] progress.'],
  ['Technology','A local lab made a [breakthrough] in low-cost computing. Its latest [innovation] helped small firms [automate] routine tasks without replacing every [obsolete] machine. To bridge the [digital divide], the lab lent families [cutting-edge] devices and ran workshops on online [surveillance] and [addictive] apps.'],
  ['Society','Rapid [urbanisation] brought new jobs, yet [unemployment] remained high in some districts. To reduce [inequality], residents invited [marginalised] groups to help redesign local [welfare] services. Working together helped them challenge a common [stereotype], celebrate [diversity] and strengthen social [cohesion].'],
  ['Health','After a flu [epidemic], our clinic noticed that patients with [chronic] illnesses were starting to [deteriorate]. Nurses offered [preventive] care and advice on [nutrition]. Walking groups helped people with a [sedentary] lifestyle improve their [well-being] and reduce their risk of [obesity].'],
];

export type Reading = { title: string; text: string; blanks: { word: Entry; answer: string; start: number }[] };
export function readingFor(words: Entry[]): Reading {
  let best: Reading = {title:'', text:'', blanks:[]};
  const index = new Map(words.map(w => [normalizeWord(w.word), w]));
  for (const [title, source] of passages) {
    const blanks: Reading['blanks'] = [];
    let text = '';
    source.split(/\[([^\]]+)\]/).forEach((part,i) => {
      const w = i % 2 && index.get(part.replace(/^(emission|pollutant)s$/, '$1'));
      if (w) blanks.push({word:w,answer:part,start:text.length});
      text += part;
    });
    if (blanks.length > best.blanks.length) best = {title,text,blanks};
  }
  if (best.blanks.length >= 2) return best;
  // Without a shared topic, keep the learner's own examples separate.
  const examples: Reading = {title:'',text:'',blanks:[]};
  const seen = new Set<string>();
  for (const word of words) {
    if (!word.word.trim() || !word.example?.trim() || seen.has(word.example)) continue;
    const parts = splitByWord(word.example, word.word);
    const hits = parts.filter(p => p.isWord);
    if (hits.length !== 1 || parts.length < 2) continue;
    if (examples.text) examples.text += '\n';
    examples.blanks.push({word,answer:hits[0].text,start:examples.text.length + (parts[0].isWord ? 0 : parts[0].text.length)});
    examples.text += word.example.trim();
    seen.add(word.example);
    if (examples.blanks.length === 5) break;
  }
  return examples.blanks.length ? examples : best;
}

export function writingMatches(text: string, word: Entry) {
  return !!word.word.trim() && !!exampleGap({word:word.word,example:text});
}

export function weeklySkills(results: QuizResult[], words: DashboardWord[]) {
  const active = new Set(words.filter(w => !w.suspendedAt).map(w => w.id));
  const counts = new Map<Skill,{ correct:number; total:number; misses:Set<string> }>();
  for (const row of results.slice(0,HISTORY_LIMIT)) {
    for (const a of row.answers ?? []) {
      if (a.flagged || !active.has(a.vocabularyId)) continue;
      const skill = skillFor(a.mode);
      for (const trial of a.adaptive ?? (skill ? [{skill, outcome:a.correct && !a.hinted ? 'pass' : 'other'}] : [])) {
        const count = counts.get(trial.skill) ?? {correct:0,total:0,misses:new Set<string>()};
        count.total++;
        if (trial.outcome === 'pass') count.correct++;
        else count.misses.add(a.vocabularyId);
        counts.set(trial.skill,count);
      }
    }
  }
  return [...counts].sort(([,a],[,b]) => a.correct/a.total - b.correct/b.total || b.total-a.total);
}
