import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useUser } from '@/context/UserContext'
import { usePollingInterval } from '@/hooks/usePollingInterval'
import { readFlowtime, type FlowtimePage } from '@/lib/flowtimeApi'
import { queryKeys } from '@/lib/queryKeys'
import type { FocusSummary } from '@/lib/focusSummary'
import type { SessionWithTask } from '@/types'

const pageSize = 12
// Match the numeric date users see, including the device's field order and separators.
const dateFormat = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC' })
  .formatToParts(new Date('2026-01-02T12:00:00Z'))
  .map(({ type, value }) => {
    if (type === 'year') return 'YYYY'
    if (type === 'month') return value.length === 2 ? 'MM' : 'FMMM'
    if (type === 'day') return value.length === 2 ? 'DD' : 'FMDD'
    return value
  })
  .join('')

interface UseHistorySessionsOptions {
  from: Date | null
  to: Date | null
  enabled: boolean
  search: string
  timezone: string
}

export function useHistorySessions({
  from,
  to,
  enabled,
  search,
  timezone,
}: UseHistorySessionsOptions) {
  const { user, settingsReady, timerReady, timerSyncError } = useUser()
  const userId = user?.id
  const bounds = { from: from?.toISOString() ?? null, to: to?.toISOString() ?? null }
  const ready = enabled && !!userId && settingsReady && (timerReady || !!timerSyncError)
  const revisions = useQuery({
    queryKey: [...queryKeys.sessions(userId), 'revisions'],
    enabled: ready,
    queryFn: ({ signal }) => readFlowtime<Record<string, string>>('revisions', {}, signal),
    refetchInterval: usePollingInterval(60_000),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })
  const filters = {
    ...bounds,
    timezone,
    order: 'newest',
    ...(search ? { query: search, date_format: dateFormat } : {}),
  }
  const key = JSON.stringify(filters)
  const [position, setPosition] = useState({ key, page: 1 })
  const page = position.key === key ? position.page : 1
  const setPage = (next: number) => setPosition({ key, page: next })
  const base = queryKeys.sessions(userId)
  const fetchEnabled = ready && !!revisions.data
  const rows = useQuery({
    queryKey: [...base, 'history-page', filters, revisions.data, page],
    enabled: fetchEnabled,
    gcTime: 60_000,
    queryFn: ({ signal }) =>
      readFlowtime<FlowtimePage<SessionWithTask> & { total: number }>(
        'sessions',
        { ...filters, limit: pageSize, offset: (page - 1) * pageSize },
        signal
      ),
  })
  const summary = useQuery({
    queryKey: [...base, 'history-totals', bounds, timezone, revisions.data],
    enabled: fetchEnabled,
    gcTime: 60_000,
    queryFn: ({ signal }) =>
      readFlowtime<FocusSummary>('summary', { ...bounds, timezone, limit: 1 }, signal),
  })
  const total = rows.data?.total ?? 0
  const lastPage = Math.max(1, Math.ceil(total / pageSize))
  if (position.key !== key || (rows.data && page > lastPage)) setPage(Math.min(page, lastPage))
  return {
    sessions: enabled ? (rows.data?.items ?? []) : [],
    pagination: { page, total, setPage, pageSize },
    count: summary.data?.session_count ?? 0,
    focusSeconds: summary.data?.work_seconds ?? 0,
    isLoading:
      enabled && !!userId && (!ready || revisions.isLoading || rows.isLoading || summary.isLoading),
    error: revisions.error ?? rows.error ?? summary.error,
  }
}
