'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, CircleHelp, Pause, Volume2 } from 'lucide-react';
import { ExampleText } from '@/components/common/ExampleText';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { LearningRewards } from '@/components/common/LearningRewards';
import { Dictation } from './Dictation';
import { SkillSummary } from './SkillSummary';
import { hintsFor, skills } from '@/lib/adaptive';
import { advance, answerCheck, giveHint, silence, learningOutcomes, type LearningSession } from '@/lib/learning';
import { clearLearning, readLearning, writeLearning } from '@/lib/learningDraft';
import { StorageService } from '@/lib/storage';
import { AUTO_SPEAK_KEY, autoSpeakEnabled, speak } from '@/lib/speech';
import { STUDY_ACTIVITY_EVENT } from '@/lib/events';

const panel = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8';
const secondary = 'min-h-11 px-2 text-sm font-semibold text-slate-600 hover:text-blue-700';
const errorText = (e: unknown) => e instanceof Error ? e.message : 'Could not save progress. Please retry.';

async function finish(s: LearningSession) {
  const current = readLearning(s.owner);
  if (!s.finished || current?.revision !== s.revision || current.id !== s.id)
    throw Error('This session changed. Reload for the latest progress.');
  if (s.practice || !s.results.some(result => !result.excluded)) return 0;
  if (await StorageService.currentUserId() !== s.owner) throw Error('Sign in to the original account to finish.');
  const live = await StorageService.getWordDetails(s.results.map(result => s.words[result.index].id));
  const { answers, reviews } = learningOutcomes(s, live);
  if (!answers.length) {
    // A successful commit followed by a lost response also changes all the review dates.
    return await StorageService.savedAttemptSize(s.id);
  }
  if (await StorageService.currentUserId() !== s.owner) throw Error('The account changed. Reload to continue.');
  const saved = await StorageService.saveQuizResult(s.id, { quizSource: 'due', quizFormat: 'mixed' }, answers, reviews);
  return saved.totalQuestions;
}

