import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { midnightInZone, shiftDateKey } from '@/lib/timezone'
import { ManualSessionModal } from '@/features/sessions/components/ManualSessionModal'
import { Trash } from '@/features/tasks/components/Trash'
import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Download, Search } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import {
  SessionEditModal,
  type SessionEditValues,
} from '@/features/sessions/components/SessionEditModal'
import { SessionLog } from '@/features/sessions/components/SessionLog'
import { useSessionMutations } from '@/features/sessions/hooks/useSessionMutations'
import {
  createSessionExportPayload,
  downloadSessionExportFile,
  type SessionExportFormat,
} from '@/features/sessions/lib/sessionExport'
import { useHistorySessions } from '@/features/history/hooks/useHistorySessions'
import { useCategories } from '@/features/tasks/hooks/useCategories'
import { useTasks } from '@/features/tasks/hooks/useTasks'
import { getRangeDatesForAnchor } from '@/lib/dateRange'
import { workSecondsInDateRange } from '@/lib/sessionTime'
import { getErrorMessage } from '@/lib/errorMessages'
import { formatDuration } from '@/lib/formatting'
import { snapshotSession } from '@/lib/sessionSnapshot'
import type { SessionWithTask, TimeRange } from '@/types'

type HistoryRange = TimeRange | 'all-time' | 'custom'

interface HistoryWindow {
  from: Date | null
  to: Date | null
}

const HISTORY_RANGE_OPTIONS: Array<{ label: string; value: HistoryRange }> = [
  { label: 'Day', value: 'day' },
  { label: 'Week', value: 'week' },
  { label: 'Month', value: 'month' },
  { label: 'Year', value: 'year' },
  { label: 'All time', value: 'all-time' },
  { label: 'Custom', value: 'custom' },
]

function toDateInputValue(date: Date) {
  return date.toLocaleDateString('en-CA')
}

