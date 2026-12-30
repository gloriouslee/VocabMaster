'use client';

import { useMessage } from '@/components/Appearance';
import { useReconnect } from '@/components/common/Connection';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, CheckCircle2, XCircle, ArrowRight, LogOut, AlertTriangle, Lightbulb } from 'lucide-react';
import { QuizAnswer, QuizQuestion, TYPE_LABELS, isAnswerCorrect, isNearSpelling, isTypedType } from '@/lib/quizBuilder';
import { speak as speakAloud } from '@/lib/speech';
import { ExampleText } from '@/components/common/ExampleText';
import { quizCombo } from '@/lib/rewards';

export type { QuizQuestion, QuizAnswer };

interface QuizSessionProps {
  questions: QuizQuestion[];
  initialAnswers?: QuizAnswer[];
  initialHint?: string;
  mode: 'Scheduled review' | 'Quick check' | 'Retry round';
  /** Called after every answer so the quiz can be resumed after a reload. */
  onProgress: (answers: QuizAnswer[], hintFor?: string) => void;
  onComplete: (answers: QuizAnswer[]) => Promise<void>;
  onExit: () => void;
}


export function QuizSession({ questions, initialAnswers = [], initialHint, mode, onProgress, onComplete, onExit }: QuizSessionProps) {
  const ui = useMessage();
  const practice = mode === 'Retry round';
  // A saved quiz whose last question was already answered resumes on that question,
  // shown in its answered state, so the learner can still open the results.
  const resumedComplete = questions.length > 0 && initialAnswers.length >= questions.length;
  const lastSaved = resumedComplete ? initialAnswers[questions.length - 1] : null;
  const [answers, setAnswers] = useState<QuizAnswer[]>(resumedComplete ? initialAnswers.slice(0, questions.length - 1) : initialAnswers);
  const [selected, setSelected] = useState<string | null>(lastSaved ? lastSaved.selectedAnswer : null);
  const [typed, setTyped] = useState(lastSaved && isTypedType(lastSaved.question.type) ? lastSaved.selectedAnswer : '');
  // Id of the question whose hint the learner opened; a new question starts hidden again.
  const [hintFor, setHintFor] = useState<string | undefined>(lastSaved?.hinted ? lastSaved.question.id : initialHint);
  const [isSaving, setIsSaving] = useState(false);
  const [flagged, setFlagged] = useState(Boolean(lastSaved?.flagged));
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef<QuizAnswer[] | null>(resumedComplete ? initialAnswers.slice(0, questions.length) : null);

  const currentIndex = answers.length;
  const question = questions[currentIndex];
  const isAnswered = selected !== null;
  const isCorrect = isAnswered && question ? isAnswerCorrect(question, selected) : false;
  const isTyped = question ? isTypedType(question.type) : false;
  const isAudio = question?.type === 'listening' || question?.type === 'dictation';
  const isSentence = question?.type === 'cloze' || question?.type === 'clozeTyping';
  const hintShown = question ? hintFor === question.id : false;

  const speak = useCallback((text: string) => void speakAloud(text), []);

  // Read listening and dictation questions aloud as soon as they appear.
  useEffect(() => {
    if ((question?.type === 'listening' || question?.type === 'dictation') && question.audioText) speak(question.audioText);
  }, [question, speak]);

  const submitAnswer = (value: string) => {
    if (!question || isAnswered || pendingRef.current) return;
    setSelected(value);
    const record: QuizAnswer = { question, selectedAnswer: value, isCorrect: isAnswerCorrect(question, value), hinted: hintShown };
    const next = [...answers, record];
    // Hold the answer in `selected` until "Next"; progress is persisted right away.
    onProgress(next);
    pendingRef.current = next;
  };

  const toggleFlag = () => {
    const pending = pendingRef.current;
    if (!pending || isSaving || error) return;
    const next = pending.map(answer => answer.question.id === question.id ? { ...answer, flagged: !flagged } : answer);
    setFlagged(!flagged);
    pendingRef.current = next;
    onProgress(next);
  };

  const handleNext = async () => {
    const next = pendingRef.current;
    if (!next) return;
    pendingRef.current = null;
    setError(null);
    if (next.length >= questions.length) {
      setIsSaving(true);
      try {
        await onComplete(next);
      } catch (saveError) {
        pendingRef.current = next;
        setError(saveError instanceof Error ? ui(saveError.message) : ui("Unable to save quiz results."));
      } finally {
        setIsSaving(false);
      }
      return;
    }
    setFlagged(false);
    setAnswers(next);
    setSelected(null);
    setTyped('');
  };

  useReconnect(() => {
    if (error && !isSaving && pendingRef.current) void handleNext();
  });
  const latest = useRef({ submitAnswer, handleNext, question, isAnswered, speak });
  latest.current = { submitAnswer, handleNext, question, isAnswered, speak };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const state = latest.current;
      if (!state.question || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (state.isAnswered) {
        if (event.key === 'Enter' || event.key === ' ') {
          if (target?.closest('button, a, summary')) return;
          event.preventDefault();
          void state.handleNext();
        }
        return;
      }
      const index = ['1', '2', '3', '4'].indexOf(event.key) >= 0
        ? Number(event.key) - 1
        : ['a', 'b', 'c', 'd'].indexOf(event.key.toLowerCase());
      if (index >= 0 && state.question.options[index]) state.submitAnswer(state.question.options[index]);
      // Only read the prompt aloud when the word is not the answer being asked for.
      else if (event.key.toLowerCase() === 'p' && ['listening', 'dictation', 'mcq'].includes(state.question.type)) {
        state.speak(state.question.audioText || state.question.vocab.word);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!question) return null;

  const progressPercent = Math.round(((currentIndex + Number(isAnswered)) / questions.length) * 100);
  const currentCombo = quizCombo(selected === null ? answers : [
    ...answers, { question, selectedAnswer: selected, isCorrect, hinted: hintShown, flagged },
  ]).current;
  const isLast = currentIndex + 1 >= questions.length;
  const promptLabel: Record<QuizQuestion['type'], string> = {
    mcq: ui("What is the Vietnamese meaning of:"),
    reverse: ui("What is the English word for:"),
    cloze: ui("Which word fits the blank?"),
    typing: ui("Type the English word for:"),
    listening: ui("Listening"),
    dictation: ui("Dictation"),
    clozeTyping: ui("Type the word that fits the blank"),
  };

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
        <span className="font-semibold text-slate-700">{ui(mode)}{practice && " " + ui("· No saves, XP or schedule changes")}</span>
        <span role="status" className="font-bold text-emerald-700">{currentCombo >= 2 && ui("{0} in a row without hints", currentCombo)}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-sm font-semibold text-slate-600">{ui("Question")} {currentIndex + 1} {ui("of")} {questions.length}</span>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700">{ui(TYPE_LABELS[question.type])}</span>
          <button type="button" onClick={onExit} disabled={isSaving} className="inline-flex min-h-[44px] touch-manipulation items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800">
            <LogOut className="h-3.5 w-3.5" /> {practice ? ui("Back to results") : ui("Save & exit")}
          </button>
        </div>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80" role="progressbar" aria-label={ui("Quiz progress")} aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-2 rounded-full bg-blue-600 transition-all duration-300" style={{ width: `${progressPercent}%` }} />
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{ui(error)}</span>
          <button type="button" onClick={() => void handleNext()} className="-my-2 min-h-[44px] touch-manipulation px-2 font-semibold underline">{ui("Retry")}</button>
        </p>
      )}

      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{promptLabel[question.type]}</p>
          {isAudio ? (
            <button type="button" onClick={() => speak(question.audioText || '')} className="mx-auto flex min-h-[44px] touch-manipulation items-center gap-2 rounded-2xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700" aria-label={ui("Play the word again")}>
              <Volume2 className="h-5 w-5" /> {ui("Play again")} <kbd className="hide-on-touch hidden rounded bg-white/20 px-1.5 text-[10px] sm:inline">P</kbd>
            </button>
          ) : (
            <div className="flex items-center justify-center gap-2">
              <h2 className={`min-w-0 break-words font-bold text-slate-900 ${isSentence ? 'text-xl italic leading-relaxed' : 'text-3xl'}`}>
                {/* After answering, the cloze blank is filled in and the word highlighted. */}
                {isSentence ? <>“{isAnswered && question.vocab.example ? <ExampleText vocab={question.vocab} /> : question.prompt}”</> : question.prompt}
              </h2>
              {question.type === 'mcq' && (
                <button type="button" onClick={() => speak(question.prompt)} aria-label={ui("Pronounce {0}", question.prompt)} className="inline-flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full text-slate-500 hover:bg-slate-200/50 hover:text-blue-600">
                  <Volume2 className="h-5 w-5" />
                </button>
              )}
            </div>
          )}
          {question.subPrompt && (
            <p className={isSentence ? 'text-sm text-slate-600' : 'font-mono text-sm font-semibold text-blue-600'}>
              {isSentence ? ui("Meaning · {0}", question.subPrompt) : question.subPrompt}
            </p>
          )}
          {/* Typed questions keep their extra clue (phonetic or meaning) behind a button, so it costs a deliberate choice. */}
          {question.hint && !isAnswered && (
            hintShown ? (
              <p className={`animate-fade-in text-sm ${question.type === 'clozeTyping' ? 'font-mono font-semibold text-blue-600' : 'text-slate-600'}`}>{question.hint}</p>
            ) : (
              <button type="button" onClick={() => { setHintFor(question.id); onProgress(answers, question.id); }} className="mx-auto inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-slate-500 hover:bg-slate-200/50 hover:text-blue-600">
                <Lightbulb className="h-3.5 w-3.5" /> {ui("Show hint")}
              </button>
            )
          )}
        </div>

        {isTyped ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (typed.trim()) submitAnswer(typed.trim());
            }}
            className="flex gap-2"
          >
            <input
              key={question.id}
              type="text"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              disabled={isAnswered}
              enterKeyHint="done"
              autoFocus
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-label={question.type === 'dictation' ? ui("Type the word you hear") : ui("Type the English word")}
              placeholder={ui("Type your answer…")}
              className={`min-h-[44px] min-w-0 flex-1 rounded-xl border-2 px-3 py-3 text-center text-base outline-none ${
                isAnswered ? (isCorrect ? 'border-emerald-500 bg-emerald-50' : 'border-rose-500 bg-rose-50') : 'border-slate-300 focus:border-blue-500'
              }`}
            />
            {!isAnswered && (
              <button type="submit" disabled={!typed.trim()} className="min-h-[44px] touch-manipulation rounded-xl bg-blue-600 px-5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">{ui("Check")}</button>
            )}
          </form>
        ) : (
          <div role="radiogroup" aria-label={ui("Answer options")} className="grid grid-cols-1 gap-2.5 [overflow-wrap:anywhere]">
            {question.options.map((option, index) => {
              const isChosen = selected === option;
              const isRight = option === question.correctAnswer;
              let style = 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40';
              if (isAnswered) {
                if (isRight) style = 'border-emerald-500 bg-emerald-50 text-emerald-900 font-bold';
                else if (isChosen) style = 'border-rose-500 bg-rose-50 text-rose-900 font-bold';
                else style = 'border-slate-200 bg-white text-slate-400';
              }
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={isChosen}
                  onClick={() => submitAnswer(option)}
                  disabled={isAnswered}
                  className={`flex min-h-[44px] w-full touch-manipulation items-center justify-between rounded-2xl border-2 p-3.5 text-left text-sm transition-all ${style}`}
                >
                  <span className="flex items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xs font-bold text-slate-600">{String.fromCharCode(65 + index)}</span>
                    <span>{option}</span>
                  </span>
                  {isAnswered && isRight && <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />}
                  {isAnswered && isChosen && !isRight && <XCircle className="h-5 w-5 shrink-0 text-rose-600" />}
                </button>
              );
            })}
          </div>
        )}

        <div aria-live="polite">
          {isAnswered && (
            <div className={`animate-fade-in space-y-2 rounded-2xl border p-4 text-sm ${isCorrect ? 'border-emerald-200 bg-emerald-50/60' : 'border-rose-200 bg-rose-50/60'}`}>
              <p className={`flex items-center gap-1.5 font-bold ${isCorrect ? 'text-emerald-800' : 'text-rose-800'}`}>
                {isCorrect ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                {isCorrect ? ui("Correct!") : isNearSpelling(question, selected || '') ? ui("Almost — check the spelling: “{0}”", question.correctAnswer) : isTyped ? ui("Not quite — the answer is “{0}”", question.correctAnswer) : ui("Not quite")}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-slate-800">
                <span className="text-base font-extrabold">{question.vocab.word}</span>
                {question.vocab.phonetic && <span className="font-mono text-xs text-slate-600">{question.vocab.phonetic}</span>}
                <button type="button" onClick={() => speak(question.vocab.word)} aria-label={ui("Pronounce {0}", question.vocab.word)} className="-my-2 inline-flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full text-slate-500 hover:bg-white hover:text-blue-600">
                  <Volume2 className="h-4 w-4" />
                </button>
                <span className="text-slate-600">· {question.vocab.meaning}</span>
              </div>
              {/* A cloze question already shows the filled-in sentence above, so it is not repeated here. */}
              {question.vocab.example && !isSentence && (
                <p className="flex items-start gap-1.5 text-xs italic leading-relaxed text-slate-600">
                  <span>“<ExampleText vocab={question.vocab} />”</span>
                  <button type="button" onClick={() => speak(question.vocab.example || '')} aria-label={ui("Read the example sentence aloud")} className="-my-3 inline-flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full text-slate-500 not-italic hover:bg-white hover:text-blue-600">
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                </p>
              )}
              {isSentence && isTyped && !isCorrect && selected?.trim().toLowerCase() === question.vocab.word.toLowerCase() && (
                <p>{ui("You found the base word. This sentence needs the form “")}{question.correctAnswer}”.</p>
              )}
              <button type="button" aria-pressed={flagged} onClick={toggleFlag} disabled={isSaving || Boolean(error)}
                className="min-h-11 text-left text-sm font-semibold text-blue-800 underline underline-offset-4">
                {flagged ? ui("Undo exclusion") : ui("Flag a problem and exclude this question")}
              </button>
              {flagged && <p role="status">{ui("Excluded from your score, mistakes and review schedule.")}</p>}
              {!flagged && !practice && isCorrect && hintShown && (
                <p className="text-xs text-slate-600">{ui("With a hint, this counts toward your score only. No XP or schedule change.")}</p>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="hide-on-touch hidden text-xs text-slate-500 sm:block">
            {isAnswered ? <><kbd className="rounded bg-slate-100 px-1">Enter</kbd> {ui("next")}</> : isTyped ? ui("Type then press Enter") : <><kbd className="rounded bg-slate-100 px-1">1–4</kbd> {ui("or")} <kbd className="rounded bg-slate-100 px-1">A–D</kbd> {ui("to answer")}</>}
          </span>
          {isAnswered && (
            <button
              type="button"
              onClick={() => void handleNext()}
              disabled={isSaving}
              className="ml-auto flex w-full sm:w-auto min-h-[44px] touch-manipulation items-center justify-center gap-2 rounded-2xl bg-slate-900 px-6 py-3 text-sm font-bold text-white shadow-md transition-colors hover:bg-slate-800 disabled:opacity-60"
            >
              <span>{isSaving ? ui("Saving…") : isLast ? ui("View results") : ui("Next question")}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
