import { useQuery } from '@tanstack/react-query'
import { useUser } from '@/context/UserContext'
import { fetchSessionRows } from '@/features/sessions/api/sessionQueries'
import { queryKeys } from '@/lib/queryKeys'
import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { calendarRange, midnightInZone } from '@/lib/timezone'
import { workSecondsInDateRange } from '@/lib/sessionTime'
import { useCallback, useMemo, useState } from 'react'
import { BarChart3, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Spinner } from '@/components/ui/Spinner'
import { DailyBarChart } from '@/features/stats/components/DailyBarChart'
import { BreakdownChart } from '@/features/stats/components/BreakdownChart'
import { HeatmapGrid } from '@/features/stats/components/HeatmapGrid'
import { SessionLog } from '@/features/sessions/components/SessionLog'
import { SummaryCards } from '@/features/stats/components/SummaryCards'
import { useStats } from '@/features/stats/hooks/useStats'
import { formatDuration } from '@/lib/formatting'
import { formatRangeWindow, getRangeDatesForAnchor, shiftRangeAnchor } from '@/lib/dateRange'
import { getErrorMessage } from '@/lib/errorMessages'
import type { HeatmapDay, TimeRange } from '@/types'

function getNavigationFloor() {
  const floor = new Date()
  floor.setFullYear(floor.getFullYear() - 5, 0, 1)
  floor.setHours(0, 0, 0, 0)
  return floor
}

