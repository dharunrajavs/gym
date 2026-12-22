import { getInitials } from '../../utils/formatters';

export interface AvatarProps {
  name: string;
  src?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-lg',
};

const PALETTE = [
  'bg-red-500/20 text-red-400 ring-red-500/30',
  'bg-zinc-800 text-zinc-200 ring-zinc-700',
  'bg-rose-500/20 text-rose-400 ring-rose-500/30',
  'bg-amber-500/20 text-amber-400 ring-amber-500/30',
  'bg-red-600/25 text-red-300 ring-red-500/40',
];

function pickColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export function Avatar({ name, src, size = 'md', className = '' }: AvatarProps) {
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={`rounded-full object-cover ring-1 ring-zinc-700 shrink-0 ${SIZE_CLASSES[size]} ${className}`}
      />
    );
  }

  return (
    <span
      aria-label={name}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-1 ring-inset ${SIZE_CLASSES[size]} ${pickColor(name)} ${className}`}
    >
      {getInitials(name)}
    </span>
  );
}
