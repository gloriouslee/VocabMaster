'use client';

import { useText, useMessage } from '@/components/Appearance';
import React, { useRef, useState } from 'react';
import Image from 'next/image';
import { ArrowRight, Layers, X } from 'lucide-react';
import { STARTER_PACK } from '@/lib/starterPack';

// One real card per topic. Previewing never writes a review or starts a session.
export function StarterPreview({ className }: { className: string }) {
  const t = useText();
  const ui = useMessage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const topic = STARTER_PACK[index];
  const card = topic.words[0];
  const last = index === STARTER_PACK.length - 1;

  return (
    <>
      <button
        type="button" aria-haspopup="dialog"
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold ${className}`}
        onClick={() => {
          setIndex(0);
          setRevealed(false);
          dialog.current?.showModal();
        }}
      >
        <Layers aria-hidden="true" size={17} /> {t('Try flashcards', 'Học thử')}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="preview-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-3xl bg-white text-left text-slate-900 shadow-2xl backdrop:bg-slate-950/60"
      >
        <div className="flex items-center justify-between bg-blue-950 px-5 py-3 text-white">
          <h2 id="preview-title" className="font-semibold">{t('IELTS starter pack', 'Bộ từ IELTS cơ bản')}</h2>
          <button type="button" aria-label={t('Close preview','Đóng bản xem thử')} onClick={() => dialog.current?.close()} className="tap-target grid place-items-center rounded-xl hover:bg-white/10">
            <X aria-hidden="true" size={20} />
          </button>
        </div>
        <div className="p-6 text-center">
          <div aria-live="polite" aria-atomic="true">
            <p className="text-sm font-medium text-slate-600">{t('Sample','Thẻ')} {index + 1}/{STARTER_PACK.length} · {topic.folder}</p>
            <h3 className="mt-5 text-3xl font-bold tracking-tight">{card.word}</h3>
            <p className="mt-1 text-sm italic text-slate-500">{ui(card.wordType)} · {card.phonetic}</p>
            <div className="my-4 flex min-h-36 flex-col items-center justify-center rounded-2xl bg-blue-50 px-4 py-3">
              {revealed ? (
                <>
                  <p lang="vi" className="text-lg font-semibold text-blue-800">{card.meaning}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{card.example}</p>
                  <p className="mt-2 text-sm font-medium text-blue-800">{card.collocations.join(' · ')}</p>
                </>
              ) : (
                <>
                  <Image src="/illustrations/desk.svg" alt="" width={132} height={79} unoptimized />
                  <p className="mt-2 text-sm text-slate-700">{t('Can you recall the meaning?', 'Bạn nhớ nghĩa của từ này không?')}</p>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!revealed) setRevealed(true);
              else if (last) dialog.current?.close();
              else {
                setIndex(index + 1);
                setRevealed(false);
              }
            }}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 font-semibold text-white hover:bg-blue-700"
          >
            {!revealed ? t('Show meaning', 'Xem nghĩa') : last ? t('Finish preview', 'Hoàn tất') : t('Next card', 'Thẻ tiếp theo')} <ArrowRight aria-hidden="true" size={17} />
          </button>
        </div>
      </dialog>
    </>
  );
}
