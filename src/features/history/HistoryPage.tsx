import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { dateKeyInZone, midnightInZone, shiftDateKey } from '@/lib/timezone'
import { ManualSessionModal } from '@/features/sessions/components/ManualSessionModal'
import { Trash } from '@/features/tasks/components/Trash'
import { useMemo, useState, type ReactNode } from 'react'
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Download,
  Plus,
  Search,
  SquareCheck,
} from 'lucide-react'
import { ActionMenu } from '@/components/ui/ActionMenu'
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
  icon: ReactNode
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
  icon,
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
    <section className="rounded-xl border border-surface-border-subtle bg-surface-panel/40">
      <Button
        aria-expanded={isExpanded}
        className="h-14 w-full justify-start gap-3 rounded-xl px-4 text-sm sm:text-base"
        onClick={onToggle}
        size="sm"
        variant="ghost"
      >
        {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        {icon}
        {title} ({items.length})
      </Button>

      {isExpanded ? (
        items.length === 0 ? (
          <p className="border-t border-surface-border-subtle px-5 py-4 text-sm text-ink-tertiary">
            {emptyMessage}
          </p>
        ) : (
          <div className="divide-y divide-surface-border-subtle border-t border-surface-border-subtle px-5">
            {items.map((item) => (
              <div
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                key={item.id}
              >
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
  const [today] = useState(() => dateKeyInZone(new Date(), timezone))
  const [range, setRange] = useState<HistoryRange>('month')
  const [customFrom, setCustomFrom] = useState(today.slice(0, 7) + '-01')
  const [customTo, setCustomTo] = useState(today)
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
  const needsTasks = manualOpen || !!editingSession
  const sessionTasks = useMemo(
    () => (needsTasks ? [...activeTasks, ...completedTasks] : []),
    [needsTasks, activeTasks, completedTasks]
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

  const search = sessionSearch.trim().toLocaleLowerCase()
  const searching = search.length > 0
  // Only retain the search index while filtering. Keep fields separate across matches.
  const searchIndex = useMemo(() => {
    if (!searching) return null
    const date = new Intl.DateTimeFormat(undefined, { timeZone: timezone })
    return sessions.map((session) => {
      const snapshot = snapshotSession(session)
      return [
        snapshot.taskNameSnapshot ?? '',
        snapshot.categoryNameSnapshot ?? 'Uncategorized',
        session.notes ?? '',
        date.format(Date.parse(session.started_at)),
      ]
        .join('\u0000')
        .toLocaleLowerCase()
    })
  }, [searching, sessions, timezone])
  const filteredSessions = useMemo(
    () => (searchIndex ? sessions.filter((_, i) => searchIndex[i].includes(search)) : sessions),
    [searchIndex, search, sessions]
  )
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

  const handleSaveSessionEdit = (values: SessionEditValues) => {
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
    if (!Object.keys(changes).length) {
      setEditingSession(null)
      return
    }
    updateSession.mutate(
      { id: values.id, ...changes },
      {
        onSuccess: () =>
          setEditingSession((current) => (current?.id === values.id ? null : current)),
      }
    )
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
    <section className="space-y-6 sm:space-y-7">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">History</h1>
        <div className="flex items-center gap-2">
          <ActionMenu
            align="left"
            trigger={{
              disabled:
                !isHistoryWindowValid ||
                sessionsLoading ||
                !!sessionsError ||
                sessions.length === 0,
              loading: !!activeExportFormat,
              'aria-label': 'Export sessions',
              title: 'Export all sessions in this range',
              className: 'px-3',
              children: (
                <>
                  <Download className="h-4 w-4" />
                  <span className="hidden sm:inline">Export</span>
                  <ChevronDown className="hidden h-4 w-4 sm:block" />
                </>
              ),
            }}
          >
            {(['csv', 'json'] as const).map((format) => (
              <Button
                className="w-full justify-start"
                key={format}
                onClick={() => void handleExport(format)}
                variant="ghost"
              >
                Export {format.toUpperCase()}
              </Button>
            ))}
          </ActionMenu>
          <Button variant="filled" className="px-3 sm:px-4" onClick={() => setManualOpen(true)}>
            <Plus className="h-4 w-4" />
            Add session
          </Button>
        </div>
      </header>

      <section>
        <div
          className="period-switch hidden sm:inline-flex"
          role="group"
          aria-label="History range"
        >
          {HISTORY_RANGE_OPTIONS.map((option) => (
            <button
              className="period-option px-3 lg:px-5"
              key={option.value}
              type="button"
              aria-pressed={range === option.value}
              onClick={() => setRange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <select
          className="form-control sm:hidden"
          aria-label="History range"
          value={range}
          onChange={(event) => setRange(event.target.value as HistoryRange)}
        >
          {HISTORY_RANGE_OPTIONS.map((option) => (
            <option value={option.value} key={option.value}>
              {option.label}
            </option>
          ))}
        </select>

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
          <p className="mt-2 text-sm text-red-300">
            Choose a start date on or before the end date.
          </p>
        ) : null}
      </section>

      <dl className="summary-strip grid grid-cols-[1fr_1.25fr_1fr] divide-x divide-surface-border-subtle py-4 sm:grid-cols-3 sm:py-5">
        {[
          ['Sessions', sessions.length],
          ['Focus time', formatDuration(historyFocusSeconds)],
          ['Tasks completed', filteredCompletedTasks.length],
        ].map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col justify-between px-2.5 sm:px-5 xl:px-7">
            <dt className="summary-label">
              {label === 'Tasks completed' ? (
                <>
                  <span className="sm:hidden">Tasks done</span>
                  <span className="hidden sm:inline">Tasks completed</span>
                </>
              ) : (
                label
              )}
            </dt>
            <dd className="summary-value max-sm:text-lg">
              {!isHistoryWindowValid ||
              (label !== 'Tasks completed' && (sessionsLoading || sessionsError))
                ? '—'
                : value}
            </dd>
          </div>
        ))}
      </dl>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title">Session log</h2>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" />
            <Input
              aria-label="Search sessions"
              className="h-10 bg-surface-panel/40 pl-9"
              onChange={(event) => setSessionSearch(event.target.value)}
              placeholder="Search sessions"
              type="search"
              value={sessionSearch}
            />
          </div>
        </div>
        {searching && filteredSessions.length > 0 ? (
          <p className="text-sm text-ink-secondary" role="status">
            {filteredSessions.length} matching{' '}
            {filteredSessions.length === 1 ? 'session' : 'sessions'}
          </p>
        ) : null}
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

        {!isHistoryWindowValid ? null : sessionsLoading ? (
          <div className="flex items-center gap-2 p-5 text-sm text-ink-secondary">
            <Spinner />
            Loading sessions...
          </div>
        ) : sessionsError ? (
          <p className="p-5 text-sm text-red-300" role="alert">
            {getErrorMessage(sessionsError, 'Unable to load sessions right now.')}
          </p>
        ) : (
          <div>
            <SessionLog
              key={JSON.stringify([range, customFrom, customTo, sessionSearch])}
              emptyMessage={searching ? 'No sessions match your search.' : undefined}
              deletingSessionId={softDeleteSession.isPending ? softDeleteSession.variables : null}
              focusRange={historyWindow ?? undefined}
              onDelete={handleDeleteSession}
              onEdit={(session) => {
                updateSession.reset()
                setEditingSession(session)
              }}
              sessions={filteredSessions}
            />
          </div>
        )}
      </section>

      {exportError ? <p className="text-sm text-red-300">{exportError}</p> : null}

      <div className="space-y-3">
        <ArchivedItemsSection
          icon={<SquareCheck className="h-[18px] w-[18px]" />}
          deleteConfirmation={(task) =>
            `Move ${task.name} to Trash? Its session history will be preserved.`
          }
          emptyMessage="No completed tasks."
          items={filteredCompletedTasks}
          isExpanded={showCompletedTasks}
          onDelete={(id) => deleteTask.mutate(id)}
          onRestore={(id) => updateTask.mutate({ id, completedAt: null })}
          onToggle={() => setShowCompletedTasks((current) => !current)}
          renderItem={(task) => (
            <div className="min-w-0">
              <p className="truncate text-sm text-ink-primary">{task.name}</p>
              <p className="truncate text-xs text-ink-tertiary">
                {task.categories?.name ?? 'Uncategorized'}
              </p>
            </div>
          )}
          title="Completed tasks"
        />

        <ArchivedItemsSection
          icon={<Archive className="h-[18px] w-[18px]" />}
          deleteConfirmation={(category) =>
            `Move ${category.name} and its tasks to Trash? You can restore them later.`
          }
          emptyMessage="No archived categories."
          items={filteredArchivedCategories}
          isExpanded={showArchivedCategories}
          onDelete={(id) => deleteCategory.mutate(id)}
          onRestore={(id) => updateCategory.mutate({ id, archivedAt: null })}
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

        <Trash />
      </div>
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
    </section>
  )
}
