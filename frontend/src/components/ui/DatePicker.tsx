import { Calendar } from 'lucide-react';
import { forwardRef } from 'react';
import type { InputHTMLAttributes } from 'react';

export interface DatePickerProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  error?: string;
  hint?: string;
}

export const DatePicker = forwardRef<HTMLInputElement, DatePickerProps>(function DatePicker(
  { label, error, hint, id, className = '', ...rest },
  ref
) {
  const inputId = id || rest.name;
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="block text-sm font-medium text-zinc-300">
          {label}
          {rest.required && <span className="ml-0.5 text-red-500">*</span>}
        </label>
      )}
      <div className="relative flex items-center">
        <Calendar className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-500" />
        <input
          ref={ref}
          id={inputId}
          type="date"
          aria-invalid={Boolean(error)}
          className={`w-full rounded-lg border bg-zinc-950 py-2 pl-9 pr-3 text-sm text-zinc-100 transition-colors focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:bg-zinc-900 ${
            error ? 'border-red-500 focus:border-red-500' : 'border-zinc-800'
          } ${className}`}
          {...rest}
        />
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && hint && <p className="text-xs text-zinc-500">{hint}</p>}
    </div>
  );
});
