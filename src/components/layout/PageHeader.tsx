import React from 'react';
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
    <header data-drawn={illustrated || undefined} className="py-1 sm:py-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-100 text-blue-800 sm:h-11 sm:w-11">
            <Icon aria-hidden="true" size={21} />
          </span>
          <div className="min-w-0 self-center">
            <h1 className="break-words text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
            {description && <div className="mt-1 text-sm leading-5 text-slate-600">{description}</div>}
          </div>
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </header>
  );
}
