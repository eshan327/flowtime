import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { getErrorMessage } from '@/lib/errorMessages'
import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { Input } from '@/components/ui/Input'

interface AddTaskFormProps {
  onAdd: (name: string, dueDate: string | null) => Promise<unknown> | void
}

function isTypingTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

export function AddTaskForm({ onAdd }: AddTaskFormProps) {
  const shortcutsEnabled = useTimerSettingsStore((state) => state.shortcutsEnabled)
  const inputRef = useRef<HTMLInputElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [value, setValue] = useState('')
  const [showDueDate, setShowDueDate] = useState(false)
  const [dueDate, setDueDate] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus()
    }
  }, [isOpen])

  useEffect(() => {
    if (!shortcutsEnabled) return
    const openFromShortcut = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return
      if (isTypingTarget(event.target) || document.querySelector('dialog[open]')) return
      event.preventDefault()
      if (inputRef.current) inputRef.current.focus()
      else setIsOpen(true)
    }

    window.addEventListener('keydown', openFromShortcut)
    return () => window.removeEventListener('keydown', openFromShortcut)
  }, [shortcutsEnabled])

  const reset = () => {
    setIsOpen(false)
    setValue('')
    setShowDueDate(false)
    setDueDate('')
    setError(null)
    setIsSubmitting(false)
  }

  const handleSubmit = async () => {
    const trimmed = value.trim()
    if (!trimmed || isSubmitting) return

    setIsSubmitting(true)
    setError(null)
    try {
      await onAdd(trimmed, dueDate || null)
      reset()
    } catch (submitError) {
      setError(getErrorMessage(submitError, 'Unable to add task. Please try again.'))
      setIsSubmitting(false)
    }
  }

  if (!isOpen) {
    return (
      <Button
        className="h-14 w-full justify-start gap-3 rounded-xl border-accent-primary/30 bg-accent-primary/[0.06] px-4 text-[15px] text-accent-primary hover:bg-accent-primary/10"
        onClick={() => setIsOpen(true)}
      >
        <Plus aria-hidden="true" className="h-5 w-5" />
        Add a task
        {shortcutsEnabled && (
          <kbd
            aria-hidden="true"
            className="ml-auto hidden rounded-md border border-accent-primary/25 px-2 py-0.5 font-sans text-xs md:inline"
          >
            N
          </kbd>
        )}
      </Button>
    )
  }

  return (
    <form
      className="space-y-2 rounded-xl border border-accent-primary/40 bg-surface-panel p-3"
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !isSubmitting) {
          event.preventDefault()
          reset()
        }
      }}
    >
      <Input
        aria-label="Task title"
        className="h-11 text-base"
        error={error ?? undefined}
        disabled={isSubmitting}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        name="task-title"
        onChange={(event) => setValue(event.target.value)}
        maxLength={200}
        placeholder="Task title"
        ref={inputRef}
        spellCheck={false}
        value={value}
      />

      <div className="flex flex-wrap items-end justify-between gap-2">
        {showDueDate ? (
          <div className="flex min-w-0 items-end gap-1">
            <Input
              autoFocus
              containerClassName="min-w-0 max-w-52"
              className="min-w-0 h-11"
              disabled={isSubmitting}
              label="Due date (optional)"
              max="9999-12-31"
              onChange={(event) => setDueDate(event.target.value)}
              type="date"
              value={dueDate}
            />
            <Button
              aria-label="Remove due date"
              className="h-11 w-11 shrink-0 text-ink-tertiary"
              disabled={isSubmitting}
              onClick={() => {
                setDueDate('')
                setShowDueDate(false)
                inputRef.current?.focus()
              }}
              size="icon"
              variant="ghost"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <Button
            className="h-11 gap-1.5 px-1.5 text-sm text-ink-secondary"
            disabled={isSubmitting}
            onClick={() => setShowDueDate(true)}
            size="sm"
            variant="ghost"
          >
            <CalendarDays aria-hidden="true" className="h-4 w-4" />
            Due date
          </Button>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button disabled={isSubmitting} className="h-11 px-2.5" onClick={reset} variant="ghost">
            Cancel
          </Button>
          <Button
            className="h-11 px-3"
            disabled={!value.trim()}
            loading={isSubmitting}
            type="submit"
            variant="filled"
          >
            Add task
          </Button>
        </div>
      </div>
    </form>
  )
}
