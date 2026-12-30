import { useMessage } from '@/components/Appearance';
import Link from 'next/link';
import { BookOpen, Upload } from 'lucide-react';

export function EmptyLibrary() {
  const ui = useMessage();
  return (
    <section className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm sm:p-8">
      <h2 className="text-lg font-bold text-slate-900">{ui("Add your first words")}</h2>
      <p className="text-sm leading-6 text-slate-600">
        {ui("Paste a list, upload a file or add words one at a time in your library.")}
      </p>
      <div className="flex flex-col justify-center gap-2 sm:flex-row">
        <Link href="/import" className="study-primary"><Upload size={16} /> {ui("Import vocabulary")}</Link>
        <Link href="/library" className="study-secondary"><BookOpen size={16} /> {ui("Open library")}</Link>
      </div>
    </section>
  );
}
