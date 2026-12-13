import { TaskDueDateModal } from './TaskDueDateModal'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ChevronDown,
  FolderInput,
  GripVertical,
  MoreHorizontal,
  Palette,
  Pencil,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { DEFAULT_TASK_COLOR } from '@/features/tasks/constants'
import { SavedColorPicker } from '@/features/tasks/components/ColorPicker'
import {
  getVerticalDropPlacement,
  resolveDraggedId,
  TASK_DRAG_MIME,
} from '@/features/tasks/lib/dragReorder'
import {
  getDropInsertPosition,
  getStepMovePosition,
  setDragData,
  type DropPlacement,
} from '@/lib/ordering'
import { getErrorMessage } from '@/lib/errorMessages'
import { getMenuPosition } from '@/features/tasks/lib/menuPosition'
import { formatTaskDueDate } from '@/features/tasks/lib/dueDate'
import type { Category, TaskWithCategory } from '@/types'
import type { TaskUpdate } from '@/features/tasks/hooks/useTasks'

const menuAction =
  'h-11 w-full justify-start gap-3 rounded-lg px-3 text-left text-sm text-ink-secondary hover:bg-surface-hover hover:text-ink-primary disabled:bg-transparent disabled:opacity-50'

interface TaskItemProps {
  task: TaskWithCategory
  tasksInGroup: TaskWithCategory[]
  categories: Category[]
  onCompleteTask: (taskId: string) => Promise<void> | void
  onDeleteTask: (taskId: string) => Promise<void> | void
  onUpdateTask: (payload: TaskUpdate) => Promise<void> | void
  onMoveTask: (payload: { id: string; categoryId: string | null }) => Promise<void> | void
  onReorderTask: (payload: { id: string; newPosition: number }) => Promise<void> | void
}

