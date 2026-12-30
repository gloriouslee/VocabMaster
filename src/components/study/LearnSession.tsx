'use client';

import { useMessage } from '@/components/Appearance';
import { useLabel, useText } from '@/components/Appearance';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useReconnect } from '@/components/common/Connection';
import { pilotActive } from '@/lib/reliability';
import { ContextPractice } from './ContextPractice';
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
  const ui = useMessage();
  const translate = useLabel();
  const t = useText();
  const [s, setSession] = useState(initial);
  const [heardTurn, setHeardTurn] = useState(-1);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [saved, setSaved] = useState<number | null>(null);
  const saving = useRef(false);
  const answer = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const reveal = () => {
      if (answer.current && document.activeElement === answer.current)
        answer.current.closest('form')?.scrollIntoView({ block: 'nearest' });
    };
    viewport?.addEventListener('resize', reveal);
    return () => viewport?.removeEventListener('resize', reveal);
  }, []);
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
  const label = q?.type === 'listening' ? translate("Listen and choose") : q?.type === 'dictation' ? translate("Dictation") : task?.stage === 'phrase' ? translate("Complete the phrase") :
    task?.stage === 'contrast' ? translate("Tell them apart") : intro ? translate("New word") : q?.mask ? translate("Complete the word") :
    q?.type === 'mcq' ? translate("Choose the meaning") : q?.type === 'reverse' ? translate("Choose the word") :
    q?.type === 'cloze' ? translate("Choose the missing word") : q?.type === 'clozeTyping' ? translate("Fill in the blank") : translate("Type the word");

  function update(next: LearningSession) {
    if (s === next) return;
    try {
      setSession(writeLearning(next, s));
      setError('');
      if (next.turn !== s.turn) setInput('');
    } catch (e) { setError(errorText(e)); }
  }

  const submit = useCallback(async (session: LearningSession) => {
    if (saving.current) return;
    if (!session.practice && pilotActive() && !navigator.onLine) {
      setError(t('Saved on this device. Waiting for a connection.', 'Đã lưu trên thiết bị. Đang chờ kết nối.'));
      return;
    }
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
  }, [t]);

  useReconnect(() => {
    if (s.finished && error && saved === null) void submit(s);
  });
  useEffect(() => { if (s.finished) void submit(s); }, [s,submit]);
  useEffect(() => {
    if (s.finished) return;
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    const request = new AbortController();
    if (intro && autoSpeakEnabled(localStorage.getItem(AUTO_SPEAK_KEY))) void speak(word.word, { signal: request.signal });
    return () => { request.abort(); window.speechSynthesis?.cancel(); };
  }, [s.turn, s.finished, intro, word]);

  const warning = error && <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-900">
    {ui(error)} <button className={secondary} onClick={() => window.location.reload()}>{translate("Reload")}</button>
  </div>;

  if (s.finished) return (
    <section className="mx-auto max-w-xl space-y-4 [overflow-wrap:anywhere]">
      <div className={panel + ' space-y-4'}>
        <p className="text-sm font-semibold text-blue-700">{translate('Learn & Practice')} · {s.questions} {t('answers','câu trả lời')}</p>
        <h1 className="text-2xl font-bold">{completed === total ? translate("Session complete") : translate("Session ended")}</h1>
        {scored.length ? <p className="text-lg">{t('You recalled','Bạn tự nhớ được')} <strong>{recalled.length}/{scored.length}</strong> {t('words without a hint on the final check.', 'từ ở lần kiểm tra cuối.')}</p> :
          <p>{ui("No words were scored in this session.")}</p>}
        <p className="text-sm text-slate-600">{recalled.filter(r => r.assisted).length} {t('recovered after help or a mistake','từ nhớ lại sau gợi ý hoặc trả lời sai')} · {completed - scored.length} {t('excluded','bỏ qua')} · {total - completed} {t('unfinished','chưa xong')}</p>
        {misses.length > 0 && <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
          <h2 className="mb-2 font-semibold">{translate("Review again")}</h2>
          {misses.map(r => <p key={r.index}><b>{s.words[r.index].word}</b> · {s.words[r.index].meaning}</p>)}
        </div>}
        <SkillSummary session={s} />
        {warning}
        {saved === null ? error ? <button className="study-primary" onClick={() => void submit(s)}>{translate("Retry save")}</button> :
          <p role="status">{translate("Saving results…")}</p> : <>
          <p role="status" className="text-sm text-blue-800">{s.practice ? translate("Practice only. Your XP and schedule are unchanged.") :
            saved ? t(`Saved ${saved} word${saved === 1 ? '' : 's'} to your review history.`, `Đã lưu ${saved} từ vào lịch sử ôn tập.`) : translate("No review dates changed.")}
            {!s.practice && saved < scored.length && " " + ui("Words edited, paused, removed or reviewed elsewhere were skipped.")}</p>
          <div className="flex flex-wrap gap-2">
            <Link href="/" className="study-primary">{translate("Back home")}</Link>
            <Link href="/quiz" className="study-secondary">{translate("Test yourself")}</Link>
          </div>
        </>}
      </div>
      {saved !== null && (s.practice || saved === scored.length) && <ContextPractice words={scored.map(r => s.words[r.index])} />}
      {!!saved && <LearningRewards />}
    </section>
  );

  const pronunciation = <button type="button" aria-label={ui("Hear pronunciation")} onClick={() => void speak(word.word)}
    className="tap-target inline-grid shrink-0 place-items-center rounded-full bg-blue-50 text-blue-700"><Volume2 size={20} /></button>;
  const hints = q ? hintsFor(q, word.meaning, word.wordType) : [];
  const level = s.hintLevel ?? (s.hinted ? 1 : 0);
  return (
    <div className="mx-auto max-w-xl space-y-4 [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-3">
        <div><h1 className="font-bold text-slate-900">{translate("Learn & Practice")}</h1>
          <p className="text-sm text-slate-600">{completed} / {total} {t('finished','đã xong')} · {s.questions} {t('answers','lượt trả lời')}</p>
        </div>
        <button type="button" className="study-secondary shrink-0 whitespace-nowrap" onClick={onPause}><Pause size={16} /> {translate("Pause")}</button>
      </div>
      <div role="progressbar" aria-label={ui("Words finished")} aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed} className="h-2 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: 100 * completed / total + '%' }} />
      </div>
      {warning}
      {s.historyUnavailable && <p className="text-sm text-amber-800">{ui("Recent history unavailable. Exercises adapt to this session only.")}</p>}
      <section key={s.turn} className={panel + ' animate-fade-in space-y-4 border-t-4 border-t-blue-500'}>
        {task.round ? <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900">
          {task.round === 'final' ? translate("Final challenge") : translate("Next-day check")} {translate("· No hints")}
        </p> : task.focus && !task.checks && <p className="text-sm font-semibold text-slate-600">{t('Focus','Trọng tâm')} · {translate(skills[task.focus])}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 ref={title} tabIndex={-1} className="text-xs font-bold uppercase tracking-widest text-blue-700 outline-none">{translate(label)}</h2>
          {task.checks > 0 && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
            {t('Check','Lượt')} {task.checks + 1}
          </span>}
        </div>
        {intro && <>
          <div>
            <div className="flex items-center gap-3"><h3 className="text-3xl font-bold">{word.word}</h3>{pronunciation}</div>
            <p className="text-sm text-slate-600">{[ui(word.wordType), word.phonetic, word.level].filter(Boolean).join(' · ')}</p>
          </div>
          <p lang="vi" className="text-xl font-semibold">{word.meaning}</p>
          {word.example && <p className="rounded-xl bg-blue-50 p-4 leading-7"><ExampleText vocab={word} /></p>}
          {!!word.collocations.length && <div><p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">{translate("Common phrases")}</p>
            {word.collocations.slice(0, 3).map((item, i) => <p key={i}>{item}</p>)}</div>}
          <button className="study-primary w-full" onClick={() => update(advance(s))}>{translate("Got it")} <ArrowRight size={17} /></button>
          <button className={secondary + ' w-full'} onClick={() => update(advance(s, 'known'))}>{translate("Already know it? Test me")}</button>
        </>}
        {q && <>
          <p className="text-xl font-semibold leading-relaxed">{audio ? translate(q.prompt) : q.prompt}</p>
          {(q.type === 'clozeTyping' || q.type === 'cloze') && <p className="text-sm text-slate-600">{translate('Meaning')} · {word.meaning}</p>}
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
              {q.mask ? translate("Enter the missing letters in order or type the whole word") : translate("Your answer")}
              <input ref={answer} enterKeyHint="go" disabled={blocked} value={input} onChange={e => setInput(e.target.value)} autoComplete="off" autoCorrect="off"
                autoCapitalize="off" spellCheck={false} maxLength={Math.max(256, q.correctAnswer.length)}
                className="mt-2 block min-h-12 w-full rounded-xl border border-slate-300 px-4 text-base font-normal" />
            </label>
            <div className="answer-action bg-white"><button disabled={blocked || !input.trim()} className="study-primary w-full">{translate("Check")}</button></div>
          </form>)}
          {!f && level > 0 && <div role="status" className="space-y-1 rounded-xl bg-blue-50 p-3 text-sm font-medium text-blue-900">
            {hints.slice(0, level).map((hint, i) => <p key={i}>{i + 1}. {audio && i === 0 ? hint : t(hint, hint.replace(/^Starts with /, 'Bắt đầu bằng ').replace(/^(.*?) · /, (_, type) => ui(type) + ' · ').replace(/ missing characters?$/, ' ký tự còn thiếu').replace(/ characters?$/, ' ký tự'))}</p>)}
          </div>}
          {!f && !blocked && <div className="flex flex-wrap items-center justify-between gap-2">
            {!task.round && level < hints.length &&
              <button className={secondary + ' inline-flex items-center gap-2'} onClick={() => update(giveHint(s))}><CircleHelp size={16} /> {level ? translate("Next hint") : translate("Hint")}</button>}
            <button className={secondary} onClick={() => update(answerCheck(s, '', true))}>{translate("I don’t know")}</button>
          </div>}
          {f && <>
            <div role="status" className={'space-y-2 rounded-xl p-4 ' + (f.correct ? 'bg-emerald-50 text-emerald-950' : 'bg-amber-50 text-amber-950')}>
              <p className="flex items-center gap-2 font-bold">{f.correct && <Check size={18} />}
                {f.correct ? (s.hinted ? translate("Correct with a hint") : translate("Correct!")) : f.near ? translate("Almost! Check the spelling.") : translate("Let’s review")}</p>
              {!f.correct && !f.skip && <p className="text-sm">{translate("Your answer ·")} {f.response}</p>}
              {f.spelling && <p className="font-semibold">{t(f.spelling.message, f.spelling.message.replace(/^Add /, 'Thêm ').replace(/^Remove /, 'Bỏ ').replace(/^Use /, 'Dùng ').replace(' instead of ', ' thay cho ').replace(/^Swap /, 'Đổi ').replace(' to ', ' thành ').replace(' at position ', ' ở vị trí '))}</p>}
              {peer && <p className="border-b border-amber-200 pb-2">{t('You chose','Bạn đã chọn')} <b>{peer.word}</b> · {peer.meaning}</p>}
              {q.mask && <p className="text-sm">{translate("Missing letters ·")} <strong>{q.missing?.split('').join(' · ')}</strong></p>}
              <div className="flex items-center gap-2"><b>{word.word}</b>{pronunciation}</div>
              <p lang="vi">{word.meaning}</p>
              {q.correctAnswer !== word.word && q.type !== 'mcq' && <p>{ui("Form in this sentence ·")} <strong>{q.correctAnswer}</strong></p>}
              {word.example && <p className="text-sm leading-6"><ExampleText vocab={word} /></p>}
              {!f.correct && task.misses >= 2 && <p className="text-sm">{ui("We’ll put this word aside for now.")}</p>}
            </div>
            <div className="answer-action bg-white"><button className="study-primary w-full" autoFocus onClick={() => update(advance(s))}>{translate("Continue")} <ArrowRight size={16} /></button></div>
          </>}
          <button className={secondary + ' w-full'} onClick={() => update(advance(s, 'exclude'))}>{translate("Exclude this word from scoring")}</button>
        </>}
      </section>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs leading-5 text-slate-600">{translate("Draft saved on this device.")} {s.practice ? translate("Practice only. No XP or schedule changes.") : translate("Reviews and XP sync when you finish.")}</p>
        <button className={secondary + ' shrink-0'} onClick={() => setConfirm(true)}>{translate("End early")}</button>
      </div>
      {confirm && <ConfirmDialog title={translate("End this session?")} confirmLabel={translate("End session")}
        message={s.practice ? translate("This practice has no effect on your schedule.") : translate("Only completed words will be saved. Unfinished words keep their existing schedules.")}
        onCancel={() => setConfirm(false)} onConfirm={() => {
          setConfirm(false);
          const next = s.feedback ? advance(s) : s;
          update({ ...next, finished: true });
        }} />}
    </div>
  );
}
