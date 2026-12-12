import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { useMemo, useState } from 'react'
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { Button } from '@/components/ui/Button'
import { formatDuration } from '@/lib/formatting'
import { snapshotSession } from '@/lib/sessionSnapshot'
import { workSecondsInDateRange } from '@/lib/sessionTime'
import type { SessionWithTask } from '@/types'

interface SessionLogProps {
  sessions: SessionWithTask[]
  onEdit?: (session: SessionWithTask) => void
  onDelete?: (session: SessionWithTask) => void
  deletingSessionId?: string | null
  emptyMessage?: string
  pageSize?: number
  focusRange?: { from: Date | null; to: Date | null }
}

function getDisplayStart(session: SessionWithTask, from?: Date | null) {
  return from && new Date(session.started_at) < from ? from.toISOString() : session.started_at
}

export function SessionLog({
  sessions,
  onEdit,
  onDelete,
  deletingSessionId = null,
  emptyMessage = 'No sessions in this range yet.',
  pageSize = 12,
  focusRange,
}: SessionLogProps) {
  const timezone = useTimerSettingsStore((s) => s.timezone)
  const { date, time } = useMemo(
    () => ({
      date: new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      time: new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: 'numeric',
        minute: '2-digit',
      }),
    }),
    [timezone]
  )
  const [page, setPage] = useState(1)

  const sortedSessions = useMemo(
    () => [...sessions].sort((a, b) => b.started_at.localeCompare(a.started_at)),
    [sessions]
  )

  const totalPages = Math.max(1, Math.ceil(sortedSessions.length / pageSize))
  const activePage = Math.min(page, totalPages)

  if (sortedSessions.length === 0) {
    return (
      <p
        aria-live="polite"
        className="rounded-xl border border-dashed border-surface-border py-9 text-center text-sm text-ink-secondary"
      >
        {emptyMessage}
      </p>
    )
  }

  const pageStart = (activePage - 1) * pageSize
  const pageSessions = sortedSessions.slice(pageStart, pageStart + pageSize)

  return (
    <div>
      <div className="rounded-xl border border-surface-border">
        {pageSessions.map((session, index) => {
          const snapshot = snapshotSession(session)
          const displayStart = getDisplayStart(session, focusRange?.from)
          const dateLabel = date.format(Date.parse(displayStart))
          const showDateHeader =
            index === 0 ||
            date.format(Date.parse(getDisplayStart(pageSessions[index - 1], focusRange?.from))) !==
              dateLabel

          return (
            <div key={session.id} className="border-b border-surface-border-subtle last:border-b-0">
              {showDateHeader ? (
                <h3
                  className={`border-b border-surface-border-subtle bg-surface-panel px-4 py-2.5 text-sm font-semibold text-ink-primary sm:text-base ${index === 0 ? 'rounded-t-xl' : ''}`}
                >
                  {dateLabel}
                </h3>
              ) : null}
              {index === 0 && (
                <div className="session-grid hidden border-b border-surface-border-subtle py-2.5 text-sm text-ink-tertiary tablet:grid">
                  <span>Time</span>
                  <span>Task</span>
                  <span>Category</span>
                  <span>Focus</span>
                  <span>Break</span>
                  <span>Notes</span>
                  {onEdit || onDelete ? <span className="sr-only">Actions</span> : null}
                </div>
              )}
              <div className="session-grid grid max-tablet:grid-cols-[minmax(0,1fr)_auto_36px] max-tablet:gap-x-2 gap-y-1 py-3 text-sm transition-colors hover:bg-surface-hover/20 tablet:py-1.5">
                <p className="text-xs tabular-nums text-ink-secondary max-tablet:col-span-2 sm:text-sm">
                  {time.format(Date.parse(displayStart))}
                </p>
                <p className="min-w-0 break-words font-medium text-ink-primary max-tablet:col-span-3 max-tablet:text-base">
                  {snapshot.taskNameSnapshot ?? 'No task'}
                  {session.entry_source === 'manual' ? (
                    <span className="ml-2 text-xs font-normal text-ink-tertiary">Manual</span>
                  ) : null}
                </p>
                <p className="flex min-w-0 items-center gap-2 text-ink-secondary max-tablet:col-span-3">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: snapshot.categoryColorSnapshot ?? '#7f8ca8' }}
                  />
                  <span className="truncate" title={snapshot.categoryNameSnapshot ?? undefined}>
                    {snapshot.categoryNameSnapshot ?? 'Uncategorized'}
                  </span>
                </p>
                <p className="whitespace-nowrap tabular-nums text-ink-primary max-tablet:mt-1">
                  <span className="mr-1 text-ink-tertiary tablet:hidden">Focus</span>
                  {formatDuration(
                    focusRange
                      ? workSecondsInDateRange(session, focusRange.from, focusRange.to)
                      : session.work_seconds
                  )}
                </p>
                <p className="whitespace-nowrap tabular-nums text-ink-secondary max-tablet:col-span-2 max-tablet:mt-1">
                  <span className="mr-1 text-ink-tertiary tablet:hidden">Break</span>
                  {formatDuration(session.break_seconds)}
                </p>
                <p
                  className={`line-clamp-2 break-words text-ink-secondary max-tablet:col-span-3 ${session.notes ? '' : 'max-tablet:hidden'}`}
                  title={session.notes || undefined}
                >
                  {session.notes || '—'}
                </p>
                {onEdit || onDelete ? (
                  <div className="justify-self-end max-tablet:col-start-3 max-tablet:row-start-1">
                    <ActionMenu
                      trigger={{
                        'aria-label': 'Session actions',
                        loading: deletingSessionId === session.id,
                        size: 'icon',
                        variant: 'ghost',
                        children: <MoreHorizontal className="h-5 w-5" />,
                      }}
                    >
                      {onEdit ? (
                        <Button
                          className="w-full justify-start"
                          onClick={() => onEdit(session)}
                          variant="ghost"
                        >
                          <Pencil className="h-4 w-4" /> Edit
                        </Button>
                      ) : null}
                      {onDelete ? (
                        <Button
                          className="w-full justify-start text-red-300 hover:text-red-200"
                          onClick={() => onDelete(session)}
                          variant="ghost"
                        >
                          <Trash2 className="h-4 w-4" /> Delete
                        </Button>
                      ) : null}
                    </ActionMenu>
                  </div>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>

      {totalPages > 1 ? (
        <div className="flex items-center justify-between pt-4">
          <Button
            disabled={activePage <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            size="sm"
            variant="ghost"
          >
            Previous
          </Button>

          <p className="text-xs text-ink-tertiary">
            Page {activePage} / {totalPages}
          </p>

          <Button
            disabled={activePage >= totalPages}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            size="sm"
            variant="ghost"
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  )
}