export function TaskItem({
  task,
  tasksInGroup,
  categories,
  onCompleteTask,
  onDeleteTask,
  onUpdateTask,
  onMoveTask,
  onReorderTask,
}: TaskItemProps) {
  const accentColor = task.categories?.color ?? task.color ?? DEFAULT_TASK_COLOR
  const dueDate = task.due_date ? formatTaskDueDate(task.due_date) : null

  const [showDueDate, setShowDueDate] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [draftName, setDraftName] = useState(task.name)
  const [isCompleting, setIsCompleting] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [showMoveMenu, setShowMoveMenu] = useState(false)
  const [showColorPicker, setShowColorPicker] = useState(false)
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null)

  const [dropPlacement, setDropPlacement] = useState<DropPlacement | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuAnchorRef = useRef<HTMLDivElement>(null)
  const dragIntentTaskIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (!isMenuOpen) return

    const handleOutsideClick = (event: Event) => {
      const target = event.target instanceof Node ? event.target : null
      if (!menuRef.current?.contains(target) && !menuAnchorRef.current?.contains(target)) {
        setIsMenuOpen(false)
        setMenuPosition(null)
        setShowMoveMenu(false)
        setShowColorPicker(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        menuAnchorRef.current?.querySelector('button')?.focus()
        setIsMenuOpen(false)
        setMenuPosition(null)
        setShowMoveMenu(false)
        setShowColorPicker(false)
      }
    }

    document.addEventListener('pointerdown', handleOutsideClick)
    document.addEventListener('focusin', handleOutsideClick)
    window.addEventListener('resize', handleOutsideClick)
    window.addEventListener('scroll', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick)
      document.removeEventListener('focusin', handleOutsideClick)
      window.removeEventListener('resize', handleOutsideClick)
      window.removeEventListener('scroll', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [isMenuOpen])

  useLayoutEffect(() => {
    if (!isMenuOpen || !menuRef.current || !menuAnchorRef.current) return

    setMenuPosition(
      getMenuPosition(
        menuAnchorRef.current.getBoundingClientRect(),
        menuRef.current.getBoundingClientRect(),
        {
          top: 0,
          right: window.innerWidth,
          bottom: window.innerHeight,
          width: window.innerWidth,
          height: window.innerHeight,
        }
      )
    )
  }, [isMenuOpen, showMoveMenu, showColorPicker])

  const hasMenuPosition = !!menuPosition
  useEffect(() => {
    if (hasMenuPosition) menuRef.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [hasMenuPosition])

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [isEditing])

  const closeMenu = () => {
    setIsMenuOpen(false)
    setMenuPosition(null)
    setShowMoveMenu(false)
    setShowColorPicker(false)
  }

  const toggleMenu = () => {
    setMenuPosition(null)
    setIsMenuOpen((current) => !current)
    setShowMoveMenu(false)
    setShowColorPicker(false)
  }

  const applyEdit = async (action: () => Promise<void> | void) => {
    setActionError(null)
    try {
      await action()
      return true
    } catch (error) {
      setActionError(getErrorMessage(error, 'Unable to update this task.'))
      return false
    }
  }

  const setTaskReorderError = (error: unknown) => {
    setActionError(getErrorMessage(error, 'Unable to reorder task right now.'))
  }

  const handleSaveName = async () => {
    const trimmed = draftName.trim()
    if (!trimmed || trimmed === task.name) {
      setDraftName(task.name)
      setIsEditing(false)
      return
    }

    if (await applyEdit(() => onUpdateTask({ id: task.id, name: trimmed }))) setIsEditing(false)
  }

  const handleDrop = async (draggedTaskId: string, placement: DropPlacement) => {
    if (draggedTaskId === task.id) {
      setDropPlacement(null)
      return
    }

    if (!tasksInGroup.some((item) => item.id === draggedTaskId)) {
      setDropPlacement(null)
      return
    }

    const newPosition = getDropInsertPosition(tasksInGroup, draggedTaskId, task.id, placement)
    if (newPosition === null) {
      setDropPlacement(null)
      return
    }

    try {
      await onReorderTask({ id: draggedTaskId, newPosition })
      setActionError(null)
      setDropPlacement(null)
    } catch (error) {
      setTaskReorderError(error)
      setDropPlacement(null)
    }
  }

  const moveTaskByStep = async (direction: -1 | 1) => {
    const newPosition = getStepMovePosition(tasksInGroup, task.id, direction)
    if (newPosition === null) {
      return
    }

    try {
      await onReorderTask({ id: task.id, newPosition })
      setActionError(null)
    } catch (error) {
      setTaskReorderError(error)
    }
  }

  return (
    <div className="relative [content-visibility:auto] [contain-intrinsic-block-size:auto_64px]">
      {showDueDate ? (
        <TaskDueDateModal
          task={task}
          onClose={() => setShowDueDate(false)}
          onUpdate={onUpdateTask}
        />
      ) : null}
      {dropPlacement === 'before' ? (
        <span className="absolute top-0 left-0 right-0 h-0.5 bg-accent-primary" />
      ) : null}

      <div
        className={`bg-transparent motion-safe:transition-opacity duration-200 hover:bg-surface-hover/25 ${
          isCompleting || isDeleting ? 'pointer-events-none opacity-55' : 'opacity-100'
        }`}
        draggable={!isEditing}
        onDragEnd={() => {
          dragIntentTaskIdRef.current = null
          setDropPlacement(null)
        }}
        onDragLeave={(event) => {
          const nextTarget = event.relatedTarget
          if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
            setDropPlacement(null)
          }
        }}
        onDragOver={(event) => {
          event.preventDefault()

          const draggedId = resolveDraggedId(event, TASK_DRAG_MIME, null)
          if (draggedId === task.id) {
            setDropPlacement(null)
            return
          }

          if (draggedId && !tasksInGroup.some((item) => item.id === draggedId)) {
            setDropPlacement(null)
            return
          }

          const placement = getVerticalDropPlacement(event)
          setDropPlacement(placement)
        }}
        onDragStart={(event) => {
          if (dragIntentTaskIdRef.current !== task.id) {
            event.preventDefault()
            return
          }

          setDragData(event.dataTransfer, TASK_DRAG_MIME, task.id)
        }}
        onDrop={(event) => {
          event.preventDefault()
          const draggedId = resolveDraggedId(event, TASK_DRAG_MIME, null)
          if (!draggedId) {
            setDropPlacement(null)
            return
          }

          const fallbackPlacement: DropPlacement = getVerticalDropPlacement(event)
          void handleDrop(draggedId, dropPlacement ?? fallbackPlacement)
        }}
      >
        <div className="flex items-center gap-0.5 py-2 sm:gap-1 sm:px-1 sm:py-2.5">
          <Button
            aria-label={`Reorder ${task.name}`}
            className="h-11 w-7 shrink-0 cursor-grab p-0 text-ink-tertiary/70 hover:text-ink-secondary"
            onClick={toggleMenu}
            onPointerCancel={() => {
              dragIntentTaskIdRef.current = null
            }}
            onPointerDown={() => {
              dragIntentTaskIdRef.current = task.id
            }}
            onPointerUp={() => {
              dragIntentTaskIdRef.current = null
            }}
            size="icon"
            variant="ghost"
          >
            <GripVertical className="h-4 w-4" />
          </Button>

          <Button
            aria-label={`Complete ${task.name}`}
            className="group h-11 w-11 shrink-0 rounded-full hover:bg-transparent"
            disabled={isCompleting || isDeleting}
            onClick={async () => {
              setIsCompleting(true)
              if (!(await applyEdit(() => onCompleteTask(task.id)))) setIsCompleting(false)
            }}
            size="icon"
            variant="ghost"
          >
            <span
              className="grid h-[21px] w-[21px] place-items-center rounded-full border-[1.5px] group-hover:bg-surface-hover"
              style={{ borderColor: accentColor }}
            >
              <Check
                className={`h-3.5 w-3.5 text-ink-primary ${isCompleting ? '' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}`}
              />
            </span>
          </Button>

          <div className="flex min-w-0 flex-1 flex-col items-start lg:flex-row lg:items-center lg:gap-3">
            {isEditing ? (
              <Input
                aria-label={`Rename ${task.name}`}
                className="h-11 w-full px-2 text-base"
                maxLength={200}
                onBlur={() => {
                  void handleSaveName()
                }}
                onChange={(event) => setDraftName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    event.currentTarget.blur()
                  }

                  if (event.key === 'Escape') {
                    event.preventDefault()
                    setDraftName(task.name)
                    setIsEditing(false)
                  }
                }}
                ref={inputRef}
                value={draftName}
              />
            ) : (
              <Button
                className={`h-auto min-h-8 min-w-0 w-full justify-start p-0 text-left text-base font-normal leading-snug hover:bg-transparent [overflow-wrap:anywhere] ${isCompleting ? 'text-ink-secondary line-through' : 'text-ink-primary'}`}
                title="Edit name"
                onClick={() => {
                  setIsEditing(true)
                  setDraftName(task.name)
                }}
                size="sm"
                variant="ghost"
              >
                {task.name}
              </Button>
            )}
            {dueDate ? (
              <Button
                aria-label={`${dueDate.label} for ${task.name}. Change due date`}
                className={`h-auto min-h-8 max-w-full shrink-0 justify-start gap-1.5 px-0 py-1 text-left text-[13px] font-normal lg:min-h-10 lg:px-2 ${dueDate.isOverdue ? 'text-red-300' : dueDate.isToday ? 'text-amber-200' : 'text-ink-tertiary'}`}
                onClick={() => {
                  setShowDueDate(true)
                }}
                size="sm"
                title={dueDate.fullDate}
                variant="ghost"
              >
                <CalendarDays aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <time dateTime={task.due_date!}>{dueDate.label}</time>
              </Button>
            ) : null}
          </div>

          <div className="relative" ref={menuAnchorRef}>
            <Button
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
              aria-label={`Task options for ${task.name}`}
              className="h-11 w-11 p-0 text-ink-tertiary hover:text-ink-primary"
              onClick={toggleMenu}
              size="icon"
              variant="ghost"
            >
              <MoreHorizontal className="h-5 w-5" />
            </Button>

            {isMenuOpen
              ? createPortal(
                  <div
                    aria-label={`${task.name} options`}
                    className="fixed z-50 max-h-[calc(100dvh-1rem)] w-60 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-xl border border-surface-border bg-surface-panel p-1.5 shadow-xl"
                    ref={menuRef}
                    role="menu"
                    style={menuPosition ? menuPosition : { visibility: 'hidden' }}
                  >
                    <Button
                      className={menuAction}
                      onClick={() => {
                        setIsEditing(true)
                        setDraftName(task.name)
                        closeMenu()
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      <Pencil className="h-4 w-4" /> Edit name
                    </Button>

                    <Button
                      className={menuAction}
                      onClick={() => {
                        closeMenu()
                        setShowDueDate(true)
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      <CalendarDays className="h-4 w-4" />{' '}
                      {task.due_date ? 'Change due date' : 'Set due date'}
                    </Button>

                    <Button
                      className={menuAction}
                      disabled={getStepMovePosition(tasksInGroup, task.id, -1) === null}
                      onClick={() => {
                        void moveTaskByStep(-1)
                        closeMenu()
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      <ArrowUp className="h-4 w-4" /> Move up
                    </Button>

                    <Button
                      className={menuAction}
                      disabled={getStepMovePosition(tasksInGroup, task.id, 1) === null}
                      onClick={() => {
                        void moveTaskByStep(1)
                        closeMenu()
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      <ArrowDown className="h-4 w-4" /> Move down
                    </Button>

                    <Button
                      className={menuAction}
                      aria-expanded={showMoveMenu}
                      onClick={() => {
                        setShowMoveMenu((current) => !current)
                        setShowColorPicker(false)
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      <FolderInput className="h-4 w-4" /> Move to category{' '}
                      <ChevronDown className="ml-auto h-4 w-4" />
                    </Button>

                    {showMoveMenu ? (
                      <div className="mt-1 space-y-1 border-t border-surface-border pt-1">
                        <Button
                          className={menuAction}
                          onClick={() => {
                            void applyEdit(() => onMoveTask({ id: task.id, categoryId: null }))
                            closeMenu()
                          }}
                          size="sm"
                          variant="ghost"
                        >
                          Remove from category
                        </Button>

                        {categories.map((category) => (
                          <Button
                            className={menuAction}
                            key={category.id}
                            onClick={() => {
                              void applyEdit(() =>
                                onMoveTask({ id: task.id, categoryId: category.id })
                              )
                              closeMenu()
                            }}
                            size="sm"
                            variant="ghost"
                          >
                            <span
                              className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: category.color }}
                            />
                            <span className="truncate">{category.name}</span>
                          </Button>
                        ))}
                      </div>
                    ) : null}

                    {task.category_id === null ? (
                      <Button
                        className={menuAction}
                        aria-expanded={showColorPicker}
                        onClick={() => {
                          setShowColorPicker((current) => !current)
                          setShowMoveMenu(false)
                        }}
                        size="sm"
                        variant="ghost"
                      >
                        <Palette className="h-4 w-4" /> Change color{' '}
                        <ChevronDown className="ml-auto h-4 w-4" />
                      </Button>
                    ) : null}

                    {showColorPicker && task.category_id === null ? (
                      <div className="px-3 py-2">
                        <SavedColorPicker
                          key={task.color}
                          onChange={(color) => {
                            void applyEdit(() => onUpdateTask({ id: task.id, color }))
                            closeMenu()
                          }}
                          value={task.color ?? DEFAULT_TASK_COLOR}
                        />
                      </div>
                    ) : null}
                    <Button
                      className={`${menuAction} text-red-300 hover:text-red-200`}
                      onClick={async () => {
                        const confirmed = window.confirm(
                          `Move ${task.name} to Trash? Its session history will be preserved.`
                        )
                        if (!confirmed) return

                        closeMenu()
                        setIsDeleting(true)
                        if (!(await applyEdit(() => onDeleteTask(task.id)))) setIsDeleting(false)
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </Button>
                  </div>,
                  document.body
                )
              : null}
          </div>
        </div>
      </div>

      {dropPlacement === 'after' ? (
        <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent-primary" />
      ) : null}

      {actionError ? (
        <p className="mt-2 text-xs text-red-300" role="alert">
          {actionError}
        </p>
      ) : null}
    </div>
  )
}
