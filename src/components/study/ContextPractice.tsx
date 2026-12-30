'use client';
import { useMemo, useState } from 'react';
import { BookOpen, PenLine } from 'lucide-react';
import { useText } from '@/components/Appearance';
import { readingFor, writingMatches, type Entry } from '@/lib/content';
import { normalizeWord } from '@/lib/normalizeWord';

export function ContextPractice({ words }: { words: Entry[] }) {
  const t = useText();
  const [open, setOpen] = useState(false);
  if (!words.length) return null;
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 [overflow-wrap:anywhere]">
    <button type="button" className="flex min-h-11 w-full items-center gap-2 text-left font-bold text-blue-800"
      aria-expanded={open} onClick={() => setOpen(!open)}>
      <BookOpen size={19} />{t('Read & write in context','Đọc và viết theo ngữ cảnh')}
      <span className="ml-auto">{open ? '−' : '+'}</span>
    </button>
    <div hidden={!open}><Practice words={words} /></div>
  </section>;
}

function Practice({ words }: { words: Entry[] }) {
  const t = useText();
  const {title,text,blanks} = useMemo(() => readingFor(words), [words]);
  const [step, move] = useState(-1);
  const [value, type] = useState('');
  const [score, setScore] = useState(0);
  const [checked, check] = useState(false);
  const [draft, write] = useState('');
  const [review, setReview] = useState(false);
  const current = blanks[step];
  const right = current && normalizeWord(value) === normalizeWord(current.answer);
  const targets = blanks.length ? blanks.map(b => b.word) : words.slice(0,5);
  const used = targets.filter(w => writingMatches(draft,w));
  function next(n: number) { move(n); type(''); check(false); if (n < 0) setScore(0); }
  return <div className="space-y-4 pt-2">
    <p className="text-sm text-slate-600">{t('Practice only. Your draft stays here until you leave this page.',
      'Luyện thử, không tính điểm. Bản nháp chỉ giữ đến khi bạn rời trang.')}</p>
    {!!blanks.length && <>
      <div className="rounded-xl bg-blue-50 p-4">
        <h3 className="mb-2 font-bold text-blue-800">{title || t('Your examples','Ví dụ của bạn')}</h3>
        <p lang="en" className="whitespace-pre-line leading-8">{blanks.map((b,i) =>
          <span key={b.start}>{text.slice(i ? blanks[i-1].start + blanks[i-1].answer.length : 0,b.start)}
            <strong className="rounded bg-white px-1 text-blue-900">{i === step && !checked ? '_____' : b.answer}</strong>
          </span>)}{text.slice(blanks.at(-1)!.start + blanks.at(-1)!.answer.length)}</p>
      </div>
      {step < 0 ? <button className="study-secondary" onClick={() => next(0)}>
        {t('Fill the gaps','Điền từ còn thiếu')} · {blanks.length}
      </button> : current ? <form className="space-y-2" onSubmit={e => {
        e.preventDefault();
        if (checked) next(step+1);
        else if (value.trim()) { check(true); if (right) setScore(score+1); }
      }}>
        <label className="block text-sm font-semibold">{step+1}/{blanks.length} · {current.word.meaning}
          <input className="mt-2 block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base"
            value={value} readOnly={checked} autoComplete="off" spellCheck={false} onChange={e => type(e.target.value)} />
        </label>
        <p role="status">{checked && (right ? t('Correct','Chính xác') : t('In the text','Trong bài') + ' · ' + current.answer)}</p>
        <button className="study-primary" disabled={!value.trim()}>{checked ? t('Next','Tiếp theo') : t('Check answer','Kiểm tra đáp án')}</button>
      </form> : <div className="flex flex-wrap items-center gap-3">
        <strong role="status">{t('Correct','Đúng')} · {score}/{blanks.length}</strong>
        <button className="study-secondary" onClick={() => next(-1)}>{t('Read again','Đọc lại')}</button>
      </div>}
    </>}
    <div className="space-y-3 border-t border-slate-200 pt-4">
      <h3 className="flex items-center gap-2 font-bold"><PenLine size={18} />{t('Write your own example','Tự viết ví dụ')}</h3>
      <p className="text-sm text-slate-600">{title ?
        t('Suggest one change in your community and explain its effect using words from the passage.',
          'Đề xuất một thay đổi trong cộng đồng và giải thích tác động bằng các từ trong đoạn văn.') :
        t('Describe a real situation using one or more of these words.', 'Mô tả một tình huống thực tế bằng một hoặc nhiều từ dưới đây.')}</p>
      <div className="flex flex-wrap gap-2">{targets.map((w,i) => <span key={i}
        className={'rounded-lg px-2 py-1 text-sm font-semibold ' + (used.includes(w) ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700')}>
        {used.includes(w) && '✓ '}{w.word}
      </span>)}</div>
      <textarea maxLength={2000} rows={4} aria-label={t('Your writing','Bài viết của bạn')} value={draft}
        onChange={e => {write(e.target.value); setReview(false);}} className="w-full rounded-xl border border-slate-300 bg-white p-3" />
      <button disabled={!draft.trim()} className="study-secondary" onClick={() => setReview(true)}>
        {t('Review word use','Xem lại cách dùng từ')}
      </button>
      {review && <div role="status" className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
        <strong>{t('Target words found','Từ nhận diện được')} · {used.length}/{targets.length}</strong>
        <p>{t('Checks word forms only. Compare the meaning and grammar with the examples.',
          'Chỉ nhận diện dạng từ. Hãy đối chiếu nghĩa và ngữ pháp với ví dụ.')}</p>
        {targets.map((w,i) => <p key={i}><b>{w.word}</b> · {w.meaning}<br />{w.example}</p>)}
      </div>}
    </div>
  </div>;
}
