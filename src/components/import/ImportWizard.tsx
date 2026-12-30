'use client';

import { ContentQuality } from '@/components/common/ContentQuality';
import { useMessage, useText } from '@/components/Appearance';
import React, { useState } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Trash2,
  Edit,
  ArrowRight,
  Check,
  RefreshCw,
  FolderPlus,
  Plus,
  Download,
  ClipboardPaste,
  Info
} from 'lucide-react';
import {
  splitListCell,
  LIST_CELL_SEPARATOR,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  ParsedImportRecord,
  ParsedImportResult,
  TEXT_IMPORT_EXTENSIONS,
  describePastedList,
  parseImportFile,
  parsePastedText,
} from '@/lib/excelCsvParser';
import { Vocabulary, Folder, WordType } from '@/types';
import { normalizeWord } from '@/lib/normalizeWord';

export interface ConfirmImportPayload {
  sourceFileName: string;
  /** Each record also carries the optional content columns (collocations, word family, synonyms, notes). */
  records: ParsedImportRecord[];
  targetFolderId: string | null;
  newFolderName?: string | null;
  useFileFolders?: boolean;
}

interface ImportWizardProps {
  existingVocabularies: Vocabulary[];
  folders: Folder[];
  onConfirmImport: (payload: ConfirmImportPayload) => Promise<void>;
}

const TEMPLATE_HEADERS = ['Word', 'Vietnamese Meaning', 'Word Type', 'Phonetic', 'Level', 'Example Sentence', 'Folder', 'Collocations', 'Word family', 'Synonyms', 'Notes'];
/** Two filled-in rows so the template shows what each column expects; list cells are "; "-separated. */
const TEMPLATE_ROWS = [
  ['mitigate', 'giảm thiểu, làm dịu bớt', 'verb', '/ˈmɪt.ɪ.ɡeɪt/', 'Band 7.0', 'Governments must mitigate the effects of climate change.', 'Environment', ['mitigate the impact', 'mitigate risk'].join(LIST_CELL_SEPARATOR), ['mitigation', 'mitigating'].join(LIST_CELL_SEPARATOR), ['alleviate', 'reduce'].join(LIST_CELL_SEPARATOR), ''],
  ['resilient', 'kiên cường, có khả năng phục hồi', 'adjective', '/rɪˈzɪl.i.ənt/', 'Band 7.0', 'Coastal cities need resilient infrastructure.', 'Environment', ['resilient economy', 'remarkably resilient'].join(LIST_CELL_SEPARATOR), ['resilience'].join(LIST_CELL_SEPARATOR), ['tough', 'robust'].join(LIST_CELL_SEPARATOR), ''],
];

/** One-line summary of a row's optional content, e.g. "2 collocations · 1 synonym · note". */
function describeExtras(record: ParsedImportRecord, ui: (key: string) => string): string {
  const parts: string[] = [];
  const count = (items: string[], singular: string, plural: string) => { if (items.length > 0) parts.push(`${items.length} ${ui(items.length === 1 ? singular : plural)}`); };
  count(record.collocations, 'collocation', 'collocations');
  count(record.wordFamily, 'family word', 'family words');
  count(record.synonyms, 'synonym', 'synonyms');
  if (record.notes) parts.push(ui('note'));
  return parts.join(' · ');
}
/** Preview rows rendered at once; more appear on request so huge files stay responsive. */
const PREVIEW_PAGE = 200;
/** Batch name recorded in the import history for pasted lists, which have no file. */
const PASTED_SOURCE_NAME = 'Pasted list';
const ACCEPTED_EXTENSIONS = ['.csv', '.xlsx', '.xls', ...TEXT_IMPORT_EXTENSIONS];

