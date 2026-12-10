import { useId, useState } from 'react'
import type { InputHTMLAttributes, ReactNode, Ref } from 'react'
import { cn } from '../../lib/cn'

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string
  helper?: string
  /** Adds a show/hide control for password inputs. */
  revealable?: boolean
  trailing?: ReactNode
  inputRef?: Ref<HTMLInputElement>
}

export function TextField({
  label,
  error,
  helper,
  revealable = false,
  trailing,
  inputRef,
  id,
  type = 'text',
  className,
  ...rest
}: TextFieldProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const describedBy = error ? `${inputId}-error` : helper ? `${inputId}-helper` : undefined
  const [revealed, setRevealed] = useState(false)

  const resolvedType = revealable && revealed ? 'text' : type

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-ink-900">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          ref={inputRef}
          type={resolvedType}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'h-10 w-full rounded-md border bg-surface px-3 text-sm text-ink-900 placeholder:text-ink-400',
            'transition-colors duration-150 focus:border-brand-600 focus:outline-none',
            'focus:ring-[3px] focus:ring-brand-100',
            error ? 'border-danger' : 'border-line',
            revealable && 'pr-16',
            className,
          )}
          {...rest}
        />
        <div className="absolute inset-y-0 right-0 flex items-center gap-1 pr-2">
          {trailing}
          {revealable && (
            <button
              type="button"
              onClick={() => setRevealed((value) => !value)}
              aria-label={revealed ? 'Hide password' : 'Show password'}
              className="rounded px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
            >
              {revealed ? 'Hide' : 'Show'}
            </button>
          )}
        </div>
      </div>
      {error ? (
        <p id={`${inputId}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : helper ? (
        <p id={`${inputId}-helper`} className="text-xs text-ink-600">
          {helper}
        </p>
      ) : null}
    </div>
  )
}