export function StatsPage() {
  const { user } = useUser()
  const timezone = useTimerSettingsStore((s) => s.timezone)
  const [range, setRange] = useState<TimeRange>('week')
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date())
  const [selectedHeatmapDate, setSelectedHeatmapDate] = useState<string | null>(null)

  const selectHeatmapDay = useCallback((day: HeatmapDay) => {
    setSelectedHeatmapDate((current) => (current === day.date ? null : day.date))
  }, [])

  const stats = useStats(range, anchorDate)

  const { selectedWindow } = stats
  const currentWindow = useMemo(
    () => getRangeDatesForAnchor(range, new Date(), timezone),
    [range, timezone]
  )
  const previousWindow = useMemo(() => {
    const previousAnchor = shiftRangeAnchor(range, anchorDate, -1, timezone)
    return getRangeDatesForAnchor(range, previousAnchor, timezone)
  }, [range, anchorDate, timezone])
  const navigationFloor = useMemo(() => getNavigationFloor(), [])

  const isCurrentWindow = selectedWindow.from.getTime() === currentWindow.from.getTime()
  const canGoPrevious = previousWindow.to.getTime() >= navigationFloor.getTime()
  const canGoNext = selectedWindow.from.getTime() < currentWindow.from.getTime()
  const selectedWindowLabel =
    range === 'week'
      ? new Intl.DateTimeFormat('en-US', {
          timeZone: timezone,
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }).formatRange(selectedWindow.from, new Date(selectedWindow.to.getTime() - 1))
      : formatRangeWindow(range, selectedWindow.from, selectedWindow.to, timezone)
  const hasRangeData = stats.totalSessions > 0
  const selectedDayCount = Math.max(
    1,
    Math.round((selectedWindow.to.getTime() - selectedWindow.from.getTime()) / 86_400_000)
  )
  const dailyAverageSeconds = Math.round(stats.totalWorkSeconds / selectedDayCount)

  const selectedHeatmapDay = useMemo(() => {
    if (!selectedHeatmapDate) {
      return null
    }

    return (
      stats.allDays.find((day) => day.date === selectedHeatmapDate) ?? {
        date: selectedHeatmapDate,
        totalSeconds: 0,
      }
    )
  }, [selectedHeatmapDate, stats.allDays])

  const heatmapWindow = useMemo(
    () =>
      selectedHeatmapDate
        ? calendarRange('day', midnightInZone(selectedHeatmapDate, timezone), timezone)
        : null,
    [selectedHeatmapDate, timezone]
  )
  const daySessions = useQuery({
    queryKey: queryKeys.sessionsHistoryRange(
      user?.id,
      heatmapWindow?.from.toISOString() ?? null,
      heatmapWindow?.to.toISOString() ?? null
    ),
    enabled: !!user && !!heatmapWindow && !!selectedHeatmapDay?.totalSeconds,
    queryFn: () =>
      fetchSessionRows({
        userId: user!.id,
        ascending: false,
        fromIso: heatmapWindow!.from.toISOString(),
        toIso: heatmapWindow!.to.toISOString(),
      }),
  })
  const selectedHeatmapSessions = useMemo(
    () =>
      heatmapWindow
        ? (daySessions.data ?? []).filter(
            (session) => workSecondsInDateRange(session, heatmapWindow.from, heatmapWindow.to) > 0
          )
        : [],
    [daySessions.data, heatmapWindow]
  )

  return (
    <section className="space-y-7 sm:space-y-9">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <h1 className="page-title">Insights</h1>
        <div className="flex w-full flex-wrap items-center justify-between gap-x-5 gap-y-3 lg:w-auto">
          <div
            className="period-switch w-full sm:w-auto"
            role="group"
            aria-label="Focus time range"
          >
            {(['day', 'week', 'month', 'year'] as const).map((option) => (
              <button
                key={option}
                type="button"
                className="period-option min-w-0 flex-1 max-sm:px-1 sm:flex-none"
                aria-pressed={range === option}
                onClick={() => setRange(option)}
              >
                {option[0].toUpperCase() + option.slice(1)}
              </button>
            ))}
          </div>
          <div className="flex w-full items-center justify-between gap-1 sm:w-auto">
            <div className="flex items-center gap-1" role="group" aria-label="Date navigation">
              <Button
                aria-label="Previous period"
                disabled={!canGoPrevious}
                onClick={() =>
                  setAnchorDate((current) => shiftRangeAnchor(range, current, -1, timezone))
                }
                size="icon"
                variant="ghost"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span
                aria-live="polite"
                className="min-w-[8.75rem] max-w-[11rem] text-center text-sm font-medium tabular-nums text-ink-secondary"
              >
                {selectedWindowLabel}
              </span>
              <Button
                aria-label="Next period"
                disabled={!canGoNext}
                onClick={() =>
                  setAnchorDate((current) => shiftRangeAnchor(range, current, 1, timezone))
                }
                size="icon"
                variant="ghost"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <Button
              disabled={isCurrentWindow}
              onClick={() => setAnchorDate(new Date())}
              size="sm"
              variant="ghost"
              className="px-2 text-accent-primary disabled:invisible"
            >
              Today
            </Button>
          </div>
        </div>
      </header>

      {stats.error ? (
        <p role="alert" className="text-sm text-red-300">
          {getErrorMessage(stats.error, 'Unable to load stats right now.')}
        </p>
      ) : stats.isLoading ? (
        <div className="flex h-[27rem] items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <>
          <SummaryCards
            currentStreak={stats.currentStreak}
            dailyAverageSeconds={range === 'day' ? undefined : dailyAverageSeconds}
            totalSessions={stats.totalSessions}
            totalWorkSeconds={stats.totalWorkSeconds}
          />

          <section>
            <h2 className="section-title mb-5">Focus time</h2>

            {hasRangeData ? (
              <DailyBarChart
                key={selectedWindow.from.toISOString() + range}
                data={stats.chartData}
                range={range}
              />
            ) : (
              <EmptyState
                className="py-8"
                icon={<BarChart3 className="h-5 w-5" />}
                title="No sessions in this range"
              />
            )}
          </section>
        </>
      )}

      <section className="border-t border-surface-border-subtle pt-6">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="section-title">Activity</h2>
          <span className="text-xs text-ink-tertiary">Last 52 weeks</span>
        </div>
        <div>
          {stats.activityLoading ? (
            <Spinner />
          ) : stats.activityError ? (
            <p role="alert" className="text-sm text-red-300">
              Unable to load activity.
            </p>
          ) : (
            <HeatmapGrid
              data={stats.allDays}
              onSelectDay={selectHeatmapDay}
              selectedDate={selectedHeatmapDate}
            />
          )}
        </div>

        {selectedHeatmapDay ? (
          <div className="mt-5 rounded-xl bg-surface-panel/60 p-4">
            <div className="flex items-center justify-between gap-3">
              <div role="status">
                <p className="text-sm text-ink-primary">
                  Activity on{' '}
                  {midnightInZone(selectedHeatmapDay.date, timezone).toLocaleDateString('en-US', {
                    timeZone: timezone,
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </p>
                <p className="text-xs text-ink-tertiary">
                  {daySessions.isLoading
                    ? 'Loading sessions'
                    : `${selectedHeatmapSessions.length} ${selectedHeatmapSessions.length === 1 ? 'session' : 'sessions'}`}{' '}
                  · {formatDuration(selectedHeatmapDay.totalSeconds)} focused
                </p>
              </div>
              <Button
                aria-label="Close day details"
                size="icon"
                variant="ghost"
                onClick={() => setSelectedHeatmapDate(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {daySessions.isLoading ? (
              <Spinner />
            ) : daySessions.isError ? (
              <p role="alert" className="text-sm text-red-300">
                Unable to load sessions for this day.
                <Button size="sm" variant="ghost" onClick={() => void daySessions.refetch()}>
                  Retry
                </Button>
              </p>
            ) : selectedHeatmapSessions.length ? (
              <div className="mt-4">
                <SessionLog
                  key={selectedHeatmapDay.date}
                  focusRange={heatmapWindow ?? undefined}
                  pageSize={6}
                  sessions={selectedHeatmapSessions}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {hasRangeData ? (
        <div className="grid items-start gap-8 border-t border-surface-border-subtle pt-6 lg:grid-cols-2 xl:gap-12">
          <section className="min-w-0">
            <h2 className="section-title mb-4">Time by category</h2>
            <BreakdownChart
              data={stats.byCategory.map((item) => ({
                color: item.color,
                key: JSON.stringify([item.categoryId, item.categoryName, item.color]),
                name: item.categoryName,
                sessionCount: item.sessionCount,
                totalSeconds: item.totalSeconds,
              }))}
            />
          </section>

          <section className="min-w-0">
            <h2 className="section-title mb-4">Time by task</h2>
            <BreakdownChart
              data={stats.byTask.map((item) => ({
                color: item.color,
                detail: item.categoryName ?? 'Uncategorized',
                key: JSON.stringify([item.taskId, item.taskName, item.categoryName, item.color]),
                name: item.taskName,
                sessionCount: item.sessionCount,
                totalSeconds: item.totalSeconds,
              }))}
            />
          </section>
        </div>
      ) : null}
    </section>
  )
}
