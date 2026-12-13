import { readAllFlowtime } from '@/lib/flowtimeApi'
import type { SessionWithTask } from '@/types'

// The sessions RPC orders by started_at and id across pages. Both logs show newest first.
export async function fetchSessionRows(
  from: string | null,
  to: string | null,
  signal: AbortSignal
) {
  const rows = await readAllFlowtime<SessionWithTask>(
    'sessions',
    {
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    },
    signal
  )
  return rows.reverse()
}
