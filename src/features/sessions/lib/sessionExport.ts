import { workSecondsInDateRange } from '@/lib/sessionTime'
import { snapshotSession } from '@/lib/sessionSnapshot'
import type { SessionWithTask, TimeRange } from '@/types'

export type SessionExportScope = 'range' | 'history'
export type SessionExportFormat = 'csv' | 'json'
export type SessionExportRange = TimeRange | 'all-time' | 'custom'

export interface SessionExportRecord {
  id: string
  startedAt: string
  endedAt: string
  workSeconds: number
  breakSeconds: number
  workMinutes: number
  breakMinutes: number
  taskId: string | null
  taskName: string | null
  taskColor: string | null
  categoryId: string | null
  categoryName: string
  categoryColor: string | null
  notes: string | null
  entrySource: string
  runId: string | null
  editedAt: string | null
}

export interface SessionExportPayload {
  content: string
  mimeType: string
  fileName: string
}

interface SessionExportMetadata {
  exportedAt: string
  scope: SessionExportScope
  range: SessionExportRange
  from: string
  to: string
  sessionCount: number
}

interface CreateSessionExportPayloadInput {
  sessions: SessionWithTask[]
  format: SessionExportFormat
  scope: SessionExportScope
  range: SessionExportRange
  from?: Date
  to?: Date
}

function toIsoDayStamp(value: Date) {
  return value.toISOString().slice(0, 10)
}

function getDefaultExportWindow(sessions: SessionWithTask[]) {
  let start = Infinity,
    end = -Infinity
  for (const row of sessions) {
    start = Math.min(start, Date.parse(row.started_at))
    end = Math.max(end, Date.parse(row.ended_at))
  }
  const now = new Date()
  return sessions.length ? { from: new Date(start), to: new Date(end) } : { from: now, to: now }
}

function toSessionExportRecord(
  session: SessionWithTask,
  from: Date | null,
  to: Date | null
): SessionExportRecord {
  const work = workSecondsInDateRange(session, from, to)
  const rest = workSecondsInDateRange({ ...session, work_seconds: session.break_seconds }, from, to)
  const snapshot = snapshotSession(session)
  return {
    id: session.id,
    startedAt: session.started_at,
    endedAt: session.ended_at,
    workSeconds: work,
    breakSeconds: rest,
    workMinutes: Number((work / 60).toFixed(2)),
    breakMinutes: Number((rest / 60).toFixed(2)),
    taskId: snapshot.taskIdSnapshot,
    taskName: snapshot.taskNameSnapshot,
    taskColor: snapshot.taskColorSnapshot ?? snapshot.categoryColorSnapshot,
    categoryId: snapshot.categoryIdSnapshot,
    categoryName: snapshot.categoryNameSnapshot ?? 'Uncategorized',
    categoryColor: snapshot.categoryColorSnapshot,
    notes: session.notes,
    editedAt: session.edited_at,
    entrySource: session.entry_source ?? 'legacy',
    runId: session.run_id ?? null,
  }
}

function toCsvCell(value: unknown) {
  const rawValue = value == null ? '' : String(value)
  const serialized = /^[=+\-@]/.test(rawValue) ? `'${rawValue}` : rawValue
  const escaped = serialized.replace(/"/g, '""')

  return /[",\r\n]/.test(escaped) ? `"${escaped}"` : escaped
}

function buildSessionExportFileName(
  format: SessionExportFormat,
  scope: SessionExportScope,
  range: SessionExportRange,
  from: Date,
  to: Date
) {
  const windowPart = `${toIsoDayStamp(from)}_to_${toIsoDayStamp(to)}`
  const scopePart = scope === 'range' ? `range-${range}` : 'full-history'
  return `flowtime-sessions-${scopePart}-${windowPart}.${format}`
}

const CSV_FIELDS = [
  ['id', 'id'],
  ['started_at', 'startedAt'],
  ['ended_at', 'endedAt'],
  ['work_seconds', 'workSeconds'],
  ['break_seconds', 'breakSeconds'],
  ['work_minutes', 'workMinutes'],
  ['break_minutes', 'breakMinutes'],
  ['task_id', 'taskId'],
  ['task_name', 'taskName'],
  ['task_color', 'taskColor'],
  ['category_id', 'categoryId'],
  ['category_name', 'categoryName'],
  ['category_color', 'categoryColor'],
  ['notes', 'notes'],
  ['edited_at', 'editedAt'],
  ['entry_source', 'entrySource'],
  ['run_id', 'runId'],
] as const satisfies ReadonlyArray<readonly [string, keyof SessionExportRecord]>

function serializeSessionExportCsv(records: SessionExportRecord[]) {
  const rows = records.map((record) =>
    CSV_FIELDS.map(([, key]) => toCsvCell(record[key])).join(',')
  )
  return [CSV_FIELDS.map(([header]) => header).join(','), ...rows].join('\n')
}

function serializeSessionExportJson(
  records: SessionExportRecord[],
  metadata: SessionExportMetadata
) {
  return JSON.stringify(
    {
      metadata,
      sessions: records,
    },
    null,
    2
  )
}

export function createSessionExportPayload({
  sessions,
  format,
  scope,
  range,
  from,
  to,
}: CreateSessionExportPayloadInput): SessionExportPayload {
  const records = [...sessions]
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
    .map((session) =>
      toSessionExportRecord(
        session,
        scope === 'range' ? (from ?? null) : null,
        scope === 'range' ? (to ?? null) : null
      )
    )
  const fallbackWindow = from && to ? { from, to } : getDefaultExportWindow(sessions)
  const exportFrom = from ?? fallbackWindow.from
  const exportTo = to ?? fallbackWindow.to

  const metadata: SessionExportMetadata = {
    exportedAt: new Date().toISOString(),
    scope,
    range,
    from: exportFrom.toISOString(),
    to: exportTo.toISOString(),
    sessionCount: records.length,
  }

  const content =
    format === 'csv'
      ? serializeSessionExportCsv(records)
      : serializeSessionExportJson(records, metadata)

  return {
    content,
    mimeType: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
    fileName: buildSessionExportFileName(format, scope, range, exportFrom, exportTo),
  }
}

export function downloadSessionExportFile(payload: SessionExportPayload) {
  const blob = new Blob([payload.content], { type: payload.mimeType })
  const url = URL.createObjectURL(blob)

  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = payload.fileName
  anchor.rel = 'noopener'
  anchor.style.display = 'none'

  document.body.append(anchor)
  anchor.click()
  anchor.remove()

  URL.revokeObjectURL(url)
}
