'use client';

import { vietnameseLabel } from '@/lib/labels';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const defaults = { theme: 'system', language: 'en', motion: true };
type Preferences = typeof defaults;
const key = 'linguadesk.display.v1';
const Display = createContext({ ...defaults, change: (_patch: Partial<Preferences>) => {} });

function readDisplay() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    return {
      theme: ['light', 'dark'].includes(saved.theme) ? saved.theme : 'system',
      language: saved.language === 'vi' ? 'vi' : 'en',
      motion: saved.motion !== false,
    };
  } catch { return defaults; }
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(defaults);
  const [temporary, setTemporary] = useState(false);
  useEffect(() => {
    function sync() {
      setPrefs(readDisplay());
    }
    sync();
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const root = document.documentElement;
      root.lang = prefs.language;
      root.classList.toggle('dark', prefs.theme === 'dark' || (prefs.theme === 'system' && system.matches));
      root.classList.toggle('reduce-motion', !prefs.motion);
    };
    apply();
    system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [prefs]);

  function change(patch: Partial<Preferences>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try { localStorage.setItem(key, JSON.stringify(next)); setTemporary(false); }
    catch { setTemporary(true); }
  }
  return <Display.Provider value={{ ...prefs, change }}>
    {temporary && <p role="status">{prefs.language === 'vi' ? 'Tùy chọn hiển thị chỉ áp dụng cho thẻ trình duyệt này.' : 'Display preferences apply to this tab only.'}</p>}
    {children}
  </Display.Provider>;
}

const english = (en: string, _vi: string) => en;
const vietnamese = (_en: string, vi: string) => vi;
export function useText() {
  return useContext(Display).language === 'vi' ? vietnamese : english;
}

const unchanged = (label: string) => label;
function formatMessage(template: string, ...values: unknown[]) {
  if (!values.length) return template;
  return template.replace(/\{(\d+)\}/g, (placeholder, index) =>
    Number(index) < values.length ? String(values[Number(index)]) : placeholder,
  );
}

function formatVietnamese(template: string, ...values: unknown[]) {
  return formatMessage(vietnameseLabel(template), ...values);
}

export function useMessage() {
  return useContext(Display).language === 'vi' ? formatVietnamese : formatMessage;
}

export function useLabel() {
  return useContext(Display).language === 'vi' ? vietnameseLabel : unchanged;
}

export function LanguageSwitch() {
  const { language, change } = useContext(Display);
  const next = language === 'vi' ? 'en' : 'vi';
  return (
    <button type="button" lang={next} onClick={() => change({ language: next })}
      className="min-h-11 rounded-lg px-2 text-sm font-semibold text-blue-800 hover:underline">
      {next === 'vi' ? 'Tiếng Việt' : 'English'}
    </button>
  );
}

export function AppearanceSettings() {
  const { theme, language, motion, change } = useContext(Display);
  const t = useText();
  const select = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 min-h-11 text-base font-normal';
  return <section id="appearance" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <h2 className="text-lg font-bold">{t('Display on this device', 'Giao diện trên thiết bị này')}</h2>
    <div className="grid gap-3 text-sm font-semibold sm:grid-cols-2">
      <label>{t('Theme', 'Chế độ hiển thị')}
        <select className={select} value={theme} onChange={e => change({ theme: e.target.value })}>
          <option value="system">{t('System', 'Theo hệ thống')}</option>
          <option value="light">{t('Light', 'Sáng')}</option>
          <option value="dark">{t('Dark', 'Tối')}</option>
        </select>
      </label>
      <label>{t('Interface language', 'Ngôn ngữ giao diện')}
        <select className={select} value={language} onChange={e => change({ language: e.target.value })}>
          <option value="en">English</option><option value="vi">Tiếng Việt</option>
        </select>
      </label>
    </div>
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={motion} onChange={e => change({ motion: e.target.checked })} />
      {t('Interface animations', 'Hiệu ứng chuyển động')}</label>
  </section>;
}