/** Quotes a CSV cell the same way Excel expects, so Vietnamese meanings with commas survive. */
const csvCell = (value: string) => `"${value.replace(/"/g, '""')}"`;

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ImportWizard({
  existingVocabularies,
  folders,
  onConfirmImport,
}: ImportWizardProps) {
  const ui = useMessage();
  const t = useText();
  const [step, setStep] = useState<'upload' | 'preview'>('upload');
  const [records, setRecords] = useState<ParsedImportRecord[]>([]);
  const [folderSelectionMode, setFolderSelectionMode] = useState<'existing' | 'new' | 'file'>('existing');
  const [targetFolderId, setTargetFolderId] = useState<string | null>(folders[0]?.id || null);
  const [newFolderName, setNewFolderName] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [sourceFileName, setSourceFileName] = useState('');
  const [validationNotice, setValidationNotice] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [visibleRows, setVisibleRows] = useState(PREVIEW_PAGE);
  const [pastedText, setPastedText] = useState('');
  const [sourceHint, setSourceHint] = useState<string | null>(null);

  const chooseFolderMode = (mode: 'existing' | 'new' | 'file') => {
    setFolderSelectionMode(mode);
    setValidationNotice(null);
  };

  const handleDownloadTemplate = async (type: 'xlsx' | 'csv') => {
    const rows = [TEMPLATE_HEADERS, ...TEMPLATE_ROWS];
    if (type === 'xlsx') {
      // xlsx is a large dependency; load it only when a workbook is actually requested.
      const XLSX = await import('xlsx');
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'IELTS Vocab Template');
      XLSX.writeFile(workbook, 'IELTS_Vocabulary_Import_Template.xlsx');
    } else {
      const csvOutput = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
      // Include UTF-8 BOM so Excel opens Vietnamese characters correctly
      downloadBlob(new Blob(['\uFEFF' + csvOutput], { type: 'text/csv;charset=utf-8;' }), 'IELTS_Vocabulary_Import_Template.csv');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Clear the input so choosing the same file again (after fixing it) fires onChange.
    e.target.value = '';
    if (file) await parseFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await parseFile(file);
  };

  /** Shows the preview step for records from either a file or the paste box. */
  const showPreview = (parsed: ParsedImportResult, sourceName: string) => {
    setSourceFileName(sourceName);
    setRecords(parsed.records);
    setSourceHint(parsed.summary ? describePastedList(parsed.summary) : null);
    setVisibleRows(PREVIEW_PAGE);

    const hasFileFolders = parsed.records.some((r) => Boolean(r.folderName));
    if (hasFileFolders) {
      setFolderSelectionMode('file');
    } else {
      setFolderSelectionMode('existing');
    }

    setStep('preview');
  };

  const runParse = async (parse: () => Promise<ParsedImportResult> | ParsedImportResult, sourceName: string) => {
    setLoading(true);
    setErrorMsg(null);
    setValidationNotice(null);
    try {
      showPreview(await parse(), sourceName);
    } catch (err: any) {
      setErrorMsg(err.message || ui("Failed to parse file."));
    } finally {
      setLoading(false);
    }
  };

  const parseFile = (file: File) => runParse(() => parseImportFile(file, existingVocabularies), file.name);

  const handlePasteImport = () => {
    if (!pastedText.trim()) return;
    void runParse(() => parsePastedText(pastedText, existingVocabularies), PASTED_SOURCE_NAME);
  };

  const validCount = records.filter((r) => r.status === 'valid').length;
  const duplicateCount = records.filter((r) => r.status === 'duplicate').length;
  const invalidCount = records.filter((r) => r.status === 'invalid').length;
  const hasFileFolders = records.some((r) => Boolean(r.folderName));

  const handleRemoveDuplicates = () => {
    setRecords((prev) => prev.filter((r) => r.status !== 'duplicate'));
  };

  const handleRemoveInvalid = () => {
    setRecords((prev) => prev.filter((r) => r.status !== 'invalid'));
  };

  const handleDeleteRecord = (id: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== id));
  };

  const handleEditRecordChange = (
    id: string,
    field: 'word' | 'meaning' | 'wordType' | 'example' | 'phonetic' | 'collocations',
    val: string
  ) => {
    setRecords((prev) => {
      const edited = prev.map((record) =>
        record.id === id ? { ...record, [field]: field === 'collocations' ? splitListCell(val) : val } : record
      );
      const seen = new Set(existingVocabularies.map((vocab) => normalizeWord(vocab.word)));

      return edited.map((record) => {
        const errors: string[] = [];
        if (!record.word.trim()) errors.push(ui("Missing Word"));
        if (!record.meaning.trim()) errors.push(ui("Missing Vietnamese Meaning"));
        if (!record.wordType) errors.push(ui("Missing Word Type"));

        let status: ParsedImportRecord['status'] = errors.length > 0 ? 'invalid' : 'valid';
        const normalizedWord = normalizeWord(record.word);
        if (status !== 'invalid' && seen.has(normalizedWord)) {
          status = 'duplicate';
          errors.push(ui("Duplicate word detected in library or batch"));
        }
        if (status !== 'invalid' && normalizedWord) seen.add(normalizedWord);

        return { ...record, status, validationErrors: errors };
      });
    });
  };

  const handleConfirm = async () => {
    const validRecords = records.filter((r) => r.status === 'valid');
    if (validRecords.length === 0) {
      setValidationNotice(ui("No valid records to import. Fix or remove invalid rows first."));
      return;
    }

    if (folderSelectionMode === 'new' && !newFolderName.trim()) {
      setValidationNotice(ui("Please enter a name for the new folder."));
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setValidationNotice(null);
    try {
      await onConfirmImport({
        records: validRecords,
        targetFolderId: folderSelectionMode === 'existing' ? targetFolderId : null,
        newFolderName: folderSelectionMode === 'new' ? newFolderName.trim() : null,
        useFileFolders: folderSelectionMode === 'file',
        sourceFileName,
      });
      setRecords([]);
      setSourceFileName('');
      setSourceHint(null);
      setPastedText('');
      setStep('upload');
      setNewFolderName('');
    } catch (error) {
      setErrorMsg(error instanceof Error ? ui(error.message) : ui("Unable to save imported vocabulary."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <ol aria-label={ui("Import steps")} className="flex items-center gap-3 font-semibold">
          <li aria-current={step === 'upload' ? 'step' : undefined} className={step === 'upload' ? 'text-blue-700' : 'text-emerald-700'}>{ui("1. Add list")}</li>
          <li aria-hidden="true"><ArrowRight className="h-4 w-4 text-slate-400" /></li>
          <li aria-current={step === 'preview' ? 'step' : undefined} className={step === 'preview' ? 'text-blue-700' : 'text-slate-500'}>{ui("2. Review words")}</li>
        </ol>
        <p className="text-xs text-slate-600">{ui("Up to")} {(MAX_IMPORT_FILE_BYTES / (1024 * 1024)).toLocaleString()} MB · {MAX_IMPORT_ROWS.toLocaleString()} {ui("rows")}</p>
      </div>

      {step === 'upload' ? (
        /* Step 1: Upload Container */
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <div
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => void handleDrop(e)}
              className={`flex flex-col items-center justify-center bg-white p-5 sm:p-7 rounded-2xl border-2 border-dashed transition-colors text-center space-y-4 shadow-sm ${isDragging ? 'border-blue-500 bg-blue-50/50' : 'border-slate-300 hover:border-blue-500'}`}
            >
              <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
                <UploadCloud className="w-8 h-8" />
              </div>

              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {ui("Drop your file here")}
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  {ui("Excel, CSV, TXT or TSV. Include Word and Vietnamese Meaning columns.")}
                </p>
              </div>

              <label className="study-primary cursor-pointer focus-within:ring-2 focus-within:ring-blue-600 focus-within:ring-offset-2">
                <FileSpreadsheet className="w-4 h-4" />
                <span>{ui("Choose file")}</span>
                <input
                  type="file"
                  accept={ACCEPTED_EXTENSIONS.join(',')}
                  onChange={handleFileUpload}
                  className="sr-only"
                />
              </label>
              <details className="text-sm text-slate-600"><summary className="cursor-pointer font-medium text-blue-700">{ui("Optional columns")}</summary><p className="mt-2">{ui("Word type, phonetic, level, example, folder, collocations, word family, synonyms and notes. Separate list entries with semicolons.")}</p></details>
            </div>

            {/* Paste box for Quizlet/Anki exports, spreadsheet cells and hand-written lists. */}
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ClipboardPaste className="w-5 h-5 text-blue-600" />
                  {ui("Paste a list")}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {ui("One word per line with its meaning after a tab, \"-\", \":\", \";\" or \",\". Quizlet and Anki exports and cells copied from Google Sheets or Excel work as they are.")}
                </p>
              </div>
              <textarea
                aria-label={ui("Paste a vocabulary list")}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                rows={5}
                spellCheck={false}
                placeholder={'mitigate\tgiảm nhẹ, làm dịu bớt\nresilient - kiên cường\nemission: khí thải'}
                className="w-full flex-1 resize-y rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={handlePasteImport}
                disabled={!pastedText.trim() || loading}
                className="study-primary self-start"
              >
                <ArrowRight className="w-4 h-4" />
                {ui("Preview pasted list")}
              </button>
            </div>
          </div>

          {loading && (
            <div className="flex items-center justify-center space-x-2 text-xs text-blue-600 font-semibold">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>{ui("Parsing and validating vocabulary records...")}</span>
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-medium max-w-md mx-auto">
              {errorMsg}
            </div>
          )}

          {/* Template Download Section */}
          <div className="bg-gradient-to-r from-blue-50 via-slate-50 to-indigo-50 p-6 rounded-2xl border border-blue-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Download className="w-4 h-4 text-blue-600" />
                {ui("Download Sample Import Templates")}
              </h4>
              <p className="text-xs text-slate-500">
                {ui("Pre-formatted with standard IELTS columns & sample vocabulary. Just fill in your words and upload!")}
              </p>
            </div>

            <div className="flex items-center space-x-3">
              <button
                type="button"
                onClick={() => void handleDownloadTemplate('xlsx')}
                className="inline-flex items-center space-x-1.5 min-h-11 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-xl text-xs transition-colors shadow-xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{ui("Download Excel (.xlsx)")}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleDownloadTemplate('csv')}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold rounded-xl text-xs transition-colors shadow-xs"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span>{ui("Download CSV (.csv)")}</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Step 2: Preview & Validation Table */
        <div className="space-y-6">
          {sourceHint && (
            <p role="status" className="flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs font-medium text-blue-800">
              <Info className="w-4 h-4 shrink-0" />{ui(sourceHint)}
            </p>
          )}
          {/* Summary Banner */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500">{ui("Total Uploaded")}</p>
                <p className="text-2xl font-bold text-slate-900 mt-0.5">{records.length}</p>
              </div>
              <div className="p-2.5 bg-slate-100 rounded-xl text-slate-700 font-bold text-sm">
                {records.length}
              </div>
            </div>

            <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-200 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-emerald-700">{ui("Valid Records")}</p>
                <p className="text-2xl font-bold text-emerald-900 mt-0.5">{validCount}</p>
              </div>
              <CheckCircle2 className="w-6 h-6 text-emerald-600" />
            </div>

            <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-amber-700">{ui("Duplicates Detected")}</p>
                <p className="text-2xl font-bold text-amber-900 mt-0.5">{duplicateCount}</p>
              </div>
              <AlertTriangle className="w-6 h-6 text-amber-600" />
            </div>

            <div className="bg-rose-50 p-4 rounded-xl border border-rose-200 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-rose-700">{ui("Invalid Records")}</p>
                <p className="text-2xl font-bold text-rose-900 mt-0.5">{invalidCount}</p>
              </div>
              <XCircle className="w-6 h-6 text-rose-600" />
            </div>
          </div>

          <ContentQuality importing rows={records} existing={existingVocabularies} />
          {/* Folder Destination Selector */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <label className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-blue-600" />
                {ui("Target Folder Assignment")}
              </label>

              {/* Selection Mode Toggle */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => chooseFolderMode('existing')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    folderSelectionMode === 'existing'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {ui("Select Existing Folder")}
                </button>

                <button
                  type="button"
                  onClick={() => chooseFolderMode('new')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1 ${
                    folderSelectionMode === 'new'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  {ui("Create New Folder")}
                </button>

                {hasFileFolders && (
                  <button
                    type="button"
                    onClick={() => chooseFolderMode('file')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                      folderSelectionMode === 'file'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100'
                    }`}
                  >
                    {ui("📁 Auto-create from File Column")}
                  </button>
                )}
              </div>
            </div>

            {/* Folder Mode Inputs */}
            {folderSelectionMode === 'existing' && (
              <div className="flex items-center space-x-3">
                <span className="text-xs text-slate-500">{ui("Choose destination:")}</span>
                <select
                  value={targetFolderId || ''}
                  onChange={(e) => setTargetFolderId(e.target.value || null)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white font-medium text-slate-800 outline-none focus:ring-2 focus:ring-blue-500 max-w-xs"
                >
                  <option value="">{ui("(Uncategorized)")}</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {folderSelectionMode === 'new' && (
              <div className="flex items-center space-x-3">
                <span className="text-xs text-slate-500">{ui("New Folder Name:")}</span>
                <input
                  type="text"
                  placeholder={ui("e.g. IELTS Writing Academic Task 2")}
                  value={newFolderName}
                  onChange={(e) => { setNewFolderName(e.target.value); setValidationNotice(null); }}
                  className="px-3.5 py-2 text-xs border border-blue-400 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 w-72 bg-white"
                />
              </div>
            )}

            {folderSelectionMode === 'file' && (
              <p className="text-xs text-indigo-700 font-medium">
                {ui("✨ Folders named in the file's folder column (e.g. \"Banking\") are created automatically; \"Environment / Climate\" creates Climate inside Environment.")}
              </p>
            )}
          </div>

          {/* Action Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center space-x-2">
              {duplicateCount > 0 && (
                <button
                  type="button"
                  onClick={handleRemoveDuplicates}
                  className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-800 font-semibold rounded-xl text-xs transition-colors"
                >
                  {ui("Remove Duplicates (")}{duplicateCount})
                </button>
              )}
              {invalidCount > 0 && (
                <button
                  type="button"
                  onClick={handleRemoveInvalid}
                  className="px-3 py-1.5 bg-rose-100 hover:bg-rose-200 text-rose-800 font-semibold rounded-xl text-xs transition-colors"
                >
                  {ui("Remove Invalid (")}{invalidCount})
                </button>
              )}
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => { setStep('upload'); setErrorMsg(null); setValidationNotice(null); }}
                className="px-3.5 py-1.5 border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold rounded-xl text-xs transition-colors"
              >
                {sourceFileName === PASTED_SOURCE_NAME ? ui("Back to paste") : ui("Re-upload File")}
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={validCount === 0 || saving}
                className="inline-flex items-center space-x-1.5 px-5 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-xl text-xs transition-colors shadow-sm"
              >
                <Check className="w-4 h-4" />
                <span>{saving ? ui("Saving…") : ui("Confirm Import ({0} Valid)", validCount)}</span>
              </button>
            </div>
          </div>
          {/* Problems with the import are shown here, next to the Confirm button, so they are never out of view. */}
          {(errorMsg || validationNotice) && (
            <p role="alert" className={`rounded-xl border p-3 text-sm ${errorMsg ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>{ui(errorMsg || validationNotice || '')}</p>
          )}

          {/* Preview Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 text-slate-600 text-xs font-bold uppercase tracking-wider">
                    <th className="py-3 px-4">{ui("Status")}</th>
                    <th className="py-3 px-4">{ui("Word")}</th>
                    <th className="py-3 px-4">{ui("Vietnamese Meaning")}</th>
                    <th className="py-3 px-4">{ui("Word Type")}</th>
                    <th className="py-3 px-4">{ui("Folder Column")}</th>
                    <th className="py-3 px-4">{ui("Example Sentence")}</th>
                    <th className="py-3 px-4">{ui("More")}</th>
                    <th className="py-3 px-4 text-right">{ui("Action")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {records.slice(0, visibleRows).map((r) => {
                    const isEditing = editingRecordId === r.id;

                    return (
                      <tr
                        key={r.id}
                        className={`hover:bg-slate-50 transition-colors ${
                          r.status === 'duplicate'
                            ? 'bg-amber-50/40'
                            : r.status === 'invalid'
                            ? 'bg-rose-50/40'
                            : ''
                        }`}
                      >
                        <td className="py-3 px-4">
                          {r.status === 'valid' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                              <CheckCircle2 className="w-3 h-3" /> {ui("Valid")}
                            </span>
                          )}
                          {r.status === 'duplicate' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                              <AlertTriangle className="w-3 h-3" /> {ui("Duplicate")}
                            </span>
                          )}
                          {r.status === 'invalid' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800">
                              <XCircle className="w-3 h-3" /> {ui("Invalid")}
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4 font-bold text-slate-900">
                          {isEditing ? (
                            <input
                              type="text"
                              value={r.word}
                              onChange={(e) =>
                                handleEditRecordChange(r.id, 'word', e.target.value)
                              }
                              className="px-2 py-1 border border-blue-400 rounded outline-none w-full bg-white text-xs"
                            />
                          ) : (
                            r.word
                          )}
                        </td>

                        <td className="py-3 px-4 text-slate-700 font-medium">
                          {isEditing ? (
                            <input
                              type="text"
                              value={r.meaning}
                              onChange={(e) =>
                                handleEditRecordChange(r.id, 'meaning', e.target.value)
                              }
                              className="px-2 py-1 border border-blue-400 rounded outline-none w-full bg-white text-xs"
                            />
                          ) : (
                            r.meaning
                          )}
                        </td>

                        <td className="py-3 px-4 text-slate-600">
                          {isEditing ? (
                            <select
                              value={r.wordType}
                              onChange={(e) =>
                                handleEditRecordChange(
                                  r.id,
                                  'wordType',
                                  e.target.value as WordType
                                )
                              }
                              className="px-2 py-1 border border-blue-400 rounded outline-none w-full bg-white text-xs"
                            >
                              <option value="noun">{ui("Noun")}</option>
                              <option value="verb">{ui("Verb")}</option>
                              <option value="adjective">{ui("Adjective")}</option>
                              <option value="adverb">{ui("Adverb")}</option>
                              <option value="phrase">{ui("Phrase")}</option>
                              <option value="idiom">{ui("Idiom")}</option>
                              <option value="other">{ui("Other")}</option>
                            </select>
                          ) : (
                            ui(r.wordType)
                          )}
                        </td>

                        <td className="py-3 px-4 font-medium text-indigo-600">
                          {r.folderName || '-'}
                        </td>

                        <td className="py-3 px-4 text-slate-500 italic max-w-xs truncate">
                          {isEditing ? <div className="grid min-w-48 gap-2 text-sm not-italic">
                            <label>{t('Example','Ví dụ')}
                              <textarea className="block min-h-20 w-full rounded-lg border bg-white p-2" value={r.example ?? ''}
                                onChange={e => handleEditRecordChange(r.id,'example',e.target.value)} />
                            </label>
                            <label>{t('Pronunciation','Phiên âm')}
                              <input className="block min-h-11 w-full rounded-lg border bg-white p-2" value={r.phonetic ?? ''}
                                onChange={e => handleEditRecordChange(r.id,'phonetic',e.target.value)} />
                            </label>
                            <label>{t('Phrases (separate with ;)','Cụm từ (phân cách bằng ;)')}
                              <input className="block min-h-11 w-full rounded-lg border bg-white p-2" defaultValue={r.collocations.join(LIST_CELL_SEPARATOR)}
                                onChange={e => handleEditRecordChange(r.id,'collocations',e.target.value)} />
                            </label>
                          </div> : r.example || '-'}
                        </td>

                        <td className="py-3 px-4 text-slate-500 whitespace-nowrap" title={[...r.collocations, ...r.wordFamily, ...r.synonyms, r.notes].filter(Boolean).join(' · ')}>
                          {describeExtras(r, ui) || '-'}
                        </td>

                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end space-x-2">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingRecordId(isEditing ? null : r.id)
                              }
                              aria-label={isEditing ? ui("Finish editing {0}", r.word || ui("this row")) : ui("Edit {0}", r.word || ui("this row"))}
                              aria-pressed={isEditing}
                              className={`p-1 rounded ${isEditing ? 'text-blue-600' : 'text-slate-400 hover:text-blue-600'}`}
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRecord(r.id)}
                              aria-label={ui("Remove {0} from the import", r.word || ui("this row"))}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {records.length > visibleRows && (
              <button type="button" onClick={() => setVisibleRows((value) => value + PREVIEW_PAGE)} className="w-full border-t border-slate-100 py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                {ui("Show more rows (")}{records.length - visibleRows} {ui("left)")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
