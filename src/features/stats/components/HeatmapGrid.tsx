import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { dateKeyInZone } from '@/lib/timezone'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_NEUTRAL_COLOR, EMPTY_HEATMAP_COLOR } from '@/lib/colors'
import { formatDuration } from '@/lib/formatting'
import type { HeatmapDay } from '@/types'

interface HeatmapGridProps {
  data: HeatmapDay[]
  selectedDate?: string | null
  onSelectDay?: (day: HeatmapDay) => void
}

interface HeatmapCell extends HeatmapDay {
  isFuture: boolean
}

interface HeatmapTooltipState {
  date: string
  totalSeconds: number
  byCategory: HeatmapDay['byCategory']
  x: number
  y: number
}

function getHeatmapColor(day: HeatmapDay) {
  if (!day.dominantColor || day.totalSeconds === 0) {
    return EMPTY_HEATMAP_COLOR
  }

  const minutes = day.totalSeconds / 60
  if (minutes <= 30) {
    return `color-mix(in srgb, ${day.dominantColor} 30%, transparent)`
  }

  if (minutes <= 60) {
    return `color-mix(in srgb, ${day.dominantColor} 55%, transparent)`
  }

  if (minutes <= 120) {
    return `color-mix(in srgb, ${day.dominantColor} 80%, transparent)`
  }

  return day.dominantColor
}

