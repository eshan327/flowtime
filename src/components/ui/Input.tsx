import { forwardRef, useId } from 'react'
import { cn } from '@/lib/utils'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  containerClassName?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { id, label, error, className, containerClassName, ...props },
  ref
) {
  const generatedId = useId()
  const inputId = id ?? generatedId

  return (
    <div className={cn('min-w-0 w-full', containerClassName)}>
      {label ? (
        <label
          className="block text-xs uppercase tracking-[0.1em] text-ink-tertiary"
          htmlFor={inputId}
        >
          {label}
        </label>
      ) : null}

      <input
        className={cn(
          'w-full rounded-lg border border-surface-border bg-transparent px-3 py-2 text-sm text-ink-primary outline-none transition-colors duration-150 placeholder:text-ink-tertiary focus:border-accent-primary focus:ring-2 focus:ring-accent-primary/15',
          label ? 'mt-2' : '',
          error ? 'border-red-400/70 focus:border-red-300' : '',
          className
        )}
        id={inputId}
        ref={ref}
        {...props}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={
          [props['aria-describedby'], error ? `${inputId}-error` : undefined]
            .filter(Boolean)
            .join(' ') || undefined
        }
      />

      {error ? (
        <p id={`${inputId}-error`} role="alert" className="mt-2 text-sm text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  )
})
