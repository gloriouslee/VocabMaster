import { useMessage } from '@/components/Appearance';
import Link from 'next/link';
export function Brand({ onClick }: { onClick?: () => void }) {
  const ui = useMessage();
  return (
    <Link
      href="/"
      onClick={onClick}
      aria-label={ui("LinguaDesk home")}
      className="inline-flex shrink-0 items-center gap-2.5 text-[23px] font-bold leading-none tracking-[-.045em] text-slate-900"
    >
      <svg aria-hidden="true" width="33" height="33" viewBox="0 0 32 32">
        <path
          className="fill-blue-600 dark:fill-blue-300"
          d="M2 3c5 0 9 1 12 4v19C10 23 6 22 2 22zm16 4c3-3 7-4 12-4v12c-5 0-9 2-12 5zm0 17c3-3 7-5 12-5v4c-4 0-8 2-12 6z"
        />
      </svg>
      LinguaDesk
    </Link>
  );
}
