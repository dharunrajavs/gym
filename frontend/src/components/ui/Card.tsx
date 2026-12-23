import { Database } from 'lucide-react';
import type { ReactNode } from 'react';
import { IS_MOCK_DATA_MODE } from '../../services/firebase';

export interface CardProps {
  children: ReactNode;
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function Card({
  children,
  title,
  description,
  action,
  className = '',
  bodyClassName = '',
}: CardProps) {
  return (
    <section
      className={`rounded-xl border border-zinc-800 bg-zinc-900/90 shadow-2xs ${className}`}
    >
      {(title || description || action) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-5 py-4">
          <div>
            {title && <h3 className="text-sm font-semibold text-zinc-50">{title}</h3>}
            {description && <p className="mt-0.5 text-xs text-zinc-400">{description}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      <div className={`p-5 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  badge?: ReactNode;
}

export function PageHeader({ title, subtitle, actions, badge }: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50 sm:text-2xl">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && <p className="text-sm text-zinc-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function SampleDataBanner({
  label = 'Demo / Sample Data Mode — Displaying local sample records until connected to a live backend API.',
}: {
  label?: string;
}) {
  if (!IS_MOCK_DATA_MODE) return null;
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-red-500/30 bg-red-950/30 px-3.5 py-2 text-xs text-red-200">
      <Database className="h-3.5 w-3.5 shrink-0 text-red-400" />
      <span>{label}</span>
    </div>
  );
}
