'use client';
import { useEffect, useRef, useState } from 'react';
import { useText } from '@/components/Appearance';
import { pilotActive } from '@/lib/reliability';

// A failed, already-requested save may retry once per actual reconnect.
// Never start a new session or replay a successful result.
export function useReconnect(retry: () => void) {
  const latest = useRef(retry);
  latest.current = retry;
  useEffect(() => {
    const online = () => { if (pilotActive()) latest.current(); };
    window.addEventListener('online',online);
    return () => window.removeEventListener('online',online);
  },[]);
}

export function Connection() {
  const t = useText();
  const [offline,setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener('online',update);
    window.addEventListener('offline',update);
    return () => {
      window.removeEventListener('online',update);
      window.removeEventListener('offline',update);
    };
  },[]);
  if (!offline) return null;
  return <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
    {t('Offline. Keep this tab open until your results are saved.',
      'Đang mất mạng. Giữ trang này mở cho đến khi kết quả được lưu.')}
    {pilotActive() && ' ' + t('Learn & Practice and quizzes will retry pending saves on reconnect.',
      'Phiên học và bài kiểm tra sẽ thử lưu lại khi có mạng.')}
  </div>;
}
