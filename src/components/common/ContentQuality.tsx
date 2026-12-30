import { useMemo } from 'react';
import { useText } from '@/components/Appearance';
import { quality, type Entry } from '@/lib/content';

export function ContentQuality({ rows, existing, importing }: {
  rows: (Entry & {status?: string})[]; existing?: Entry[]; importing?: boolean;
}) {
  const t = useText();
  const report = useMemo(() => {
    const ready = importing ? rows.filter(w => w.status === 'valid') : rows;
    const duplicates = importing ? rows.filter(w => w.status === 'duplicate') : [];
    return { ...quality(ready, existing, duplicates), total: ready.length };
  }, [rows,existing,importing]);
  return <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 [overflow-wrap:anywhere]">
    <h3 className="font-bold">{importing ? t('Quality of valid rows','Chất lượng dòng hợp lệ') :
      t('Preview quality','Chất lượng mẫu xem trước')} · {report.total}</h3>
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      {[
        [t('Ready for gap practice','Có thể luyện điền từ'),report.gaps],
        [t('With phrases','Có cụm từ'),report.phrases],
        [t('Missing pronunciation','Thiếu phiên âm'),report.noIPA],
        [t('Missing example','Thiếu ví dụ'),report.missing],
        [t('Missing or repeated target','Ví dụ thiếu hoặc lặp từ cần học'),report.mismatch],
      ].map(([label,count]) => <div className="flex justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2" key={label}>
        <dt>{label}</dt><dd className="font-bold">{count}</dd>
      </div>)}
    </dl>
    {!!report.differences.length && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
      {t('Same spelling, different meanings','Cùng cách viết, khác nghĩa')} · {report.differences.length}
      {' — '}{report.differences.slice(0,10).join(', ')}{report.differences.length > 10 && '…'}
      {importing && t('. Review before importing. Duplicate rows will be skipped.', '. Kiểm tra trước khi nhập. Dòng trùng sẽ được bỏ qua.')}
    </p>}
    {importing && <p className="text-sm text-slate-600">{t('Edit a row below to add an example, pronunciation or phrases.',
      'Sửa từng dòng bên dưới để thêm ví dụ, phiên âm hoặc cụm từ.')}</p>}
  </section>;
}
