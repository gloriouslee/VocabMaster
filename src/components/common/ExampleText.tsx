import React from 'react';
import { Vocabulary } from '@/types';
import { splitExample } from '@/lib/cards';

/** The example sentence with the target word highlighted in place; shared by the flashcard deck and the quiz. */
export function ExampleText({ vocab }: { vocab: Pick<Vocabulary, 'word' | 'example'> }) {
  return (
    <>
      {splitExample(vocab).map((part, position) =>
        part.isWord
          ? <mark key={position} className="rounded bg-amber-100 px-0.5 font-semibold not-italic text-slate-900">{part.text}</mark>
          : <React.Fragment key={position}>{part.text}</React.Fragment>,
      )}
    </>
  );
}
