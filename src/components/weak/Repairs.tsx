'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useText } from '@/components/Appearance';
import { Notice, link, panel, practice, useGrammar } from '@/components/grammar/shared';
import { StorageService } from '@/lib/storage';
import { HISTORY_LIMIT } from '@/lib/adaptive';
import { category, insights, spellingGap } from '@/lib/repairs';
import { TYPE_LABELS } from '@/lib/quizBuilder';
import type { DashboardWord, MistakeLog } from '@/types';

const vocabulary = '/weak-words?subject=vocabulary';
const grammar = '/weak-words?subject=grammar';

function LetterCheck({ log }: { log: MistakeLog }) {
  const t = useText();
  const [choice, select] = useState('');
  const gap = spellingGap(log);
  if (!gap) return null;
  return <div className="space-y-2">
    <p className="font-mono text-xl tracking-wide">{gap.prompt}</p>
    <div className="flex gap-2">{gap.options.map(letter =>
      <button className="study-secondary min-w-11" key={letter} aria-pressed={choice === letter}
        onClick={() => select(letter)}>{letter}</button>)}</div>
    <p role="status">{choice && (choice === gap.letter
      ? <strong className="text-emerald-800">✓ {log.userAnswer} → {log.correctAnswer}</strong>
      : t('Try a different letter.', 'Thử một chữ cái khác.'))}</p>
  </div>;
}

function PairCheck({ left, right }: { left: DashboardWord; right: DashboardWord }) {
  const t = useText();
  const [round, advance] = useState(0);
  const [picked, pick] = useState('');
  if (!left.meaning || !right.meaning || left.meaning.trim().toLowerCase() === right.meaning.trim().toLowerCase()
      || left.word.trim().toLowerCase() === right.word.trim().toLowerCase()) return null;
  const target = round % 2 ? right : left;
  const choices = left.word.localeCompare(right.word) < 0 ? [left,right] : [right,left];
  return <div className="my-3 space-y-2">
    <p>{t('Which word matches this saved meaning?', 'Từ nào khớp với nghĩa đã lưu?')}</p>
    <p className="font-semibold">{target.meaning}</p>
    <div className="grid grid-cols-2 gap-2">{choices.map(w =>
      <button key={w.id} className="study-secondary min-w-0 whitespace-normal" disabled={!!picked}
        onClick={() => pick(w.id)}>{w.word}</button>)}</div>
    <p role="status">{picked && <>{picked === target.id ? '✓ ' : '✗ '}<strong>{target.word}</strong> · {target.meaning}</>}</p>
    {picked && <button className={link} onClick={() => { advance(round+1); pick(''); }}>
      {t('Next meaning','Nghĩa tiếp theo')} →
    </button>}
  </div>;
}

async function loadRepairs() {
  const [words, logs, history] = await Promise.all([
    StorageService.getDashboardWords(), StorageService.getMistakeLogs(),
    StorageService.getQuizResults(HISTORY_LIMIT).catch(() => null),
  ]);
  const active = new Map(words.filter(w => !w.suspendedAt).map(w => [w.id, w]));
  return {
    logs: logs.filter(log => log.vocabularyId && active.has(log.vocabularyId) && !log.resolved),
    stats: history && insights(words, history),
  };
}

