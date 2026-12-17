import { calendarRange, dateKeyInZone, midnightInZone } from './timezone'
import type { TimeRange } from '@/types'

export { calendarRange as getRangeDatesForAnchor }

export function shiftRangeAnchor(
  range: TimeRange,
  anchorDate: Date,
  direction: -1 | 1,
  timezone: string
): Date {
  const key = dateKeyInZone(anchorDate, timezone)
  const d = new Date(key + 'T12:00:00Z')
  if (range === 'day') d.setUTCDate(d.getUTCDate() + direction)
  else if (range === 'week') d.setUTCDate(d.getUTCDate() + 7 * direction)
  else if (range === 'month') {
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + direction)
  } else {
    d.setUTCMonth(0, 1)
    d.setUTCFullYear(d.getUTCFullYear() + direction)
  }
  return midnightInZone(d.toISOString().slice(0, 10), timezone)
}

export function formatRangeWindow(range: TimeRange, from: Date, to: Date, timezone: string) {
  const options: Intl.DateTimeFormatOptions = {
    timeZone: timezone,
    month: range === 'year' ? undefined : 'short',
    day: range === 'day' || range === 'week' ? 'numeric' : undefined,
    year: range === 'week' ? undefined : 'numeric',
  }
  const a = from.toLocaleDateString('en-US', options)
  return range === 'week'
    ? a + ' – ' + new Date(to.getTime() - 1).toLocaleDateString('en-US', options)
    : a
}
