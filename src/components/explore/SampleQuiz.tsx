import { useEffect, useState } from 'react';
import { useText } from '@/components/Appearance';
import { ContentQuality } from '@/components/common/ContentQuality';
import { StorageService } from '@/lib/storage';
import { previewQuiz, previewStats } from '@/lib/content';
import type { CollectionWord } from '@/lib/explore';
import { normalizeWord } from '@/lib/normalizeWord';

export function SampleQuiz({ words }: { words: CollectionWord[] }) {
  const t = useText();
  const [stats, setStats] = useState<ReturnType<typeof previewStats>>();
  const [step, setStep] = useState(-1);
  const [score, setScore] = useState(0);
  const [typed, setTyped] = useState('');
  const [answer, setAnswer] = useState('');
  const questions = previewQuiz(words);
  const current = questions[step];
  useEffect(() => {
    let active = true;
    StorageService.getDashboardWords().then(rows => {
      if (active) setStats(previewStats(words,rows));
    }).catch(() => { /* An unavailable library should not block a public preview. */ });
    return () => { active = false; };
  }, [words]);
  function submit(value:string) {
    if (!value.trim() || answer) return;
    setAnswer(value);
    if (normalizeWord(value) === normalizeWord(current.target.word)) setScore(score+1);
  }
  return <div className="space-y-3 [overflow-wrap:anywhere]">
    <ContentQuality rows={words} />
    <section className="space-y-3 rounded-2xl border border-blue-200 bg-white p-5">
      {stats && <p className="text-sm text-slate-600">
        {t('Matching word and meaning in this sample','Trùng từ và nghĩa trong mẫu này')} · {stats.owned}/{words.length}
        {' · '}{t('Mastered','Đã thuộc')} {stats.mastered}/{words.length} ({Math.round(100*stats.mastered/words.length)}%)
      </p>}
      <p className="text-sm">{t('Try before subscribing. No words, scores or reviews are saved.',
        'Học thử trước khi đăng ký. Không lưu từ, điểm hoặc lịch ôn.')}</p>
      {current ? <>
        <p className="text-sm font-semibold text-blue-700">{step+1}/{questions.length}</p>
        <h3 className="text-lg font-bold">{current.target.meaning}</h3>
        {current.options.length > 1 ? <div className="grid gap-2 sm:grid-cols-2">{current.options.map(option =>
          <button className="study-secondary min-w-0 whitespace-normal" disabled={!!answer} key={option}
            onClick={() => submit(option)}>{option}</button>)}</div> :
          <form onSubmit={e => {e.preventDefault(); submit(typed);}} className="flex flex-wrap gap-2">
            <input aria-label={t('Your answer','Câu trả lời')} className="min-h-11 min-w-0 flex-1 rounded-xl border bg-white px-3"
              disabled={!!answer} value={typed} onChange={e => setTyped(e.target.value)} />
            <button className="study-secondary" disabled={!!answer || !typed.trim()}>{t('Check','Kiểm tra')}</button>
          </form>}
        {answer && <div role="status" className="space-y-2 rounded-xl bg-blue-50 p-4">
          <strong>{normalizeWord(answer) === normalizeWord(current.target.word) ? t('Correct','Chính xác') : t('Answer','Đáp án')} · {current.target.word}</strong>
          <p>{current.target.phonetic} {current.target.example}</p>
          <button className="study-primary" onClick={() => {setAnswer(''); setTyped(''); setStep(step+1);}}>
            {step+1 === questions.length ? t('See results','Xem kết quả') : t('Next','Tiếp theo')}
          </button>
        </div>}
      </> : !!questions.length && <>
        {step >= 0 && <p role="status" className="font-bold">{t('Correct','Đúng')} · {score}/{questions.length}</p>}
        <button className="study-primary" onClick={() => {setStep(0);setScore(0);}}>
          {step < 0 ? t('Try this set','Học thử bộ này') : t('Try again','Thử lại')} · {questions.length}
        </button>
      </>}
    </section>
  </div>;
}
