import { useEffect, useRef, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import type { TaskUpdate } from '@/features/tasks/hooks/useTasks'
import { getErrorMessage } from '@/lib/errorMessages'
import type { TaskWithCategory } from '@/types'
export function TaskDueDateModal({
  task,
  onClose,
  onUpdate,
}: {
  task: TaskWithCategory
  onClose: () => void
  onUpdate: (payload: TaskUpdate) => Promise<void> | void
}) {
  const [initialDueDate] = useState(task.due_date ?? '')
  const [due, setDue] = useState(initialDueDate)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dueInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    dueInputRef.current?.focus()
  }, [])
  return (
    <Modal isOpen onClose={onClose} title="Due date">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (due === initialDueDate) {
            onClose()
            return
          }
          if (pending) return
          setPending(true)
          setError(null)
          try {
            await onUpdate({ id: task.id, due_date: due || null })
            onClose()
          } catch (failure) {
            setError(getErrorMessage(failure, 'Unable to save the due date.'))
            setPending(false)
          }
        }}
      >
        <p className="[overflow-wrap:anywhere] text-base font-medium text-ink-primary">
          {task.name}
        </p>
        <div className="flex items-end gap-2">
          <Input
            className="h-11 min-w-0"
            ref={dueInputRef}
            disabled={pending}
            label="Due date (optional)"
            max="9999-12-31"
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
          {due ? (
            <Button
              className="h-11 shrink-0 px-2 text-ink-secondary"
              disabled={pending}
              onClick={() => setDue('')}
              variant="ghost"
            >
              Remove
            </Button>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-red-300">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="lg" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button size="lg" variant="filled" type="submit" loading={pending}>
            Save date
          </Button>
        </div>
      </form>
    </Modal>
  )
}
