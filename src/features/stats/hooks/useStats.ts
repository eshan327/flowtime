import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useUser } from '@/context/UserContext'
import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { fetchFocusSummary, fetchActivityDays, type FocusDay } from '@/lib/focusSummary'
import { getRangeDatesForAnchor } from '@/lib/dateRange'
import { queryKeys } from '@/lib/queryKeys'
import { DEFAULT_NEUTRAL_COLOR } from '@/lib/colors'
import { dateKeyInZone, shiftDateKey } from '@/lib/timezone'
import type { TimeRange, DaySummary, HeatmapDay } from '@/types'
import { usePollingInterval } from '@/hooks/usePollingInterval'

function days(rows: FocusDay[]): DaySummary[] {
  return rows.map((d) => ({
    date: d.date,
    totalSeconds: d.work_seconds,
    byCategory: d.by_category.map((c) => ({
      categoryId: JSON.stringify([c.category_id, c.category_name, c.color]),
      categoryName: c.category_name ?? 'Uncategorized',
      color: c.color ?? DEFAULT_NEUTRAL_COLOR,
      seconds: c.work_seconds,
    })),
  }))
}

function monthlyTotals(rows: DaySummary[], year: string): DaySummary[] {
  const months = Array.from({ length: 12 }, (_, i) => ({
    date: `${year}-${String(i + 1).padStart(2, '0')}-01`,
    totalSeconds: 0,
    categories: new Map<string | null, DaySummary['byCategory'][number]>(),
  }))
  for (const row of rows) {
    const month = months[Number(row.date.slice(5, 7)) - 1]
    if (!month || !row.date.startsWith(year)) continue
    month.totalSeconds += row.totalSeconds
    for (const category of row.byCategory) {
      const existing = month.categories.get(category.categoryId)
      if (existing) existing.seconds += category.seconds
      else month.categories.set(category.categoryId, { ...category })
    }
  }
  return months.map(({ date, totalSeconds, categories }) => ({
    date,
    totalSeconds,
    byCategory: Array.from(categories.values()),
  }))
}

export function useStats(range: TimeRange, anchorDate: Date) {
  const { user, settingsReady, timerReady, timerSyncError } = useUser()
  const userId = user?.id
  const timezone = useTimerSettingsStore((s) => s.timezone)
  const refetchInterval = usePollingInterval(60_000)
  const selectedWindow = useMemo(
    () => getRangeDatesForAnchor(range, anchorDate, timezone),
    [range, anchorDate, timezone]
  )
  const { from, to } = selectedWindow
  const refresh = {
    enabled: !!userId && settingsReady && (timerReady || !!timerSyncError),
    staleTime: 30_000,
    gcTime: 60_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  } as const

  const query = useQuery({
    ...refresh,
    queryKey: [
      ...queryKeys.sessionsStatsRange(userId, range, from.toISOString(), to.toISOString()),
      timezone,
    ],
    refetchInterval,
    queryFn: ({ signal }) =>
      fetchFocusSummary(
        {
          from: from.toISOString(),
          to: to.toISOString(),
          timezone,
          period: range === 'day' ? 'day' : undefined,
          anchor: range === 'day' ? dateKeyInZone(anchorDate, timezone) : undefined,
        },
        signal
      ),
  })

  // The activity grid always shows the past year, independent of the period being explored.
  const activity = useQuery({
    ...refresh,
    queryKey: [...queryKeys.sessionsHeatmap(userId), timezone],
    refetchInterval: refetchInterval && 5 * 60_000,
    staleTime: 120_000,
    queryFn: ({ signal }) => {
      const yearAgo = new Date()
      yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1)
      return fetchActivityDays(
        {
          from: yearAgo.toISOString(),
          to: new Date().toISOString(),
          timezone,
        },
        signal
      )
    },
  })

  const allDays = useMemo<HeatmapDay[]>(
    () =>
      days(activity.data ?? []).map((day) => ({
        ...day,
        // The summary RPC returns each day's categories in descending time order.
        dominantColor: day.byCategory[0]?.color ?? null,
      })),
    [activity.data]
  )

  const summary = query.data
  const rows = range === 'day' ? summary?.by_hour : summary?.by_day
  const chartData = useMemo(() => {
    if (!rows?.length) return []
    // The RPC omits empty dates and groups hours by local clock label, including on DST days.
    const start = dateKeyInZone(from, timezone)
    const entries = days(rows)
    if (range === 'year') return monthlyTotals(entries, start.slice(0, 4))
    const recorded = new Map(
      entries.map((day) => [day.date.slice(0, range === 'day' ? 13 : 10), day])
    )
    const count = range === 'day' ? 24 : Math.round((to.getTime() - from.getTime()) / 86_400_000)
    return Array.from({ length: count }, (_, index) => {
      const date =
        range === 'day' ? `${start}T${String(index).padStart(2, '0')}` : shiftDateKey(start, index)
      return recorded.get(date) ?? { date, totalSeconds: 0, byCategory: [] }
    })
  }, [rows, range, from, to, timezone])
  const byCategory = useMemo(
    () =>
      (summary?.by_category_snapshot ?? []).map((c) => ({
        key: JSON.stringify([c.category_id, c.category_name, c.color]),
        name: c.category_name ?? 'Uncategorized',
        color: c.color ?? DEFAULT_NEUTRAL_COLOR,
        totalSeconds: c.work_seconds,
      })),
    [summary?.by_category_snapshot]
  )
  const byTask = useMemo(
    () =>
      (summary?.by_task_snapshot ?? []).map((t) => ({
        key: JSON.stringify([t.task_id, t.task_name, t.category_id, t.category_name, t.color]),
        name: t.task_name ?? 'No task',
        color: t.color ?? DEFAULT_NEUTRAL_COLOR,
        totalSeconds: t.work_seconds,
      })),
    [summary?.by_task_snapshot]
  )
  return {
    selectedWindow,
    activityLoading: (!!userId && !refresh.enabled) || activity.isLoading,
    activityError: activity.error,
    isLoading: (!!userId && !refresh.enabled) || query.isLoading,
    error: query.error,
    totalSessions: summary?.session_count ?? 0,
    totalWorkSeconds: summary?.work_seconds ?? 0,
    currentStreak: summary?.current_streak ?? 0,
    chartData,
    byCategory,
    byTask,
    allDays,
  }
}
