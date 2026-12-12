import { useMemo } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useUser } from '@/context/UserContext'
import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { fetchFocusSummary, type FocusDay } from '@/lib/focusSummary'
import { getRangeDatesForAnchor } from '@/lib/dateRange'
import { queryKeys } from '@/lib/queryKeys'
import { DEFAULT_NEUTRAL_COLOR } from '@/lib/colors'
import { dateKeyInZone } from '@/lib/timezone'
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

export function useStats(range: TimeRange, anchorDate: Date) {
  const { user } = useUser()
  const userId = user?.id
  const timezone = useTimerSettingsStore((s) => s.timezone)
  const refetchInterval = usePollingInterval(60_000)
  const { from, to } = useMemo(
    () => getRangeDatesForAnchor(range, anchorDate, timezone),
    [range, anchorDate, timezone]
  )
  const refresh = {
    enabled: !!userId,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  } as const

  const query = useQuery({
    ...refresh,
    queryKey: [
      ...queryKeys.sessionsStatsRange(userId, range, from.toISOString(), to.toISOString()),
      timezone,
    ],
    placeholderData: keepPreviousData,
    refetchInterval,
    queryFn: () =>
      fetchFocusSummary({
        from: from.toISOString(),
        to: to.toISOString(),
        timezone,
        period: range === 'day' ? 'day' : undefined,
        anchor: range === 'day' ? dateKeyInZone(anchorDate, timezone) : undefined,
      }),
  })

  // The activity grid always shows the past year, independent of the period being explored.
  const activity = useQuery({
    ...refresh,
    queryKey: [...queryKeys.sessionsHeatmap(userId), timezone],
    refetchInterval: refetchInterval && 5 * 60_000,
    queryFn: async () => {
      const yearAgo = new Date()
      yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1)
      const { by_day } = await fetchFocusSummary({
        from: yearAgo.toISOString(),
        to: new Date().toISOString(),
        timezone,
      })
      return by_day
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
  const byDay = useMemo(() => days(rows ?? []), [rows])
  return {
    activityLoading: activity.isLoading,
    activityError: activity.error,
    isLoading: query.isLoading,
    error: query.error,
    totalSessions: summary?.session_count ?? 0,
    totalWorkSeconds: summary?.work_seconds ?? 0,
    currentStreak: summary?.current_streak ?? 0,
    byDay,
    byCategory: (summary?.by_category_snapshot ?? []).map((c) => ({
      categoryId: c.category_id,
      categoryName: c.category_name ?? 'Uncategorized',
      color: c.color ?? DEFAULT_NEUTRAL_COLOR,
      totalSeconds: c.work_seconds,
      sessionCount: c.session_count,
    })),
    byTask: (summary?.by_task_snapshot ?? []).map((t) => ({
      taskId: t.task_id,
      taskName: t.task_name ?? 'No task',
      categoryName: t.category_name,
      color: t.color ?? DEFAULT_NEUTRAL_COLOR,
      totalSeconds: t.work_seconds,
      sessionCount: t.session_count,
    })),
    allDays,
  }
}
