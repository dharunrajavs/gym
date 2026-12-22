import type { ReactNode } from 'react';

export interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: ReactNode;
  trend?: {
    value: string;
    direction: 'up' | 'down' | 'neutral';
  };
  tone?: 'indigo' | 'success' | 'warning' | 'error' | 'slate';
  className?: string;
}

const ICON_BG: Record<NonNullable<StatCardProps['tone']>, string> = {
  indigo: 'bg-red-500/15 text-red-400 border border-red-500/20',
  success: 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/20',
  warning: 'bg-amber-500/15 text-amber-400 border border-amber-500/20',
  error: 'bg-rose-500/15 text-rose-400 border border-rose-500/20',
  slate: 'bg-zinc-800 text-zinc-300 border border-zinc-700',
};

export function StatCard({
  title,
  value,
  subtitle,
  icon,
  trend,
  tone = 'indigo',
  className = '',
}: StatCardProps) {
  return (
    <div
      className={`rounded-xl border border-zinc-800 bg-zinc-900/90 p-5 shadow-2xs transition-colors hover:border-zinc-700 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            {title}
          </p>
          <p className="text-2xl font-semibold tracking-tight text-zinc-50 tabular-nums">
            {value}
          </p>
        </div>
        {icon && (
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${ICON_BG[tone]}`}>
            {icon}
          </div>
        )}
      </div>
      {(subtitle || trend) && (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5 text-xs">
          {subtitle ? <span className="text-zinc-400">{subtitle}</span> : <span />}
          {trend && (
            <span
              className={`font-medium ${
                trend.direction === 'up'
                  ? 'text-emerald-400'
                  : trend.direction === 'down'
                    ? 'text-rose-400'
                    : 'text-zinc-400'
              }`}
            >
              {trend.value}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
