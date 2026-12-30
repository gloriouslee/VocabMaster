'use client';
import { useEffect, useRef, useState } from 'react';
import { useText } from '@/components/Appearance';
import { StorageService } from '@/lib/storage';
import { pilotActive, pilotDisabled, pilotKey } from '@/lib/reliability';
import { historyArchive, localHistory, MAX_HISTORY_BYTES, mergeHistory, parseHistory, type HistoryArchive } from '@/lib/historyArchive';

export function ReliabilitySettings() {
  const t = useText();
  const [enabled,enable] = useState(false);
  const [failed,fail] = useState(false);
  useEffect(() => {
    const refresh = () => enable(pilotActive());
    refresh();
    window.addEventListener('storage',refresh);
    return () => window.removeEventListener('storage',refresh);
  },[]);
  if (pilotDisabled) return null;
  return <section id="reliability" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <h2 className="text-lg font-bold">{t('Sync & history · Pilot','Đồng bộ và lịch sử · Thử nghiệm')}</h2>
    <label className="flex min-h-11 items-center gap-3 font-semibold">
      <input type="checkbox" className="h-5 w-5" checked={enabled} onChange={e => {
        try {
          localStorage.setItem(pilotKey,e.target.checked ? 'on':'off');
          enable(e.target.checked); fail(false);
        } catch { fail(true); }
      }} />
      {t('Enable on this browser','Bật trên trình duyệt này')}
    </label>
    <p className="text-sm text-slate-600">{t('Keep the study tab open. Pending results retry on reconnect. Other tabs refresh their activity counts. Unfinished sessions stay on this browser.',
      'Giữ trang học mở. Kết quả chờ lưu sẽ được gửi lại khi có mạng. Các tab khác cập nhật số lượt học. Phiên dở chỉ nằm trên trình duyệt này.')}</p>
    {failed && <p role="alert">{t('Browser storage is unavailable.','Trình duyệt không cho phép lưu.')}</p>}
    {enabled && <HistoryPanel />}
  </section>;
}