export default function Repairs() {
  const t = useText();
  const { data, loading, error } = useGrammar();
  const [report, setReport] = useState<Awaited<ReturnType<typeof loadRepairs>>>();
  const [failed, setFailed] = useState(false);
  const [filter, choose] = useState('all');
  const [limit, show] = useState(5);
  useEffect(() => {
    let current = true;
    loadRepairs().then(r => { if (current) setReport(r); }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, []);
  const logs = report?.logs ?? [];
  const stats = report?.stats;
  const issues = data.items.filter(q => q.mistake);
  const transfer = data.history.filter(a => a.unseen && a.after_week);
  const today = new Date().toDateString();
  const ids = [...new Set(logs.filter(log => new Date(log.createdAt).toDateString() === today)
    .map(log => log.vocabularyId!))].slice(0,40);
  const labels = {
    all: t('All','Tất cả'), meaning: t('Meaning','Nghĩa'), spelling: t('Spelling','Chính tả'),
    recall: t('Recall','Gợi nhớ'), listening: t('Listening','Nghe'),
    phrase: t('Phrases','Cụm từ'), context: t('Context','Ngữ cảnh'), other: t('Other','Khác'),
  };
  const visible = logs.filter(log => filter === 'all' || category(log) === filter);
  return <div className="mx-auto max-w-3xl space-y-5 [overflow-wrap:anywhere]">
    <header>
      <h1 className="text-2xl font-bold">{t('Mistakes','Sửa lỗi')}</h1>
      <p className="mt-1 text-slate-600">{t('Review open mistakes or practise today’s words without changing your schedule.',
        'Xem lỗi còn mở hoặc luyện lại từ sai hôm nay mà không đổi lịch ôn.')}</p>
    </header>
    <Notice message={error} />
    {failed && <Notice message={t('Could not load vocabulary.', 'Không tải được từ vựng.')} />}
    <div className="grid gap-3 sm:grid-cols-2">
      <section className={panel}>
        <h2 className="text-lg font-bold">{t('Vocabulary','Từ vựng')} · {report ? logs.length : failed ? '—' : '…'}</h2>
        <Link className={link} href={vocabulary}>{t('Weak & paused words','Từ yếu và từ tạm dừng')} →</Link>
        {!!ids.length && <Link className="study-primary w-full" href={'/study?start=1&practice=1&ids=' + ids.join(',')}>
          {t('Practise today’s words','Luyện từ sai hôm nay')} · {ids.length}
        </Link>}
      </section>
      <section className={panel}>
        <h2 className="text-lg font-bold">{t('Grammar','Ngữ pháp')} · {loading ? '…' : error ? '—' : issues.length}</h2>
        <Link className={link} href={grammar}>{t('Topics & flags','Chủ đề và câu đã đánh dấu')} →</Link>
        {!!issues.length && <Link className="study-secondary w-full" href={practice + '&source=errors'}>
          {t('Review grammar errors','Ôn lỗi ngữ pháp')}
        </Link>}
      </section>
    </div>
    <section className={panel + ' space-y-3'}>
      <h2 className="text-lg font-bold">{t('Independent answers','Tự trả lời đúng')}</h2>
      <p className="text-sm text-slate-600">{t('Correct without hints / attempts. Practice here is unscored.',
        'Số lần đúng không gợi ý / tổng lượt. Luyện tại đây không tính điểm.')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Metric label={t('Context & phrases · last 100 sessions','Ngữ cảnh và cụm từ · 100 phiên gần nhất')}
          count={stats?.passed} total={stats?.attempts} />
        <Metric label={t('New grammar questions after 7+ days','Câu ngữ pháp mới sau ít nhất 7 ngày')}
          count={transfer.filter(a => a.independent).length} total={error || loading ? undefined : transfer.length} />
      </div>
      {stats === null && <Notice message={t('History unavailable.', 'Không tải được lịch sử.')} />}
    </section>
    {stats && stats.pairs.length > 0 && <section className={panel}>
      <h2 className="mb-2 text-lg font-bold">{t('Mixed-up words','Cặp từ dễ nhầm')}</h2>
      {stats.pairs.map(({left,right,count}) => <details key={left.id + right.id} className="border-t border-slate-200">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold">{left.word} / {right.word} · {count}×</summary>
        <PairCheck left={left} right={right} />
        <details><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">{t('Compare meanings and examples','So sánh nghĩa và ví dụ')}</summary>
        <div className="grid gap-2 sm:grid-cols-2">{[left,right].map(w => <div className="rounded-xl bg-blue-50 p-3" key={w.id}>
          <strong>{w.word}</strong> <span className="text-sm">{w.wordType}</span>
          <p>{w.meaning}</p><p className="mt-1 text-sm text-slate-600">{w.example}</p>
        </div>)}</div></details>
        <Link className={link} href={'/study?start=1&practice=1&ids=' + left.id + ',' + right.id}>
          {t('Practise this pair','Luyện cặp từ này')} →
        </Link>
      </details>)}
    </section>}
    {report && <section className={panel + ' space-y-3'}>
      <h2 className="text-lg font-bold">{t('Open vocabulary mistakes','Lỗi từ vựng chưa sửa')}</h2>
      {!logs.length && <p>{t('No open mistakes for active words.', 'Các từ đang học không còn lỗi mở.')}</p>}
      <div className="flex flex-wrap gap-2">{Object.entries(labels).map(([key,label]) => {
        const count = key === 'all' ? logs.length : logs.filter(l => category(l) === key).length;
        return count > 0 && <button key={key} aria-pressed={filter === key}
          className={filter === key ? 'study-primary' : 'study-secondary'} onClick={() => { choose(key); show(5); }}>
          {label} · {count}
        </button>;
      })}</div>
      {visible.slice(0,limit).map(log => <article className="space-y-2 border-t border-slate-200 pt-4" key={log.id}>
        <p className="text-sm font-semibold text-blue-700">{labels[category(log)]} · {new Date(log.createdAt).toLocaleDateString()}</p>
        {spellingGap(log) ? <><p>{log.meaning}</p><LetterCheck log={log} /></> :
          <><p><strong>{log.word}</strong> · {log.meaning}</p>
            <p><del className="text-rose-700">{log.userAnswer}</del> → {log.correctAnswer}</p></>}
        {log.questionType && Object.hasOwn(TYPE_LABELS,log.questionType) ?
          <Link className={link} href={'/quiz?ids=' + log.vocabularyId + '&format=' + log.questionType}>
            {t('Retry in quiz without hints','Làm lại trong bài kiểm tra không gợi ý')} →
          </Link> : <Link className={link} href={vocabulary}>{t('Review older mistake','Xem lỗi cũ')} →</Link>}
      </article>)}
      {visible.length > limit && <button className="study-secondary" onClick={() => show(limit+5)}>{t('Show more','Xem thêm')}</button>}
    </section>}
  </div>;
}

function Metric({label,count,total}: {label:string; count?:number; total?:number}) {
  const t = useText();
  return <div className="rounded-xl bg-slate-50 p-3">
    <p className="text-sm">{label}</p>
    <p className="mt-1 font-bold">{total === undefined ? '—' : total ? count + ' / ' + total : t('No attempts yet','Chưa có lượt thử')}</p>
  </div>;
}
