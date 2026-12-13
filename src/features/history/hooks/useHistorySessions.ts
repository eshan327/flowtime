import { useQuery } from '@tanstack/react-query'
import { fetchSessionRows } from '@/features/sessions/api/sessionQueries'
import { useUser } from '@/context/UserContext'
import { queryKeys } from '@/lib/queryKeys'

interface UseHistorySessionsOptions {
  from: Date | null
  to: Date | null
  enabled?: boolean
}

export function useHistorySessions({ from, to, enabled = true }: UseHistorySessionsOptions) {
  const { user, settingsReady, timerReady, timerSyncError } = useUser()
  const userId = user?.id

  const fromIso = from?.toISOString() ?? null
  const toIso = to?.toISOString() ?? null

  const ready = settingsReady && (timerReady || !!timerSyncError)
  const query = useQuery({
    queryKey: queryKeys.sessionsHistoryRange(userId, fromIso, toIso),
    enabled: enabled && !!userId && ready,
    gcTime: !fromIso && !toIso ? 0 : 60_000,
    queryFn: ({ signal }) => fetchSessionRows(fromIso, toIso, signal),
  })

  return {
    sessions: enabled ? (query.data ?? []) : [],
    isLoading: (enabled && !!userId && !ready) || query.isLoading,
    error: query.error,
  }
}
