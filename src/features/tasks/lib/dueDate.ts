// Deadlines are calendar dates. Format UTC midnight so they stay fixed when the device changes zones.
const short = new Intl.DateTimeFormat(undefined, {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
})
const withYear = new Intl.DateTimeFormat(undefined, {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const full = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', dateStyle: 'full' })

export function formatTaskDueDate(value: string, now = new Date()) {
  const stamp = Date.parse(value)
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const isOverdue = stamp < today
  const isToday = stamp === today
  const isTomorrow = stamp === today + 86_400_000
  const shortDate =
    isToday || isTomorrow
      ? ''
      : (Number(value.slice(0, 4)) === now.getFullYear() ? short : withYear).format(stamp)

  return {
    label: isOverdue
      ? `Overdue · ${shortDate}`
      : isToday
        ? 'Due today'
        : isTomorrow
          ? 'Due tomorrow'
          : `Due ${shortDate}`,
    fullDate: full.format(stamp),
    isOverdue,
    isToday,
  }
}
