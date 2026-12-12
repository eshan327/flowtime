import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { DEFAULT_TASK_COLOR } from '@/features/tasks/constants'
import { sortByPositionAndCreatedAt } from '@/lib/ordering'
import type { Category, TaskWithCategory } from '@/types'

interface TaskSelectorProps {
  tasks: TaskWithCategory[]
  selectedTaskName?: string | null
  selectedTaskColor?: string | null
  selectedTaskId: string | null
  onSelectTask: (taskId: string | null) => void
  onQuickAddTask?: (name: string) => Promise<string | null> | string | null
  canClear: boolean
  disabled?: boolean
  isLoading?: boolean
  shortcutsEnabled?: boolean
  shortcutsBlocked?: boolean
}

interface GroupedTasks {
  key: string
  label: string
  tasks: TaskWithCategory[]
}

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  const tagName = target.tagName.toLowerCase()
  return (
    target.isContentEditable ||
    tagName === 'input' ||
    tagName === 'textarea' ||
    tagName === 'select'
  )
}

export function TaskSelector({
  tasks,
  selectedTaskId,
  selectedTaskName,
  selectedTaskColor,
  onSelectTask,
  onQuickAddTask,
  canClear,
  disabled = false,
  isLoading = false,
  shortcutsEnabled = true,
  shortcutsBlocked = false,
}: TaskSelectorProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [quickAddValue, setQuickAddValue] = useState('')
  const [isQuickAdding, setIsQuickAdding] = useState(false)
  const [quickAddError, setQuickAddError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()

  const groupedTasks = useMemo<GroupedTasks[]>(() => {
    if (!isOpen) return []
    const groups = new Map<string, GroupedTasks>()
    const categories: Category[] = []

    for (const task of tasks) {
      const key = task.category_id ?? 'uncategorized'
      const label = task.categories?.name ?? 'Uncategorized'

      if (!groups.has(key)) {
        if (task.categories) categories.push(task.categories)
        groups.set(key, { key, label, tasks: [] })
      }

      groups.get(key)!.tasks.push(task)
    }

    const ordered = sortByPositionAndCreatedAt(categories)
      .map((category) => groups.get(category.id))
      .filter((group): group is GroupedTasks => Boolean(group))
    const uncategorized = groups.get('uncategorized')

    return uncategorized ? [...ordered, uncategorized] : ordered
  }, [isOpen, tasks])

  useEffect(() => {
    if (!isOpen) return

    const handleOutsideClick = (event: Event) => {
      const target = event.target as Node
      if (!containerRef.current?.contains(target)) {
        setIsOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }

    document.addEventListener('pointerdown', handleOutsideClick)
    document.addEventListener('focusin', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick)
      document.removeEventListener('focusin', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [isOpen])

  useEffect(() => {
    if (!shortcutsEnabled) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isTypingTarget(event.target)) return
      if (event.key.toLowerCase() !== 't') return
      if (disabled || shortcutsBlocked || document.querySelector('dialog[open]')) return

      event.preventDefault()
      setIsOpen(true)
      requestAnimationFrame(() => containerRef.current?.querySelector('input')?.focus())
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [disabled, shortcutsBlocked, shortcutsEnabled])

  const submitQuickAdd = async () => {
    if (!onQuickAddTask) return

    const trimmed = quickAddValue.trim()
    if (!trimmed || isQuickAdding) return

    setQuickAddError(null)
    setIsQuickAdding(true)
    try {
      const taskId = await Promise.resolve(onQuickAddTask(trimmed))
      if (taskId) {
        onSelectTask(taskId)
        setIsOpen(false)
      }
      setQuickAddValue('')
    } catch {
      setQuickAddError('Could not add this task. Try again.')
    } finally {
      setIsQuickAdding(false)
    }
  }

  const selectAndClose = (taskId: string | null) => {
    onSelectTask(taskId)
    setIsOpen(false)
  }

  return (
    <div className="relative min-w-0 w-full" ref={containerRef}>
      <Button
        aria-controls={listboxId}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        className="h-[52px] w-full justify-between rounded-xl border-surface-border bg-surface-panel/50 px-4 text-base disabled:text-ink-secondary hover:border-accent-primary/50 hover:bg-surface-panel sm:text-lg"
        disabled={disabled}
        onClick={() => setIsOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setIsOpen(true)
          }
        }}
        role="combobox"
        variant="outlined"
      >
        {isLoading ? (
          <span className="flex items-center gap-2 text-ink-secondary">
            <Spinner />
            Loading tasks...
          </span>
        ) : (
          <span className="flex min-w-0 items-center gap-3">
            <span className="sr-only">Active task </span>
            {selectedTaskId ? (
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: selectedTaskColor ?? DEFAULT_TASK_COLOR }}
              />
            ) : null}
            <span className="truncate">{selectedTaskName ?? 'Select or add a task'}</span>
          </span>
        )}
        <ChevronDown className="h-5 w-5 shrink-0" />
      </Button>

      {isOpen && !disabled ? (
        <div className="absolute z-20 mt-2 max-h-[min(20rem,55svh)] w-full overflow-y-auto rounded-xl border border-surface-border bg-surface-panel p-1.5 shadow-xl">
          {onQuickAddTask ? (
            <div className="mb-2 flex items-center gap-2 border-b border-surface-border px-2 pb-2">
              <Input
                aria-label="Quick add task"
                maxLength={200}
                error={quickAddError ?? undefined}
                className="h-10"
                onChange={(event) => setQuickAddValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  void submitQuickAdd()
                }}
                placeholder="Quick add task"
                value={quickAddValue}
              />

              <Button
                disabled={isQuickAdding || quickAddValue.trim().length === 0}
                onClick={() => {
                  void submitQuickAdd()
                }}
                size="sm"
                variant="filled"
              >
                {isQuickAdding ? 'Adding...' : 'Add'}
              </Button>
            </div>
          ) : null}

          <div aria-label="Choose a task" id={listboxId} role="listbox">
            {canClear && selectedTaskId && (
              <Button
                aria-selected={false}
                className="h-10 w-full justify-start px-3 text-sm"
                onClick={() => selectAndClose(null)}
                role="option"
                size="sm"
                variant="ghost"
              >
                Clear selection
              </Button>
            )}

            {groupedTasks.map((group) => (
              <div aria-label={group.label} className="mt-1" key={group.key} role="group">
                <p className="truncate px-3 py-1 text-[11px] uppercase tracking-[0.08em] text-ink-tertiary">
                  {group.label}
                </p>

                {group.tasks.map((task) => {
                  const dotColor = task.categories?.color ?? task.color ?? DEFAULT_TASK_COLOR

                  return (
                    <Button
                      aria-selected={selectedTaskId === task.id}
                      className={`flex h-10 w-full items-center justify-start gap-2 rounded-md px-3 py-2 text-left text-sm transition ${
                        selectedTaskId === task.id
                          ? 'bg-surface-hover text-ink-primary'
                          : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
                      }`}
                      key={task.id}
                      onClick={() => selectAndClose(task.id)}
                      role="option"
                      size="sm"
                      variant="ghost"
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: dotColor }}
                      />
                      <span className="truncate">{task.name}</span>
                    </Button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