export const HeatmapGrid = memo(function HeatmapGrid({
  data,
  selectedDate = null,
  onSelectDay,
}: HeatmapGridProps) {
  const scrollArea = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = scrollArea.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [])

  const timezone = useTimerSettingsStore((s) => s.timezone)
  const [tooltip, setTooltip] = useState<HeatmapTooltipState | null>(null)

  const { weeks, monthRanges } = useMemo(() => {
    const map = new Map(data.map((entry) => [entry.date, entry]))

    const today = new Date(dateKeyInZone(new Date(), timezone) + 'T00:00:00Z')
    const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' })

    const currentWeekStart = new Date(today)
    const day = currentWeekStart.getUTCDay()
    currentWeekStart.setUTCDate(currentWeekStart.getUTCDate() - day)

    const firstWeekStart = new Date(currentWeekStart)
    firstWeekStart.setUTCDate(firstWeekStart.getUTCDate() - 51 * 7)

    const nextWeeks: Array<Array<HeatmapCell>> = []
    const labels: Array<{ index: number; label: string }> = []

    for (let weekIndex = 0; weekIndex < 52; weekIndex += 1) {
      const weekStart = new Date(firstWeekStart)
      weekStart.setUTCDate(firstWeekStart.getUTCDate() + weekIndex * 7)

      const monthLabel = month.format(weekStart)
      if (weekIndex === 0 || labels[labels.length - 1]?.label !== monthLabel) {
        labels.push({ index: weekIndex, label: monthLabel })
      }

      const weekDays: HeatmapCell[] = []

      for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
        const current = new Date(weekStart)
        current.setUTCDate(weekStart.getUTCDate() + dayIndex)
        const key = current.toISOString().slice(0, 10)
        const fallback: HeatmapDay = {
          date: key,
          totalSeconds: 0,
          dominantColor: null,
          byCategory: [],
        }
        const isFuture = current > today

        weekDays.push({
          ...(map.get(key) ?? fallback),
          isFuture,
        })
      }

      nextWeeks.push(weekDays)
    }

    const ranges = labels.map((entry) => ({
      label: entry.label,
      startIndex: entry.index,
    }))

    return { weeks: nextWeeks, monthRanges: ranges }
  }, [data, timezone])

  const tooltipPosition = useMemo(() => {
    if (!tooltip || typeof window === 'undefined') return null

    const tooltipWidth = 240
    const tooltipHeight = Math.min(220, 92 + tooltip.byCategory.length * 20)

    const maxLeft = window.innerWidth - tooltipWidth - 8
    const maxTop = window.innerHeight - tooltipHeight - 8
    const left = Math.min(maxLeft, Math.max(8, tooltip.x - tooltipWidth / 2))
    const top = Math.max(
      8,
      tooltip.y + 10 > maxTop ? tooltip.y - tooltipHeight - 18 : tooltip.y + 10
    )

    return { left, top }
  }, [tooltip])
  const legendColor = data.find((day) => day.dominantColor)?.dominantColor ?? DEFAULT_NEUTRAL_COLOR

  // Keep the 52 weeks of buttons intact while only the floating tooltip moves.
  const cells = useMemo(() => {
    const setTooltipFromEvent = (
      event: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>,
      day: HeatmapCell
    ) => {
      if (day.isFuture) return

      const rect = event.currentTarget.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.bottom

      setTooltip({
        date: day.date,
        totalSeconds: day.totalSeconds,
        byCategory: day.byCategory,
        x,
        y,
      })
    }

    const tabbableDate = selectedDate ?? weeks.at(-1)?.findLast((day) => !day.isFuture)?.date
    return (
      <div
        className="grid gap-[2px]"
        style={{ gridTemplateColumns: 'repeat(52, minmax(0, 1fr))' }}
        onKeyDown={(event) => {
          if (!(event.target instanceof HTMLButtonElement)) return
          const offsets: Record<string, number> = {
            ArrowLeft: -7,
            ArrowRight: 7,
            ArrowUp: -1,
            ArrowDown: 1,
          }
          const offset = offsets[event.key]
          if (!offset) return
          event.preventDefault()
          const next = Number(event.target.dataset.index) + offset
          event.currentTarget.querySelector<HTMLButtonElement>(`[data-index="${next}"]`)?.focus()
        }}
      >
        {weeks.map((week, weekIndex) => (
          <div className="grid grid-rows-7 gap-[2px]" key={`week-${weekIndex}`}>
            {week.map((day, dayIndex) => {
              if (day.isFuture) {
                return (
                  <div
                    className="aspect-square w-full rounded-[2px] bg-transparent"
                    key={day.date}
                  />
                )
              }

              return (
                <button
                  aria-label={`${day.date}: ${formatDuration(day.totalSeconds)}`}
                  aria-pressed={selectedDate === day.date}
                  data-index={weekIndex * 7 + dayIndex}
                  tabIndex={day.date === tabbableDate ? 0 : -1}
                  className={`aspect-square w-full rounded-[2px] outline-none hover:ring-1 hover:ring-ink-primary focus-visible:ring-1 focus-visible:ring-accent-primary ${
                    selectedDate === day.date
                      ? 'ring-2 ring-accent-primary ring-offset-1 ring-offset-surface-panel'
                      : ''
                  }`}
                  key={day.date}
                  onBlur={() => setTooltip(null)}
                  onClick={() => {
                    onSelectDay?.(day)
                  }}
                  onFocus={(event) => setTooltipFromEvent(event, day)}
                  onMouseEnter={(event) => setTooltipFromEvent(event, day)}
                  onMouseLeave={() => setTooltip(null)}
                  style={{ backgroundColor: getHeatmapColor(day) }}
                  type="button"
                />
              )
            })}
          </div>
        ))}
      </div>
    )
  }, [weeks, selectedDate, onSelectDay])

  return (
    <div className="w-full">
      <div
        ref={scrollArea}
        onScroll={() => setTooltip(null)}
        className="-mx-1 min-w-0 overflow-x-auto px-1 pb-1"
      >
        <div className="grid min-w-[42rem] grid-cols-[20px_1fr] gap-2">
          <div />

          <div className="relative min-h-4">
            {monthRanges.map((month) => (
              <span
                className="absolute top-0 whitespace-nowrap text-[10px] text-ink-tertiary"
                key={`${month.label}-${month.startIndex}`}
                style={{ left: `${(month.startIndex / 52) * 100}%` }}
              >
                {month.label}
              </span>
            ))}
          </div>

          <div className="grid grid-rows-7 gap-[2px] text-[10px] text-ink-tertiary">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((label, index) => (
              <div className="flex items-center" key={`${label}-${index}`}>
                {label}
              </div>
            ))}
          </div>

          {cells}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-end gap-3 text-[11px] text-ink-tertiary">
        <span>Color = top category</span>
        <span
          className="flex items-center gap-1"
          aria-label="Higher intensity means more focus time"
        >
          <span>Less</span>
          {[0.25, 0.5, 0.75, 1].map((opacity) => (
            <span
              className="h-2.5 w-2.5 rounded-[2px]"
              key={opacity}
              style={{ backgroundColor: legendColor, opacity }}
            />
          ))}
          <span>More focus</span>
        </span>
      </div>

      {tooltip && tooltipPosition ? (
        <div
          className="pointer-events-none fixed z-50 w-[240px] max-w-[calc(100vw-16px)] rounded-[4px] border border-surface-border bg-surface-panel p-3 text-xs text-ink-secondary shadow-xl"
          style={{ left: tooltipPosition.left, top: tooltipPosition.top }}
        >
          <p className="text-ink-primary">{tooltip.date}</p>
          <p className="mt-1">{formatDuration(tooltip.totalSeconds)}</p>

          {tooltip.byCategory.length > 0 ? (
            <div className="mt-2 space-y-1">
              {tooltip.byCategory.map((bucket) => (
                <p key={`${tooltip.date}-${bucket.categoryId ?? 'uncategorized'}`}>
                  {bucket.categoryName}: {formatDuration(bucket.seconds)}
                </p>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
})
