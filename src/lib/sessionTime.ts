interface TimedSession {
  started_at: string
  ended_at: string
  work_seconds: number
}

export function workSecondsInDateRange(session: TimedSession, from: Date | null, to: Date | null) {
  if (!from && !to) return session.work_seconds
  const a = Date.parse(session.started_at),
    b = Date.parse(session.ended_at)
  const start = from?.getTime() ?? -Infinity,
    end = to?.getTime() ?? Infinity
  if (b <= a) return a >= start && a < end ? session.work_seconds : 0
  return Math.max(
    0,
    Math.round((session.work_seconds * (Math.min(b, end) - a)) / (b - a)) -
      Math.round((session.work_seconds * (Math.max(a, start) - a)) / (b - a))
  )
}
