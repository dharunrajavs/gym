import { ChevronDown, Filter } from 'lucide-react';

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterDropdownProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: FilterOption[];
  allLabel?: string;
  className?: string;
}

export function FilterDropdown({
  label,
  value,
  onChange,
  options,
  allLabel = 'All',
  className = '',
}: FilterDropdownProps) {
  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <Filter className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-zinc-500" />
      <select
        aria-label={label || allLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9.5 appearance-none rounded-lg border border-zinc-800 bg-zinc-950 pl-8 pr-8 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-700 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 cursor-pointer"
      >
        <option value="all" className="bg-zinc-900">
          {label ? `${label}: ${allLabel}` : allLabel}
        </option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} className="bg-zinc-900">
            {opt.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-zinc-500" />
    </div>
  );
}
