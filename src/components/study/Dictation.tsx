import { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { SLOW_RATE, speak } from '@/lib/speech';

export function Dictation({ word, onHeard, onSilence }: {
  word: string; onHeard: () => void; onSilence: () => void;
}) {
  const request = useRef<AbortController>();
  const [status, setStatus] = useState<'idle' | 'playing' | 'error'>('idle');
  useEffect(() => () => {
    request.current?.abort();
    window.speechSynthesis?.cancel();
  }, []);

  async function play(rate?: number) {
    request.current?.abort();
    const controller = request.current = new AbortController();
    const signal = controller.signal;
    setStatus('playing');
    const onPlayback = (ok: boolean) => {
      if (signal.aborted) return;
      setStatus(ok ? 'idle' : 'error');
      if (ok) onHeard();
    };
    try {
      const result = await speak(word, { rate, onPlayback, signal });
      if (result.status !== 'spoken') onPlayback(false);
    } catch { onPlayback(false); }
  }

  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <button type="button" className="study-primary" onClick={() => void play()}><Volume2 size={18} /> Listen</button>
      <button type="button" className="study-secondary" onClick={() => void play(SLOW_RATE)}>Play slowly</button>
    </div>
    <p role="status" className="text-sm text-slate-600">
      {status === 'error' ? 'Audio unavailable. Switch to text without losing a turn.' :
        status === 'playing' ? 'Playing…' : 'Listen before answering. Replay as often as you need.'}
    </p>
    <button type="button" className="min-h-11 text-sm font-semibold text-blue-700" onClick={onSilence}>Switch to text for this session</button>
  </div>;
}
