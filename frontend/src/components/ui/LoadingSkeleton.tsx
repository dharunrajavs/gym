export interface LoadingSkeletonProps {
  variant?: 'cards' | 'table' | 'detail';
  rows?: number;
}

export function LoadingSkeleton({ variant = 'table', rows = 5 }: LoadingSkeletonProps) {
  if (variant === 'cards') {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="h-28 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900 p-5"
          >
            <div className="h-3 w-24 rounded bg-zinc-800" />
            <div className="mt-3 h-7 w-16 rounded bg-zinc-800" />
            <div className="mt-4 h-2.5 w-32 rounded bg-zinc-800/70" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'detail') {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900 p-6">
          <div className="flex items-center gap-4">
            <div className="h-14 w-14 rounded-full bg-zinc-800" />
            <div className="space-y-2">
              <div className="h-4 w-48 rounded bg-zinc-800" />
              <div className="h-3 w-32 rounded bg-zinc-800/70" />
            </div>
          </div>
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900" />
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
      <div className="h-11 border-b border-zinc-800 bg-zinc-950" />
      <div className="divide-y divide-zinc-800 p-4 space-y-3">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 pt-2">
            <div className="h-4 w-1/4 animate-pulse rounded bg-zinc-800" />
            <div className="h-4 w-1/5 animate-pulse rounded bg-zinc-800/70" />
            <div className="h-4 w-1/6 animate-pulse rounded bg-zinc-800/70" />
            <div className="h-6 w-20 animate-pulse rounded-full bg-zinc-800" />
          </div>
        ))}
      </div>
    </div>
  );
}
