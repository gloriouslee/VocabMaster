'use client';

import { useMessage } from '@/components/Appearance';
import { useLabel } from '@/components/Appearance';
import { grammarEnabled } from '@/lib/grammar/api';
import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, FolderTree, Layers, BookOpen, ListChecks, Menu } from 'lucide-react';

const ITEMS = [
  { label: 'Home', href: '/', icon: LayoutDashboard },
  { label: grammarEnabled ? 'Vocabulary' : 'Library', href: '/library', icon: FolderTree },
  { label: 'Learn', href: '/study', icon: Layers },
  grammarEnabled ? { label: 'Grammar', href: '/grammar', icon: BookOpen }
    : { label: 'Quiz', href: '/quiz', icon: ListChecks },
];

/** Bottom tab bar for small screens; "More" opens the full menu drawer. */
export function MobileNav({ onMore }: { onMore: () => void }) {
  const ui = useMessage();
  const translate = useLabel();
  const pathname = usePathname();
  // Pages reached only through the drawer light up the "More" tab instead.
  const current =
    grammarEnabled && pathname === '/quiz' ? '/study' : pathname.startsWith('/grammar/') ? '/grammar' : pathname;
  const moreActive = !ITEMS.some((item) => item.href === current);

  return (
    <nav
      data-primary aria-label={ui("Primary")}
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {ITEMS.map(({ label, href, icon: Icon }) => {
        const active = current === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={`flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] min-[370px]:text-xs font-semibold ${active ? 'text-blue-700 bg-blue-50' : 'text-slate-500'}`}
          >
            <Icon className={href === '/study' ? 'h-7 w-11 rounded-full bg-blue-600 p-1 text-white' : 'h-5 w-5'} />
            {translate(label)}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={onMore}
        aria-haspopup="dialog"
        className={`flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] min-[370px]:text-xs font-semibold ${moreActive ? 'text-blue-600' : 'text-slate-500'}`}
      >
        <Menu className="h-5 w-5" />
        {translate("More")}
      </button>
    </nav>
  );
}
