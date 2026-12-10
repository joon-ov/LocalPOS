import { useId } from 'react'
import type { ReactNode, SelectHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'
import { ChevronDownIcon } from './icons'

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string
  error?: string
  helper?: string
  /** Options as children (`<option>` elements). */
  children: ReactNode
}

export function Select({
  label,
  error,
  helper,
  id,
  className,
  children,
  ...rest
}: SelectProps) {
  const generatedId = useId()
  const selectId = id ?? generatedId
  const describedBy = error ? `${selectId}-error` : helper ? `${selectId}-helper` : undefined

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={selectId} className="text-sm font-medium text-ink-900">
        {label}
      </label>
      <div className="relative">
        <select
          id={selectId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'h-10 w-full appearance-none rounded-md border bg-surface pl-3 pr-9 text-sm text-ink-900',
            'transition-colors duration-150 focus:border-brand-600 focus:outline-none',
            'focus:ring-[3px] focus:ring-brand-100',
            error ? 'border-danger' : 'border-line',
            className,
          )}
          {...rest}
        >
          {children}
        </select>
        <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
      </div>
      {error ? (
        <p id={`${selectId}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : helper ? (
        <p id={`${selectId}-helper`} className="text-xs text-ink-600">
          {helper}
        </p>
      ) : null}
    </div>
  )
}
