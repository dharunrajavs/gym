export interface ProgressBarProps {
  value: number;
  max?: number;
  label?: string;
  showPercentage?: boolean;
  tone?: 'indigo' | 'success' | 'warning' | 'error';
  size?: 'sm' | 'md';
  className?: string;
}

const BAR_COLORS: Record<NonNullable<ProgressBarProps['tone']>, string> = {
  indigo: 'bg-red-600',
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  error: 'bg-rose-600',
};

export function ProgressBar({
  value,
  max = 100,
  label,
  showPercentage = true,
  tone = 'indigo',
  size = 'md',
  className = '',
}: ProgressBarProps) {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  return (
    <div className={`w-full space-y-1.5 ${className}`}>
      {(label || showPercentage) && (
        <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
          <span>{label}</span>
          {showPercentage && <span className="tabular-nums text-zinc-100">{pct}%</span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className={`w-full overflow-hidden rounded-full bg-zinc-800 ${
          size === 'sm' ? 'h-1.5' : 'h-2.5'
        }`}
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${BAR_COLORS[tone]}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
