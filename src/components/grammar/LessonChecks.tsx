'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { checks } from '@/lib/grammar/checks';
import { lessons } from '@/lib/grammar/lessons';
import { StorageService } from '@/lib/storage';

import { link, practice } from './shared';

function Choice({ title, options, answer, note, onPick }: {
  title: string; options: string[]; answer: string; note: string; onPick: (right: boolean) => void;
}) {
  const [picked, pick] = useState('');
  return <fieldset className="min-w-0 space-y-2">
    <legend className="font-semibold">{title}</legend>
    {options.map(option => <button key={option} type="button" lang="en" disabled={!!picked}
      onClick={() => { pick(option); onPick(option === answer); }}
      className={'block min-h-11 w-full rounded-xl border px-4 py-2 text-left font-medium ' +
        (!picked ? 'border-slate-300 bg-white hover:border-blue-500' : option === answer ?
          'border-emerald-500 bg-emerald-50 text-emerald-900' : 'border-slate-200 text-slate-600')}>
      {picked && (option === answer ? '✓ ' : '✗ ')}{option}
    </button>)}
    <div role="status" className="text-sm leading-6">
      {picked && <><strong>{picked === answer ? 'Chính xác. ' : 'Đáp án đúng là “' + answer + '”. '}</strong>{note}</>}
    </div>
  </fieldset>;
}

export function LessonChecks({ code, total, children }: { code: string; total: number; children: React.ReactNode }) {
  const [sentence, answer, other, why, lemma] = checks[code];
  const lesson = lessons[code];
  const [word, setWord] = useState<Awaited<ReturnType<typeof StorageService.findLessonWord>>>();
  const [scores, setScores] = useState<(boolean | undefined)[]>([]);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    StorageService.findLessonWord(lemma).then(match => {
      if (current) setWord(match);
    }).catch(() => { /* The lesson works offline without a library match. */ });
    return () => { current = false; };
  }, [lemma]);
  const record = (i: number) => (right: boolean) => setScores(prev => {
    const copy = [...prev];
    copy[i] = right;
    return copy;
  });
  const order = (a: string, b: string, offset: number) =>
    (code.charCodeAt(0) + Number(code.slice(1)) + round + offset * lesson.fix.length) % 2 ? [a,b] : [b,a];
  return <div key={round} className="space-y-5">
    <section className="space-y-3 rounded-xl border border-blue-200 p-4">
      <h2 className="font-bold text-blue-800">01 · Điền vào chỗ trống</h2>
      <p className="text-sm text-slate-600">Luyện thử tại chỗ · Không tính điểm hay đổi lịch ôn.</p>
      <Choice title={sentence} options={order(answer, other, 0)} answer={answer} note={why} onPick={record(0)} />
      {word && scores[0] !== undefined && <div className="rounded-xl bg-blue-50 p-3 [overflow-wrap:anywhere]">
        <p className="text-sm font-semibold text-blue-800">Từ trong thư viện · {word.word}</p>
        <details><summary className="min-h-11 cursor-pointer py-2">Bạn còn nhớ nghĩa của từ này?</summary>
          <p>{word.meaning}</p><p lang="en">{word.example}</p>
          <Link href={'/study?start=1&practice=1&ids=' + word.id} className={link}>Luyện riêng từ này</Link>
        </details>
      </div>}
    </section>
    {children}
    <h2 className="text-lg font-bold">Lỗi thường gặp</h2>
    <Choice title="02 · Câu nào đúng?" options={order(lesson.fix, lesson.mistake, 1)}
      answer={lesson.fix} note={lesson.note} onPick={record(1)} />
    {scores[0] !== undefined && scores[1] !== undefined && <div className="rounded-xl bg-slate-50 p-4">
      <p role="status" className="font-semibold">Bạn đã trả lời đúng {scores.filter(Boolean).length}/2 câu.</p>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        {total > 0 && <Link className="study-primary" href={practice + '&topic=' + code}>Luyện tổng hợp cuối bài</Link>}
        <button className={link} onClick={() => { setScores([]); setRound(round + 1); }}>Thử lại</button>
      </div>
    </div>}
  </div>;
}
