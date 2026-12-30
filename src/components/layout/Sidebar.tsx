'use client';

import { useLabel } from '@/components/Appearance';
import { grammarEnabled } from '@/lib/grammar/api';
import { Brand } from './Brand';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { TodayCard, TodaySummary } from './TodayCard';
import {
  LayoutDashboard,
  FolderTree,
  FileSpreadsheet,
  Layers,
  BookOpen,
  AlertCircle,
  ListChecks,
  Settings,
  Compass,
} from 'lucide-react';

export function Sidebar({ onNavigate, today = null }: { onNavigate?: () => void; today?: TodaySummary | null }) {
  const translate = useLabel();
  const pathname = usePathname();

  const navItems = [
    { label: 'Home', href: '/', icon: LayoutDashboard },
    { label: 'Vocabulary', href: '/library', icon: FolderTree },
    { label: 'Learn & Practice', href: '/study', icon: Layers },
    grammarEnabled ? { label: 'Grammar', href: '/grammar', icon: BookOpen }
      : { label: 'Test yourself', href: '/quiz', icon: ListChecks },
    { label: grammarEnabled ? 'Mistakes' : 'Weak words', href: '/weak-words', icon: AlertCircle },
    { label: 'Import', href: '/import', icon: FileSpreadsheet },
    { label: 'Explore', href: '/explore', icon: Compass },
    { label: 'Settings', href: '/settings', icon: Settings },
  ].map((item) => ({
    ...item,
    active:
      pathname === item.href ||
      pathname.startsWith(item.href + '/') ||
      (grammarEnabled && item.href === '/study' && pathname === '/quiz'),
  }));

  return (
    <aside className="w-64 h-full overflow-y-auto bg-white flex flex-col border-r border-slate-200">
      <div className="flex min-h-20 items-center px-6">
        <Brand onClick={onNavigate} />
      </div>
      <div className="px-4 py-4 flex-1">
        <div>
          <nav aria-label={translate('Main menu')} className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  style={item.href === '/import' ? { marginTop: '1.5rem' } : undefined}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={item.active ? 'page' : undefined}
                  className={`flex items-center space-x-3 px-4 min-h-12 rounded-xl text-[15px] font-medium transition-colors ${
                    item.active
                      ? 'bg-blue-100 text-blue-800 font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`h-[19px] w-[19px] ${item.active ? 'text-blue-700' : 'text-slate-500'}`} />
                  <span>{translate(item.label)}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </div>

      <TodayCard today={today} onNavigate={onNavigate} />
    </aside>
  );
}
