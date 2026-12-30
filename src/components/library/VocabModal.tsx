'use client';

import { useMessage } from '@/components/Appearance';
import React, { useState, useEffect } from 'react';
import { X, Save, ChevronDown, ChevronRight } from 'lucide-react';
import { Vocabulary, Folder, WordType, VocabStatus } from '@/types';
import { useModalBehavior } from '@/components/common/useModalBehavior';
import { DEFAULT_LEVEL, normalizeLevel } from '@/lib/vocabDefaults';
import { cleanTextList } from '@/lib/storage';

interface VocabModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (vocabData: Partial<Vocabulary>) => Promise<void>;
  folders: Folder[];
  initialData?: Vocabulary | null;
  defaultFolderId?: string | null;
}

const WORD_TYPES: Array<{ value: WordType; label: string }> = [
  { value: 'noun', label: 'Noun' },
  { value: 'verb', label: 'Verb' },
  { value: 'adjective', label: 'Adjective' },
  { value: 'adverb', label: 'Adverb' },
  { value: 'phrase', label: 'Phrase' },
  { value: 'idiom', label: 'Idiom' },
  { value: 'other', label: 'Other' },
];

const inputClass = 'w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500';

interface ChipInputProps {
  id: string;
  label: string;
  placeholder: string;
  values: string[];
  onChange: (values: string[]) => void;
}

/**
 * A list of short entries shown as chips. Enter, comma or semicolon adds the typed
 * text; Backspace on an empty box removes the last chip. Pasting "a; b, c" adds three.
 */
function ChipInput({ id, label, placeholder, values, onChange }: ChipInputProps) {
  const ui = useMessage();
  const [draft, setDraft] = useState('');

  const commit = (text: string) => {
    const added = text.split(/[,;\n]/);
    const next = cleanTextList([...values, ...added]);
    if (next.length !== values.length) onChange(next);
    setDraft('');
  };

  const remove = (entry: string) => onChange(values.filter((value) => value !== entry));

  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold text-slate-700">{label}</label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-300 px-2 py-1.5 focus-within:ring-2 focus-within:ring-blue-500">
        {values.map((entry) => (
          <span key={entry} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-xs font-medium text-slate-700">
            {entry}
            <button type="button" onClick={() => remove(entry)} aria-label={ui("Remove {0}", entry)} className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          type="text"
          value={draft}
          placeholder={values.length === 0 ? placeholder : ''}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => { if (draft.trim()) commit(draft); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',' || event.key === ';') {
              // Enter must add a chip, not submit the whole form.
              event.preventDefault();
              if (draft.trim()) commit(draft);
            } else if (event.key === 'Backspace' && !draft && values.length > 0) {
              remove(values[values.length - 1]);
            }
          }}
          onPaste={(event) => {
            const text = event.clipboardData.getData('text');
            if (/[,;\n]/.test(text)) {
              event.preventDefault();
              commit(`${draft}${text}`);
            }
          }}
          className="min-w-[8rem] flex-1 border-none bg-transparent px-1 py-0.5 text-sm outline-none"
        />
      </div>
    </div>
  );
}

