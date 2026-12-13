import { useQuery } from '@tanstack/react-query'
import { useUser } from '@/context/UserContext'
import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { readFlowtime } from '@/lib/flowtimeApi'
import type { FocusSummary } from '@/lib/focusSummary'
import { dateKeyInZone } from '@/lib/timezone'
import { usePollingInterval } from '@/hooks/usePollingInterval'
export function useTodaySummary() {
  const { user, settingsReady, timerReady, timerSyncError } = useUser()
  const timezone = useTimerSettingsStore((s) => s.timezone)
  const refetchInterval = usePollingInterval(180_000)
  return useQuery({
    queryKey: [
      'sessions',
      user?.id,
      'today-summary',
      dateKeyInZone(new Date(), timezone),
      timezone,
    ],
    // The first timer read can invalidate sessions and settings can change today's zone.
    enabled: !!user && settingsReady && (timerReady || !!timerSyncError),
    staleTime: 30_000,
    refetchInterval,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    queryFn: async ({ signal }) => {
      const s = await readFlowtime<FocusSummary>(
        'summary',
        { period: 'day', timezone, limit: 1 },
        signal
      )
      return { count: s.session_count, totalWorkSeconds: s.work_seconds }
    },
  })
}
