import React from 'react';
import Image from 'next/image';
import { LucideIcon } from 'lucide-react';

interface PageHeaderProps {
  title: string;
  description?: React.ReactNode;
  icon: LucideIcon;
  children?: React.ReactNode;
  illustrated?: boolean;
}

/** Keep the artwork out of the active question and answer screens. */
export function PageHeader({ title, description, icon: Icon, children, illustrated }: PageHeaderProps) {
  return (
    <header data-drawn={illustrated || undefined} className="relative isolate rounded-2xl border border-blue-100 bg-gradient-to-r from-white to-blue-50 p-4 shadow-sm sm:p-6">
      {illustrated && (
        <Image src="/illustrations/reader.svg" width={520} height={450} alt="" unoptimized
          className="absolute right-[4%] top-1/2 -z-10 hidden w-[21%] max-h-[88%] max-w-[152px] object-contain -translate-y-1/2 lg:block" />
      )}
      <div className={illustrated ? 'lg:w-[73%]' : ''}>
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-600 text-white shadow-sm sm:h-11 sm:w-11">
            <Icon aria-hidden="true" size={21} />
          </span>
          <div className="min-w-0 self-center">
            <h1 className="break-words text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
            {description && <div className="mt-1 text-sm leading-5 text-slate-600">{description}</div>}
          </div>
        </div>
        {children && <div className="mt-4 flex flex-wrap items-center gap-2 sm:ml-14">{children}</div>}
      </div>
    </header>
  );
}