function VocabForm({ onClose, onSave, folders, initialData, defaultFolderId }: Omit<VocabModalProps, 'isOpen'>) {
  const ui = useMessage();
  const [word, setWord] = useState(initialData?.word ?? '');
  const [meaning, setMeaning] = useState(initialData?.meaning ?? '');
  const [wordType, setWordType] = useState<WordType>(initialData?.wordType ?? 'noun');
  const [phonetic, setPhonetic] = useState(initialData?.phonetic ?? '');
  const [level, setLevel] = useState(initialData?.level || DEFAULT_LEVEL);
  const [example, setExample] = useState(initialData?.example ?? '');
  const [folderId, setFolderId] = useState<string | null>(initialData ? initialData.folderId : defaultFolderId || null);
  const [status, setStatus] = useState<VocabStatus>(initialData?.status ?? 'new');
  const [collocations, setCollocations] = useState<string[]>(initialData?.collocations ?? []);
  const [wordFamily, setWordFamily] = useState<string[]>(initialData?.wordFamily ?? []);
  const [synonyms, setSynonyms] = useState<string[]>(initialData?.synonyms ?? []);
  const [notes, setNotes] = useState(initialData?.notes ?? '');
  // "More" starts open when the word already has something in it, so nothing is hidden while editing.
  const [showMore, setShowMore] = useState(Boolean(initialData && (initialData.notes || initialData.collocations?.length || initialData.wordFamily?.length || initialData.synonyms?.length)));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useModalBehavior<HTMLDivElement>(() => { if (!isSaving) onClose(); });

  useEffect(() => {
    if (initialData) setStatus(initialData.status);
  }, [initialData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!word.trim() || !meaning.trim()) return;

    setIsSaving(true);
    setError(null);
    try {
      await onSave({
        word: word.trim(),
        meaning: meaning.trim(),
        wordType,
        phonetic: phonetic.trim(),
        // "7", "band7" and "B2" all become "Band 7.0"-style labels so levels stay comparable.
        level: normalizeLevel(level) || DEFAULT_LEVEL,
        example: example.trim(),
        folderId: folderId || null,
        status,
        notes: notes.trim(),
        collocations,
        wordFamily,
        synonyms,
      });
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? ui(saveError.message) : ui("Unable to save vocabulary."));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 backdrop-blur-xs sm:items-center" onClick={() => { if (!isSaving) onClose(); }}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vocab-modal-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[calc(100vh-2rem)] w-full max-w-lg space-y-5 overflow-y-auto rounded-2xl border border-slate-100 bg-white p-6 shadow-2xl outline-none"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 id="vocab-modal-title" className="text-lg font-bold text-slate-900">
            {initialData ? ui("Edit Vocabulary Word") : ui("Add New IELTS Word")}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={ui("Close")}
            className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{ui(error)}</p>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="vocab-word" className="mb-1 block font-semibold text-slate-700">
                {ui("Word")} <span className="text-red-500">*</span>
              </label>
              <input
                id="vocab-word"
                type="text"
                required
                placeholder={ui("e.g. Mitigate")}
                value={word}
                onChange={(e) => setWord(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="vocab-type" className="mb-1 block font-semibold text-slate-700">
                {ui("Word Type")} <span className="text-red-500">*</span>
              </label>
              <select
                id="vocab-type"
                value={wordType}
                onChange={(e) => setWordType(e.target.value as WordType)}
                className={`${inputClass} bg-white`}
              >
                {WORD_TYPES.map((item) => <option key={item.value} value={item.value}>{ui(item.label)}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="vocab-meaning" className="mb-1 block font-semibold text-slate-700">
              {ui("Vietnamese Meaning")} <span className="text-red-500">*</span>
            </label>
            <input
              id="vocab-meaning"
              type="text"
              required
              placeholder={ui("e.g. Giảm thiểu, làm dịu bớt")}
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="vocab-phonetic" className="mb-1 block font-semibold text-slate-700">
                {ui("Phonetic (Optional)")}
              </label>
              <input
                id="vocab-phonetic"
                type="text"
                placeholder={ui("e.g. /ˈmɪt.ɪ.ɡeɪt/")}
                value={phonetic}
                onChange={(e) => setPhonetic(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="vocab-level" className="mb-1 block font-semibold text-slate-700">
                {ui("Level / IELTS Band")}
              </label>
              <input
                id="vocab-level"
                type="text"
                placeholder={ui("e.g. Band 7.5")}
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label htmlFor="vocab-folder" className="mb-1 block font-semibold text-slate-700">
              {ui("Topic Folder")}
            </label>
            <select
              id="vocab-folder"
              value={folderId || ''}
              onChange={(e) => setFolderId(e.target.value || null)}
              className={`${inputClass} bg-white`}
            >
              <option value="">{ui("(Uncategorized)")}</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="vocab-example" className="mb-1 block font-semibold text-slate-700">
              {ui("Example Sentence (Optional)")}
            </label>
            <textarea
              id="vocab-example"
              rows={3}
              placeholder={ui("e.g. Governments must mitigate climate change impacts.")}
              value={example}
              onChange={(e) => setExample(e.target.value)}
              className={inputClass}
            />
          </div>

          {/* Collocations, word family, synonyms and notes: the content that makes a word usable, not just recognised. */}
          <div className="border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setShowMore((value) => !value)}
              aria-expanded={showMore}
              aria-controls="vocab-more"
              className="flex w-full items-center justify-between text-sm font-semibold text-slate-700"
            >
              {ui("More: collocations, word family, synonyms, notes")}
              {showMore ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            {showMore && (
              <div id="vocab-more" className="mt-3 space-y-4">
                <ChipInput id="vocab-collocations" label={ui("Collocations")} placeholder={ui("e.g. mitigate the impact, mitigate risk")} values={collocations} onChange={setCollocations} />
                <ChipInput id="vocab-word-family" label={ui("Word family")} placeholder={ui("e.g. mitigation, mitigating")} values={wordFamily} onChange={setWordFamily} />
                <ChipInput id="vocab-synonyms" label={ui("Synonyms")} placeholder={ui("e.g. alleviate, reduce")} values={synonyms} onChange={setSynonyms} />
                <p className="-mt-2 text-[11px] text-slate-500">{ui("Press Enter or type a comma after each entry. Collocations that contain the word become gap-fill cards.")}</p>
                <div>
                  <label htmlFor="vocab-notes" className="mb-1 block font-semibold text-slate-700">
                    {ui("Notes or your own sentence")}
                  </label>
                  <textarea
                    id="vocab-notes"
                    rows={2}
                    maxLength={1000}
                    placeholder={ui("A sentence from your own life, a memory hook, or a note to yourself")}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end space-x-3 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
            >
              {ui("Cancel")}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center space-x-2 rounded-xl bg-blue-600 px-5 py-2 font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>{isSaving ? ui("Saving…") : ui("Save Vocabulary")}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function VocabModal({ isOpen, ...props }: VocabModalProps) {
  if (!isOpen) return null;
  // Mounting a fresh form per opening resets the fields and any earlier save error.
  return <VocabForm key={props.initialData?.id ?? 'new'} {...props} />;
}