export function LearnSession({ initial, onPause }: { initial: LearningSession; onPause: () => void }) {
  const [s, setSession] = useState(initial);
  const [heardTurn, setHeardTurn] = useState(-1);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [saved, setSaved] = useState<number | null>(null);
  const saving = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const task = s.queue[0];
  const word = task && s.words[task.index];
  const q = s.check;
  const f = s.feedback;
  const total = s.words.length;
  const completed = s.results.length;
  const scored = s.results.filter(r => !r.excluded);
  const recalled = scored.filter(r => r.correct);
  const misses = scored.filter(r => !r.correct);
  const intro = task?.stage === 'intro';
  const audio = q?.type === 'dictation' || q?.type === 'listening';
  const blocked = audio && heardTurn !== s.turn;
  const peer = f?.peer !== undefined ? s.words[f.peer] : undefined;
  const label = q?.type === 'listening' ? 'Listen and choose' : q?.type === 'dictation' ? 'Dictation' : task?.stage === 'phrase' ? 'Complete the phrase' :
    task?.stage === 'contrast' ? 'Tell them apart' : intro ? 'New word' : q?.mask ? 'Complete the word' :
    q?.type === 'mcq' ? 'Choose the meaning' : q?.type === 'reverse' ? 'Choose the word' :
    q?.type === 'cloze' ? 'Choose the missing word' : q?.type === 'clozeTyping' ? 'Fill in the blank' : 'Type the word';

  function update(next: LearningSession) {
    if (s === next) return;
    try {
      setSession(writeLearning(next, s));
      setError('');
      if (next.turn !== s.turn) setInput('');
    } catch (e) { setError(errorText(e)); }
  }

  async function submit(session: LearningSession) {
    if (saving.current) return;
    saving.current = true;
    setError('');
    try {
      const count = await finish(session);
      clearLearning(session);
      setSaved(count);
      if (count) window.dispatchEvent(new Event(STUDY_ACTIVITY_EVENT));
    } catch (e) {
      setError(errorText(e));
      saving.current = false;
    }
  }

  useEffect(() => { if (s.finished) void submit(s); }, [s]);
  useEffect(() => {
    if (s.finished) return;
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    const request = new AbortController();
    if (intro && autoSpeakEnabled(localStorage.getItem(AUTO_SPEAK_KEY))) void speak(word.word, { signal: request.signal });
    return () => { request.abort(); window.speechSynthesis?.cancel(); };
  }, [s.turn, s.finished, intro, word]);

  const warning = error && <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-900">
    {error} <button className={secondary} onClick={() => window.location.reload()}>Reload</button>
  </div>;

  if (s.finished) return (
    <section className="mx-auto max-w-xl space-y-4 [overflow-wrap:anywhere]">
      <div className={panel + ' space-y-4'}>
        <p className="text-sm font-semibold text-blue-700">Learn &amp; Practice · {s.questions} answers</p>
        <h1 className="text-2xl font-bold">{completed === total ? 'Session complete' : 'Session ended'}</h1>
        {scored.length ? <p className="text-lg">You recalled <strong>{recalled.length} of {scored.length}</strong> words without a hint on the final check.</p> :
          <p>No words were scored in this session.</p>}
        <p className="text-sm text-slate-600">{recalled.filter(r => r.assisted).length} recovered after help or a mistake · {completed - scored.length} excluded · {total - completed} unfinished</p>
        {misses.length > 0 && <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
          <h2 className="mb-2 font-semibold">Review again</h2>
          {misses.map(r => <p key={r.index}><b>{s.words[r.index].word}</b> · {s.words[r.index].meaning}</p>)}
        </div>}
        <SkillSummary session={s} />
        {warning}
        {saved === null ? error ? <button className="study-primary" onClick={() => void submit(s)}>Retry save</button> :
          <p role="status">Saving results…</p> : <>
          <p role="status" className="text-sm text-blue-800">{s.practice ? 'Practice only. Your XP and schedule are unchanged.' :
            saved ? `Saved ${saved} word${saved === 1 ? '' : 's'} to your review history.` : 'No review dates changed.'}
            {!s.practice && saved < scored.length && ' Words edited, paused, removed or reviewed elsewhere were skipped.'}</p>
          <div className="flex flex-wrap gap-2">
            <Link href="/" className="study-primary">Back home</Link>
            <Link href="/quiz" className="study-secondary">Test yourself</Link>
          </div>
        </>}
      </div>
      {!!saved && <LearningRewards />}
    </section>
  );

  const pronunciation = <button type="button" aria-label="Hear pronunciation" onClick={() => void speak(word.word)}
    className="tap-target inline-grid shrink-0 place-items-center rounded-full bg-blue-50 text-blue-700"><Volume2 size={20} /></button>;
  const hints = q ? hintsFor(q, word.meaning, word.wordType) : [];
  const level = s.hintLevel ?? (s.hinted ? 1 : 0);
  return (
    <div className="mx-auto max-w-xl space-y-4 [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-3">
        <div><h1 className="font-bold text-slate-900">Learn &amp; Practice</h1>
          <p className="text-sm text-slate-600">{completed} / {total} finished · {s.questions} answers</p>
        </div>
        <button type="button" className="study-secondary shrink-0 whitespace-nowrap" onClick={onPause}><Pause size={16} /> Pause</button>
      </div>
      <div role="progressbar" aria-label="Words finished" aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed} className="h-2 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: 100 * completed / total + '%' }} />
      </div>
      {warning}
      {s.historyUnavailable && <p className="text-sm text-amber-800">Recent history unavailable. Exercises adapt to this session only.</p>}
      <section key={s.turn} className={panel + ' space-y-5'}>
        {task.round ? <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900">
          {task.round === 'final' ? 'Final challenge' : 'Next-day check'} · No hints
        </p> : task.focus && !task.checks && <p className="text-sm font-semibold text-slate-600">Focus · {skills[task.focus]}</p>}
        <h2 ref={title} tabIndex={-1} className="text-xs font-bold uppercase tracking-widest text-blue-700 outline-none">{label}</h2>
        {intro && <>
          <div>
            <div className="flex items-center gap-3"><h3 className="text-3xl font-bold">{word.word}</h3>{pronunciation}</div>
            <p className="text-sm text-slate-600">{[word.wordType, word.phonetic, word.level].filter(Boolean).join(' · ')}</p>
          </div>
          <p lang="vi" className="text-xl font-semibold">{word.meaning}</p>
          {word.example && <p className="rounded-xl bg-blue-50 p-4 leading-7"><ExampleText vocab={word} /></p>}
          {!!word.collocations.length && <div><p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Common phrases</p>
            {word.collocations.slice(0, 3).map((item, i) => <p key={i}>{item}</p>)}</div>}
          <button className="study-primary w-full" onClick={() => update(advance(s))}>Got it <ArrowRight size={17} /></button>
          <button className={secondary + ' w-full'} onClick={() => update(advance(s, 'known'))}>Already know it? Test me</button>
        </>}
        {q && <>
          <p className="text-xl font-semibold leading-relaxed">{q.prompt}</p>
          {(q.type === 'clozeTyping' || q.type === 'cloze') && <p className="text-sm text-slate-600">Meaning · {word.meaning}</p>}
          {audio && !f && <Dictation word={word.word} onHeard={() => setHeardTurn(s.turn)} onSilence={() => update(silence(s))} />}
          {q.mask && <p aria-label={q.mask.split('').map(c => c === '_' ? 'blank' : c).join(' ')}
            className="rounded-xl bg-blue-50 p-3 text-center font-mono text-2xl font-bold tracking-widest text-blue-900">{q.mask}</p>}
          {!f && (q.options.length ? <div className="grid gap-2">
            {q.options.map((option, i) => <button key={i} type="button" disabled={blocked}
              className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 p-3 text-left font-medium disabled:opacity-50 hover:border-blue-500 hover:bg-blue-50"
              onClick={() => update(answerCheck(s, option))}>
              <span className="rounded-lg bg-slate-100 px-2 py-1 text-sm text-slate-600">{'ABCD'[i]}</span>{option}
            </button>)}
          </div> : <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (!blocked) update(answerCheck(s, input.trim())); }}>
            <label className="block text-sm font-semibold text-slate-700">
              {q.mask ? 'Enter the missing letters in order or type the whole word' : 'Your answer'}
              <input disabled={blocked} value={input} onChange={e => setInput(e.target.value)} autoComplete="off" autoCorrect="off"
                autoCapitalize="off" spellCheck={false} maxLength={Math.max(256, q.correctAnswer.length)}
                className="mt-2 block min-h-12 w-full rounded-xl border border-slate-300 px-4 text-base font-normal" />
            </label>
            <button disabled={blocked || !input.trim()} className="study-primary w-full">Check</button>
          </form>)}
          {!f && level > 0 && <div role="status" className="space-y-1 rounded-xl bg-blue-50 p-3 text-sm font-medium text-blue-900">
            {hints.slice(0, level).map((hint, i) => <p key={i}>{i + 1}. {hint}</p>)}
          </div>}
          {!f && !blocked && <div className="flex flex-wrap items-center justify-between gap-2">
            {!task.round && level < hints.length &&
              <button className={secondary + ' inline-flex items-center gap-2'} onClick={() => update(giveHint(s))}><CircleHelp size={16} /> {level ? 'Next hint' : 'Hint'}</button>}
            <button className={secondary} onClick={() => update(answerCheck(s, '', true))}>I don’t know</button>
          </div>}
          {f && <>
            <div role="status" className={'space-y-2 rounded-xl p-4 ' + (f.correct ? 'bg-emerald-50 text-emerald-950' : 'bg-amber-50 text-amber-950')}>
              <p className="flex items-center gap-2 font-bold">{f.correct && <Check size={18} />}
                {f.correct ? (s.hinted ? 'Correct with a hint' : 'Correct!') : f.near ? 'Almost! Check the spelling.' : 'Let’s review'}</p>
              {!f.correct && !f.skip && <p className="text-sm">Your answer · {f.response}</p>}
              {f.spelling && <p className="font-semibold">{f.spelling.message}</p>}
              {peer && <p className="border-b border-amber-200 pb-2">You chose <b>{peer.word}</b> · {peer.meaning}</p>}
              {q.mask && <p className="text-sm">Missing letters · <strong>{q.missing?.split('').join(' · ')}</strong></p>}
              <div className="flex items-center gap-2"><b>{word.word}</b>{pronunciation}</div>
              <p lang="vi">{word.meaning}</p>
              {q.correctAnswer !== word.word && q.type !== 'mcq' && <p>Form in this sentence · <strong>{q.correctAnswer}</strong></p>}
              {word.example && <p className="text-sm leading-6"><ExampleText vocab={word} /></p>}
              {!f.correct && task.misses >= 2 && <p className="text-sm">We’ll put this word aside for now.</p>}
            </div>
            <button className="study-primary w-full" autoFocus onClick={() => update(advance(s))}>Continue <ArrowRight size={16} /></button>
          </>}
          <button className={secondary + ' w-full'} onClick={() => update(advance(s, 'exclude'))}>Exclude this word from scoring</button>
        </>}
      </section>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs leading-5 text-slate-600">Draft saved on this device. {s.practice ? 'Practice only. No XP or schedule changes.' : 'Reviews and XP sync when you finish.'}</p>
        <button className={secondary + ' shrink-0'} onClick={() => setConfirm(true)}>End early</button>
      </div>
      {confirm && <ConfirmDialog title="End this session?" confirmLabel="End session"
        message={s.practice ? 'This practice has no effect on your schedule.' : 'Only completed words will be saved. Unfinished words keep their existing schedules.'}
        onCancel={() => setConfirm(false)} onConfirm={() => {
          setConfirm(false);
          const next = s.feedback ? advance(s) : s;
          update({ ...next, finished: true });
        }} />}
    </div>
  );
}
