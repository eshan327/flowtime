import { memo, useMemo, useState, type PointerEvent } from 'react'
import { BarChart3 } from 'lucide-react'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDuration, formatTimeAxisTick, getTimeAxis } from '@/lib/formatting'
import type { DaySummary, TimeRange } from '@/types'

interface DailyBarChartProps {
  range: TimeRange
  data: DaySummary[]
}

function formatLabel(date: string, range: TimeRange) {
  if (date.includes('T')) {
    const hour = Number(date.split('T')[1])
    return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`
  }
  const day = new Date(`${date.slice(0, 10)}T00:00:00Z`)
  return (range === 'week' ? weekday : monthDay).format(day)
}

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' })
const monthDay = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

export const DailyBarChart = memo(function DailyBarChart({ range, data }: DailyBarChartProps) {
  const [selected, setSelected] = useState<number | null>(null)

  // Keep the stacks and grid stable while the pointer moves between columns.
  const { plot, categories, totalSeconds } = useMemo(() => {
    const totals = new Map<string, { name: string; color: string; seconds: number }>()
    const axis = getTimeAxis(Math.max(...data.map((day) => day.totalSeconds), 0))
    const max = axis.domain[1]
    for (const day of data) {
      for (const bucket of day.byCategory) {
        const key = bucket.categoryId ?? 'uncategorized'
        const current = totals.get(key)
        if (current) current.seconds += bucket.seconds
        else
          totals.set(key, {
            name: bucket.categoryName,
            color: bucket.color,
            seconds: bucket.seconds,
          })
      }
    }
    // Keep each category at the same depth even when the leading category changes.
    const order = new Map(Array.from(totals.keys(), (key, i) => [key, i]))
    const labelCount = Math.min(range === 'week' ? 7 : 5, data.length)
    const plot = (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 text-[11px] text-ink-tertiary"
      >
        {axis.ticks.map((tick) => (
          <div
            className="absolute inset-x-0 border-t border-dashed border-surface-border-subtle"
            key={tick}
            style={{ bottom: `${(tick / max) * 100}%` }}
          >
            <span className="absolute right-full mr-3 -translate-y-1/2 whitespace-nowrap tabular-nums">
              {formatTimeAxisTick(tick)}
            </span>
          </div>
        ))}
        <div className="absolute inset-0 flex">
          {data.map((day) => (
            <div key={day.date} className="flex min-w-0 flex-1 flex-col-reverse items-center">
              {day.byCategory.map((bucket) => (
                <div
                  key={bucket.categoryId}
                  className={data.length > 40 ? 'w-full' : 'w-[68%] max-w-20'}
                  style={{
                    order: order.get(bucket.categoryId ?? 'uncategorized'),
                    height: `${(bucket.seconds / max) * 100}%`,
                    backgroundColor: bucket.color,
                  }}
                />
              ))}
            </div>
          ))}
        </div>
        {Array.from({ length: labelCount }, (_, i) => {
          const index = Math.round((i * (data.length - 1)) / Math.max(1, labelCount - 1))
          return (
            <span
              className="absolute top-full mt-2 -translate-x-1/2 whitespace-nowrap"
              key={index}
              style={{ left: `${((index + 0.5) / data.length) * 100}%` }}
            >
              {formatLabel(data[index].date, range)}
            </span>
          )
        })}
      </div>
    )

    return {
      plot,
      categories: Array.from(totals),
      totalSeconds: data.reduce((sum, day) => sum + day.totalSeconds, 0),
    }
  }, [data, range])

  if (totalSeconds === 0) {
    return <EmptyState icon={<BarChart3 className="h-5 w-5" />} title="No sessions in this range" />
  }

  function selectColumn(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const fraction = (event.clientX - rect.left) / rect.width
    setSelected(Math.max(0, Math.min(data.length - 1, Math.floor(fraction * data.length))))
  }

  const index = Math.min(selected ?? 0, data.length - 1)
  const day = data[index]
  const label = formatLabel(day.date, range)
  const position = `${((index + 0.5) / data.length) * 100}%`

  return (
    <div className="flex flex-col gap-6 border-y border-surface-border py-5 lg:flex-row">
      <div
        role="slider"
        aria-label={`Focus time by ${range === 'day' ? 'hour' : 'day'}`}
        aria-valuemin={1}
        aria-valuemax={data.length}
        aria-valuenow={index + 1}
        aria-valuetext={[
          `${label}, ${formatDuration(day.totalSeconds)}`,
          ...day.byCategory.map(
            (bucket) => `${bucket.categoryName} ${formatDuration(bucket.seconds)}`
          ),
        ].join(', ')}
        className="relative mb-7 ml-14 mr-6 mt-2 h-52 min-w-0 cursor-crosshair touch-pan-y select-none lg:flex-1"
        tabIndex={0}
        onFocus={() => setSelected((value) => value ?? 0)}
        onBlur={() => setSelected(null)}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setSelected(null)
        }}
        onPointerMove={selectColumn}
        onPointerDown={(event) => {
          event.currentTarget.focus({ preventScroll: true })
          selectColumn(event)
        }}
        onKeyDown={(event) => {
          switch (event.key) {
            case 'ArrowLeft':
            case 'ArrowDown':
              setSelected(Math.max(0, index - 1))
              break
            case 'ArrowRight':
            case 'ArrowUp':
              setSelected(Math.min(data.length - 1, index + 1))
              break
            case 'Home':
              setSelected(0)
              break
            case 'End':
              setSelected(data.length - 1)
              break
            case 'Escape':
              setSelected(null)
              break
            default:
              return
          }
          event.preventDefault()
        }}
      >
        {plot}
        {selected !== null && (
          <>
            <div
              className="pointer-events-none absolute inset-y-0 border-l border-ink-primary/60"
              style={{ left: position }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1 z-10 w-48 max-w-full -translate-x-1/2 rounded-lg border border-surface-border bg-surface-panel p-3 text-xs shadow-xl"
              style={{ left: `clamp(min(50%, 6rem), ${position}, max(50%, 100% - 6rem))` }}
            >
              <p className="mb-2 flex justify-between font-medium">
                <span>{label}</span>
                {formatDuration(day.totalSeconds)}
              </p>
              {day.byCategory.map((bucket) => (
                <p
                  key={bucket.categoryId}
                  className="flex justify-between gap-2 text-ink-secondary"
                >
                  <span className="truncate">{bucket.categoryName}</span>
                  <span className="shrink-0">{formatDuration(bucket.seconds)}</span>
                </p>
              ))}
            </div>
          </>
        )}
      </div>
      <ul
        aria-label="Category colors"
        className="flex shrink-0 flex-wrap content-start gap-x-4 gap-y-3 border-t border-surface-border-subtle pt-3 lg:w-56 lg:flex-col lg:border-l lg:border-t-0 lg:pl-5 lg:pt-2"
      >
        {categories.map(([key, category]) => (
          <li
            className="grid min-w-0 max-w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-xs text-ink-secondary"
            key={key}
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: category.color }}
            />
            <span className="truncate">{category.name}</span>
            <span className="tabular-nums text-ink-tertiary">
              {formatDuration(category.seconds)} ·{' '}
              {Math.round((category.seconds / totalSeconds) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
})