function toParsedDate(value: string) {
  const parsed = new Date(`${value}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }

  return parsed
}

function getHistoryWindow(
  range: HistoryRange,
  customFrom: string,
  customTo: string,
  timezone: string
): HistoryWindow | null {
  if (range === 'all-time') {
    return { from: null, to: null }
  }

  if (range === 'custom') {
    if (!customFrom || !customTo) return null

    const parsedFrom = toParsedDate(customFrom)
    const parsedTo = toParsedDate(customTo)
    if (!parsedFrom || !parsedTo || parsedFrom.getTime() > parsedTo.getTime()) {
      return null
    }

    return {
      from: midnightInZone(customFrom, timezone),
      to: midnightInZone(shiftDateKey(customTo, 1), timezone),
    }
  }

  return getRangeDatesForAnchor(range, new Date(), timezone)
}

function isWithinWindow(value: string | null | undefined, from: Date | null, to: Date | null) {
  if (!value) {
    return false
  }

  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return false
  }

  const time = parsed.getTime()

  if (from && time < from.getTime()) {
    return false
  }

  if (to && time >= to.getTime()) {
    return false
  }

  return true
}

interface ArchivedItemsSectionProps<T extends { id: string }> {
  title: string
  emptyMessage: string
  items: T[]
  isExpanded: boolean
  onToggle: () => void
  onRestore: (id: string) => Promise<void> | void
  onDelete: (id: string) => Promise<void> | void
  renderItem: (item: T) => ReactNode
  deleteConfirmation: (item: T) => string
}

function ArchivedItemsSection<T extends { id: string }>({
  title,
  emptyMessage,
  items,
  isExpanded,
  onToggle,
  onRestore,
  onDelete,
  renderItem,
  deleteConfirmation,
}: ArchivedItemsSectionProps<T>) {
  return (
    <section className="border-y border-surface-border">
      <Button
        aria-expanded={isExpanded}
        className="h-14 w-full justify-between rounded-none px-5 text-sm"
        onClick={onToggle}
        size="sm"
        variant="ghost"
      >
        <span>
          {title} ({items.length})
        </span>
        {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
      </Button>

      {isExpanded ? (
        items.length === 0 ? (
          <p className="border-t border-surface-border-subtle px-5 py-4 text-sm text-ink-tertiary">
            {emptyMessage}
          </p>
        ) : (
          <div className="divide-y divide-surface-border-subtle border-t border-surface-border-subtle px-5">
            {items.map((item) => (
              <div className="flex items-center justify-between gap-2 py-3" key={item.id}>
                {renderItem(item)}
                <div className="flex items-center gap-2">
                  <Button onClick={() => void onRestore(item.id)} size="sm" variant="ghost">
                    Restore
                  </Button>
                  <Button
                    className="text-red-300 hover:text-red-200"
                    onClick={() => {
                      if (window.confirm(deleteConfirmation(item))) void onDelete(item.id)
                    }}
                    size="sm"
                    variant="ghost"
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}
    </section>
  )
}

export function HistoryPage() {
  const timezone = useTimerSettingsStore((s) => s.timezone)
  const [manualOpen, setManualOpen] = useState(false)
  const now = useMemo(() => new Date(), [])
  const [range, setRange] = useState<HistoryRange>('month')
  const [customFrom, setCustomFrom] = useState(
    toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1))
  )
  const [customTo, setCustomTo] = useState(toDateInputValue(now))
  const [showArchivedCategories, setShowArchivedCategories] = useState(false)
  const [showCompletedTasks, setShowCompletedTasks] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [activeExportFormat, setActiveExportFormat] = useState<SessionExportFormat | null>(null)
  const [sessionSearch, setSessionSearch] = useState('')
  const [editingSession, setEditingSession] = useState<SessionWithTask | null>(null)
  const [lastDeletedSession, setLastDeletedSession] = useState<SessionWithTask | null>(null)

  const {
    archivedCategories,
    isLoading: categoriesLoading,
    error: categoriesError,
    updateCategory,
    deleteCategory,
  } = useCategories()

  const {
    activeTasks,
    completedTasks,
    isLoading: tasksLoading,
    error: tasksError,
    updateTask,
    deleteTask,
  } = useTasks('all')
  const { updateSession, softDeleteSession, restoreSession } = useSessionMutations()
  const sessionTasks = useMemo(
    () => [...activeTasks, ...completedTasks],
    [activeTasks, completedTasks]
  )

  const historyWindow = useMemo(
    () => getHistoryWindow(range, customFrom, customTo, timezone),
    [range, customFrom, customTo, timezone]
  )
  const isHistoryWindowValid = historyWindow !== null
  const isAllTimeRange = range === 'all-time'

  const {
    sessions,
    isLoading: sessionsLoading,
    error: sessionsError,
  } = useHistorySessions({
    from: historyWindow?.from ?? null,
    to: historyWindow?.to ?? null,
    enabled: isHistoryWindowValid,
  })

  const filteredArchivedCategories = useMemo(() => {
    if (!historyWindow) return []

    return archivedCategories.filter((category) =>
      isWithinWindow(category.archived_at, historyWindow.from, historyWindow.to)
    )
  }, [archivedCategories, historyWindow])

  const filteredCompletedTasks = useMemo(() => {
    if (!historyWindow) return []

    return completedTasks.filter((task) =>
      isWithinWindow(task.completed_at, historyWindow.from, historyWindow.to)
    )
  }, [completedTasks, historyWindow])

  const filteredSessions = useMemo(() => {
    const search = sessionSearch.trim().toLocaleLowerCase()
    if (!search) return sessions

    return sessions.filter((session) => {
      const snapshot = snapshotSession(session)
      const values = [
        snapshot.taskNameSnapshot,
        snapshot.categoryNameSnapshot ?? 'Uncategorized',
        session.notes,
        new Date(session.started_at).toLocaleDateString(),
      ]

      return values.some((value) => value?.toLocaleLowerCase().includes(search))
    })
  }, [sessionSearch, sessions])
  const historyFocusSeconds = useMemo(
    () =>
      sessions.reduce(
        (sum, session) =>
          sum +
          workSecondsInDateRange(session, historyWindow?.from ?? null, historyWindow?.to ?? null),
        0
      ),
    [sessions, historyWindow]
  )

  const handleExport = async (format: SessionExportFormat) => {
    setActiveExportFormat(format)
    setExportError(null)

    try {
      const exportScope = isAllTimeRange ? 'history' : 'range'

      const payload = createSessionExportPayload({
        sessions,
        scope: exportScope,
        format,
        range,
        from: exportScope === 'range' ? (historyWindow?.from ?? undefined) : undefined,
        to: exportScope === 'range' ? (historyWindow?.to ?? undefined) : undefined,
      })

      downloadSessionExportFile(payload)
    } catch (error) {
      setExportError(getErrorMessage(error, 'Unable to export sessions right now.'))
    } finally {
      setActiveExportFormat(null)
    }
  }

  const handleSaveSessionEdit = async (values: SessionEditValues) => {
    if (!editingSession) return

    const changes = {
      ...(values.taskChanged ? { taskId: values.taskId } : {}),
      ...(values.workSeconds !== editingSession.work_seconds
        ? { workSeconds: values.workSeconds }
        : {}),
      ...(values.breakSeconds !== editingSession.break_seconds
        ? { breakSeconds: values.breakSeconds }
        : {}),
      ...(values.startedAt !== editingSession.started_at ? { startedAt: values.startedAt } : {}),
      ...(values.endedAt !== editingSession.ended_at ? { endedAt: values.endedAt } : {}),
      ...(values.notes !== editingSession.notes ? { notes: values.notes } : {}),
    }
    if (Object.keys(changes).length) await updateSession.mutateAsync({ id: values.id, ...changes })
    setEditingSession(null)
  }

  const handleDeleteSession = (session: SessionWithTask) => {
    void softDeleteSession
      .mutateAsync(session.id)
      .then(() => setLastDeletedSession(session))
      .catch(() => undefined)
  }

  const handleUndoSessionDelete = () => {
    if (!lastDeletedSession) return

    void restoreSession
      .mutateAsync(lastDeletedSession.id)
      .then(() => setLastDeletedSession(null))
      .catch(() => undefined)
  }

  const isLoading = categoriesLoading || tasksLoading

  const loadError = categoriesError ?? tasksError

  const mutationError =
    updateSession.error ??
    softDeleteSession.error ??
    restoreSession.error ??
    updateCategory.error ??
    deleteCategory.error ??
    updateTask.error ??
    deleteTask.error

  if (isLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (loadError) {
    return (
      <section className="rounded-xl bg-surface-panel p-6">
        <p className="text-sm text-red-300">
          {getErrorMessage(loadError, 'Unable to load history right now.')}
        </p>
      </section>
    )
  }

  return (
    <section className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-surface-border pb-5">
        <h1 className="text-4xl font-semibold tracking-[-0.045em]">History</h1>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setManualOpen(true)}>
            Add session
          </Button>
          {(['csv', 'json'] as const).map((format) => (
            <Button
              disabled={!isHistoryWindowValid || sessionsLoading}
              key={format}
              loading={activeExportFormat === format}
              onClick={() => void handleExport(format)}
              size="sm"
              variant={format === 'csv' ? 'filled' : 'outlined'}
            >
              <Download className="h-4 w-4" />
              {format.toUpperCase()}
            </Button>
          ))}
        </div>
      </header>

      <section className="border-b border-surface-border pb-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-3 gap-x-2 sm:inline-flex">
            {HISTORY_RANGE_OPTIONS.map((option) => (
              <Button
                className={`min-w-0 rounded-none border-b-2 px-2 sm:min-w-[72px] ${
                  range === option.value
                    ? 'border-b-accent-primary text-ink-primary'
                    : 'border-b-transparent'
                }`}
                key={option.value}
                onClick={() => setRange(option.value)}
                size="sm"
                variant="ghost"
              >
                {option.label}
              </Button>
            ))}
          </div>

          <label className="relative block w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" />
            <Input
              aria-label="Search sessions"
              className="pl-9"
              onChange={(event) => setSessionSearch(event.target.value)}
              placeholder="Search sessions"
              type="search"
              value={sessionSearch}
            />
          </label>
        </div>

        {range === 'custom' ? (
          <div className="mt-4 grid gap-3 border-t border-surface-border-subtle pt-4 sm:grid-cols-2">
            <Input
              label="From"
              max={customTo || undefined}
              onChange={(event) => setCustomFrom(event.target.value)}
              type="date"
              value={customFrom}
            />
            <Input
              label="To"
              min={customFrom || undefined}
              onChange={(event) => setCustomTo(event.target.value)}
              type="date"
              value={customTo}
            />
          </div>
        ) : null}

        {!isHistoryWindowValid ? (
          <p className="mt-2 text-sm text-red-300">Pick a valid custom start/end date range.</p>
        ) : null}
      </section>

      <section className="grid grid-cols-3 divide-x divide-surface-border border-y border-surface-border">
        <article className="min-w-0 px-2 py-4 sm:px-5">
          <p className="text-xl font-medium leading-none tabular-nums tracking-tight sm:text-[30px]">
            {sessions.length}
          </p>
          <p className="mt-3 text-[11px] font-medium uppercase tracking-[0.04em] sm:text-xs text-ink-tertiary">
            Sessions
          </p>
        </article>

        <article className="min-w-0 px-2 py-4 sm:px-5">
          <p className="text-xl font-medium leading-none tabular-nums tracking-tight sm:text-[30px]">
            {formatDuration(historyFocusSeconds)}
          </p>
          <p className="mt-3 text-[11px] font-medium uppercase tracking-[0.04em] sm:text-xs text-ink-tertiary">
            Focus time
          </p>
        </article>

        <article className="min-w-0 px-2 py-4 sm:px-5">
          <p className="text-xl font-medium leading-none tabular-nums tracking-tight sm:text-[30px]">
            {filteredCompletedTasks.length}
          </p>
          <p className="mt-3 text-[11px] font-medium uppercase tracking-[0.04em] sm:text-xs text-ink-tertiary">
            Tasks completed
          </p>
        </article>
      </section>

      <section className="border-y border-surface-border">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border px-5 py-4">
          <h2 className="text-lg font-medium text-ink-primary">Session log</h2>
          {sessionSearch.trim() ? (
            <p className="text-xs text-ink-tertiary" role="status">
              {filteredSessions.length} matching{' '}
              {filteredSessions.length === 1 ? 'session' : 'sessions'}
            </p>
          ) : null}
        </div>

        {lastDeletedSession ? (
          <div
            className="flex items-center justify-end gap-2 border-b border-surface-border-subtle px-5 py-3"
            role="status"
          >
            <p className="text-xs text-ink-secondary">Session deleted.</p>
            <Button
              loading={restoreSession.isPending}
              onClick={handleUndoSessionDelete}
              size="sm"
              variant="outlined"
            >
              Undo
            </Button>
          </div>
        ) : null}

        {sessionsLoading ? (
          <div className="flex items-center gap-2 p-5 text-sm text-ink-secondary">
            <Spinner />
            Loading sessions...
          </div>
        ) : sessionsError ? (
          <p className="p-5 text-sm text-red-300" role="alert">
            {getErrorMessage(sessionsError, 'Unable to load sessions right now.')}
          </p>
        ) : (
          <div className="px-2 pb-2 pt-4 sm:px-4">
            <SessionLog
              deletingSessionId={softDeleteSession.isPending ? softDeleteSession.variables : null}
              focusRange={historyWindow ?? undefined}
              onDelete={handleDeleteSession}
              onEdit={setEditingSession}
              sessions={filteredSessions}
            />
          </div>
        )}
      </section>

      {exportError ? <p className="text-sm text-red-300">{exportError}</p> : null}

      <ArchivedItemsSection
        deleteConfirmation={(category) =>
          `Move ${category.name} and its tasks to Trash? You can restore them later.`
        }
        emptyMessage="No archived categories."
        items={filteredArchivedCategories}
        isExpanded={showArchivedCategories}
        onDelete={(id) => deleteCategory.mutateAsync(id)}
        onRestore={(id) => updateCategory.mutateAsync({ id, archivedAt: null })}
        onToggle={() => setShowArchivedCategories((current) => !current)}
        renderItem={(category) => (
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: category.color }}
            />
            <span className="truncate text-sm text-ink-primary">{category.name}</span>
          </div>
        )}
        title="Archived categories"
      />

      <ArchivedItemsSection
        deleteConfirmation={(task) =>
          `Move ${task.name} to Trash? Its session history will be preserved.`
        }
        emptyMessage="No completed tasks."
        items={filteredCompletedTasks}
        isExpanded={showCompletedTasks}
        onDelete={(id) => deleteTask.mutateAsync(id)}
        onRestore={(id) => updateTask.mutateAsync({ id, completedAt: null })}
        onToggle={() => setShowCompletedTasks((current) => !current)}
        renderItem={(task) => (
          <div className="min-w-0">
            <p className="truncate text-sm text-ink-primary">{task.name}</p>
            <p className="text-xs text-ink-tertiary">{task.categories?.name ?? 'Uncategorized'}</p>
          </div>
        )}
        title="Completed tasks"
      />

      {mutationError ? (
        <p className="text-sm text-red-300" role="alert">
          {getErrorMessage(mutationError, 'Unable to update history right now.')}
        </p>
      ) : null}

      <SessionEditModal
        error={
          updateSession.error
            ? getErrorMessage(updateSession.error, 'Unable to update session right now.')
            : null
        }
        isOpen={!!editingSession}
        isSaving={updateSession.isPending}
        onClose={() => setEditingSession(null)}
        onSave={handleSaveSessionEdit}
        session={editingSession}
        tasks={sessionTasks}
      />
      {manualOpen ? (
        <ManualSessionModal tasks={sessionTasks} onClose={() => setManualOpen(false)} />
      ) : null}
      <Trash />
    </section>
  )
}