function HistoryPanel() {
  const t = useText();
  const input = useRef<HTMLInputElement>(null);
  const [owner,setOwner] = useState('');
  const [archive,setArchive] = useState<HistoryArchive>();
  const [preview,setPreview] = useState<HistoryArchive>();
  const [busy,setBusy] = useState(false);
  const [message,say] = useState('');
  const [limit,more] = useState(10);
  const [confirm,setConfirm] = useState(false);
  useEffect(() => {
    let active = true;
    StorageService.currentUserId().then(async id => {
      if (!active) return;
      setOwner(id);
      const saved = await localHistory(id);
      if (active) setArchive(saved);
    }).catch(() => {if (active) say(t('Cannot open the local archive.','Không mở được kho trên thiết bị.'));});
    return () => {active=false;};
  },[t]);

  async function checkOwner() {
    if (!owner || await StorageService.currentUserId() !== owner) throw Error('Account changed');
  }

  async function run(action:() => Promise<void>) {
    if (busy) return;
    setBusy(true); say(''); setConfirm(false);
    try { await checkOwner(); await action(); }
    catch {
      say(t('Could not complete this action. Check the account, history file, connection and browser storage.',
        'Không thể hoàn tất. Kiểm tra tài khoản, tệp lịch sử, kết nối và dung lượng trình duyệt.'));
    } finally { setBusy(false); }
  }

  async function download() {
    const [quizzes,mistakes,local] = await Promise.all([
      StorageService.getQuizResults(),StorageService.getMistakeHistory(),localHistory(owner),
    ]);
    await checkOwner();
    const merged = mergeHistory(historyArchive(owner,quizzes,mistakes), local ?? historyArchive(owner,[],[]));
    merged.exportedAt = new Date().toISOString();
    const text = JSON.stringify(merged);
    const blob = new Blob([text],{type:'application/json'});
    if (blob.size > MAX_HISTORY_BYTES) {
      say(t('History exceeds the 64 MB limit. No file downloaded.','Lịch sử vượt giới hạn 64 MB. Chưa tải tệp.'));
      return;
    }
    parseHistory(text,owner);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href=url; a.download='linguadesk-history-'+merged.exportedAt.slice(0,10)+'.json'; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url),1000);
    say(t('Exported','Đã xuất')+' · '+counts(merged));
  }

  function counts(a:HistoryArchive) {
    return a.quizzes.length+' '+t('quiz results','kết quả')+' · '+a.mistakes.length+' '+t('mistakes','lỗi sai');
  }
  return <div className="space-y-3 border-t border-slate-200 pt-4 [overflow-wrap:anywhere]">
    <h3 className="font-bold">{t('Vocabulary history archive','Kho lịch sử từ vựng')}</h3>
    <p className="text-sm text-slate-600">{t('Separate JSON file including resolved mistakes and recorded answers. Keep it private. Restore to the original account for local viewing only. No changes to XP, current mistakes or review dates.',
      'Tệp JSON riêng gồm cả lỗi đã sửa và dữ liệu trả lời. Giữ tệp ở nơi riêng tư. Chỉ khôi phục để tra cứu trên thiết bị với tài khoản gốc. Không đổi XP, lỗi đang mở hoặc lịch ôn.')}</p>
    <div className="flex flex-wrap gap-2">
      <button className="study-primary" disabled={busy || !owner} onClick={() => void run(download)}>{t('Download history','Tải lịch sử')}</button>
      <button className="study-secondary" disabled={busy || !owner} onClick={() => input.current?.click()}>{t('Open history file','Mở tệp lịch sử')}</button>
      <input hidden type="file" ref={input} accept=".json" aria-label={t('History file','Tệp lịch sử')} onChange={e => {
        const file = e.target.files?.[0];
        e.target.value='';
        if (!file) return;
        setPreview(undefined);
        void run(async () => {
          if (file.size > MAX_HISTORY_BYTES) {say(t('File exceeds 64 MB.','Tệp vượt 64 MB.')); return;}
          const data = parseHistory(await file.text(),owner);
          await checkOwner();
          setPreview(data);
        });
      }} />
    </div>
    <p role="status" className="text-sm">{busy ? t('Working…','Đang xử lý…') : message}</p>
    {preview && <div className="space-y-2 rounded-xl bg-blue-50 p-3">
      <strong>{t('Review before restoring','Kiểm tra trước khi khôi phục')}</strong>
      <p>{new Date(preview.exportedAt).toLocaleDateString()} · {counts(preview)}</p>
      <p className="text-sm">{t('Duplicates are merged by ID. Resolved mistakes stay resolved.',
        'Gộp bản ghi trùng mã. Lỗi đã sửa vẫn được giữ là đã sửa.')}</p>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} className="study-primary" onClick={() => void run(async () => {
          const next = await localHistory(owner,preview);
          setArchive(next); setPreview(undefined); more(10);
          say(t('Local archive updated.','Đã cập nhật kho trên thiết bị.'));
        })}>{t('Restore local archive','Khôi phục trên thiết bị')}</button>
        <button className="study-secondary" disabled={busy} onClick={() => setPreview(undefined)}>{t('Cancel','Hủy')}</button>
      </div>
    </div>}
    {archive && <>
      <p className="font-semibold">{t('On this browser','Trên trình duyệt này')} · {counts(archive)}</p>
      <details><summary className="min-h-11 cursor-pointer py-2">{t('Quiz results','Kết quả kiểm tra')}</summary>
        {archive.quizzes.slice(0,limit).map(q => <p key={q.id} className="border-t py-2 text-sm">
          {new Date(q.createdAt).toLocaleString()} · {q.correctCount}/{q.totalQuestions} · {q.scorePercent}%
        </p>)}
      </details>
      <details><summary className="min-h-11 cursor-pointer py-2">{t('Mistakes','Lỗi sai')}</summary>
        {archive.mistakes.slice(0,limit).map(m => <p key={m.id} className="border-t py-2 text-sm">
          <strong>{m.word}</strong> · {m.meaning} · {new Date(m.createdAt).toLocaleDateString()}
          {m.resolved && ' · '+t('Resolved','Đã sửa')}<br /><del>{m.userAnswer}</del> → {m.correctAnswer}
        </p>)}
      </details>
      {Math.max(archive.quizzes.length,archive.mistakes.length)>limit &&
        <button className="study-secondary" onClick={() => more(limit+20)}>{t('Show more','Xem thêm')}</button>}
      <div className="flex flex-wrap gap-2">
        <button className="study-secondary" disabled={busy} onClick={() => {
          if (!confirm) return setConfirm(true);
          void run(async () => {await localHistory(owner,'clear'); setArchive(undefined);});
        }}>{confirm ? t('Confirm removal from this browser','Xác nhận xóa khỏi trình duyệt') : t('Remove local archive','Xóa kho trên thiết bị')}</button>
        {confirm && <button className="study-secondary" onClick={() => setConfirm(false)}>{t('Cancel','Hủy')}</button>}
      </div>
    </>}
  </div>;
}
