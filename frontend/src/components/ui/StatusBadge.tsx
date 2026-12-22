import type { ReactNode } from 'react';
import type { BadgeTone } from './statusTone';

export interface StatusBadgeProps {
  label: string;
  tone?: BadgeTone;
  dot?: boolean;
  icon?: ReactNode;
  className?: string;
}

const TONE_STYLES: Record<BadgeTone, string> = {
  success: 'bg-emerald-500/15 text-emerald-400 ring-emerald-500/30',
  warning: 'bg-amber-500/15 text-amber-400 ring-amber-500/30',
  error: 'bg-rose-500/15 text-rose-400 ring-rose-500/30',
  info: 'bg-sky-500/15 text-sky-400 ring-sky-500/30',
  indigo: 'bg-red-500/15 text-red-400 ring-red-500/30',
  neutral: 'bg-zinc-800 text-zinc-300 ring-zinc-700',
};

const DOT_COLORS: Record<BadgeTone, string> = {
  success: 'bg-emerald-400',
  warning: 'bg-amber-400',
  error: 'bg-rose-400',
  info: 'bg-sky-400',
  indigo: 'bg-red-500',
  neutral: 'bg-zinc-400',
};

export function StatusBadge({
  label,
  tone = 'neutral',
  dot = true,
  icon,
  className = '',
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE_STYLES[tone]} ${className}`}
    >
      {icon ? (
        icon
      ) : dot ? (
        <span className={`h-1.5 w-1.5 rounded-full ${DOT_COLORS[tone]}`} />
      ) : null}
      <span>{label}</span>
    </span>
  );
}
