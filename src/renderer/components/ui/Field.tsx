import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export function inputClasses(hasError = false): string {
  return cn(
    'h-10 w-full rounded-md border bg-surface px-3 text-sm text-ink-900 placeholder:text-ink-400',
    'transition-colors duration-150 focus:border-brand-600 focus:outline-none focus:ring-[3px] focus:ring-brand-100',
    hasError ? 'border-danger' : 'border-line',
  )
}

export function selectClasses(hasError = false): string {
  return cn(inputClasses(hasError), 'pr-8')
}

export function textareaClasses(hasError = false): string {
  return cn(
    'w-full rounded-md border bg-surface px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400',
    'transition-colors duration-150 focus:border-brand-600 focus:outline-none focus:ring-[3px] focus:ring-brand-100',
    hasError ? 'border-danger' : 'border-line',
  )
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  children,
}: {
  label: string
  htmlFor?: string
  error?: string
  hint?: string
  required?: boolean
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink-900">
        {label}
        {required ? <span className="ml-0.5 text-danger">*</span> : null}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-ink-600">{hint}</p>
      ) : null}
    </div>
  )
}
