import { formatDuration } from '@/lib/formatting'

interface SummaryCardsProps {
  totalSessions: number
  totalWorkSeconds: number
  currentStreak: number
  dailyAverageSeconds?: number
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-4 py-4 sm:px-5 sm:py-5 lg:py-0 xl:px-7">
      <p className="summary-label">{label}</p>
      <p className="summary-value max-sm:text-[clamp(1.25rem,6vw,1.5rem)]">{value}</p>
    </div>
  )
}

export function SummaryCards({
  totalSessions,
  totalWorkSeconds,
  currentStreak,
  dailyAverageSeconds,
}: SummaryCardsProps) {
  return (
    <div className="summary-strip grid grid-cols-2 [&>div]:border-surface-border-subtle [&>div:nth-child(even)]:border-l [&>div:nth-child(n+3)]:border-t lg:grid-cols-4 lg:py-5 lg:divide-x lg:divide-surface-border-subtle lg:[&>div:nth-child(n+3)]:border-t-0">
      <SummaryCard label="Focus time" value={formatDuration(totalWorkSeconds)} />
      <SummaryCard
        label={dailyAverageSeconds === undefined ? 'Per session' : 'Daily average'}
        value={formatDuration(
          dailyAverageSeconds ?? Math.round(totalWorkSeconds / Math.max(1, totalSessions))
        )}
      />
      <SummaryCard label="Sessions" value={String(totalSessions)} />
      <SummaryCard
        label="Current streak"
        value={`${currentStreak} day${currentStreak === 1 ? '' : 's'}`}
      />
    </div>
  )
}
