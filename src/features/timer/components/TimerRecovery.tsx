import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { useUser } from '@/context/UserContext'
import {
  useTimerCommandStatus,
  retryTimerCommands,
  discardTimerConflicts,
} from '@/features/timer/hooks/useTimerSync'
import {
  recoveryGroups,
  type TimerJournalEntry,
  type LocalSegment,
} from '@/features/timer/lib/timerCommands'
import { commandFlowtime, readAllFlowtime, readFlowtime } from '@/lib/flowtimeApi'
import { queryClient } from '@/lib/queryClient'
import { queryKeys } from '@/lib/queryKeys'
import type { Session } from '@/types'

export function TimerRecovery() {
  const { user } = useUser()
  const { pending, conflicts } = useTimerCommandStatus()
  const [review, setReview] = useState<{
    entries: TimerJournalEntry[]
    revisions: Record<string, string>
    timerRevision: string | null
    open: boolean
    segments: LocalSegment[]
    covered: number
    activeOverlap: boolean
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function inspect(group: ReturnType<typeof recoveryGroups>[number]) {
    setBusy(true)
    setError(null)
    try {
      const candidates = group.segments
      const revisions = await readFlowtime<Record<string, string>>('revisions')
      const serverTimer = await readFlowtime<{
        revision: string | null
        state: { phase: string; startedAt: string | null; runStartedAt?: string }
      }>('timer')
      let activeOverlap = false
      const remainder: LocalSegment[] = []
      let covered = 0
      for (const candidate of candidates) {
        if (
          serverTimer.state.phase === 'working' &&
          Date.parse(serverTimer.state.runStartedAt ?? serverTimer.state.startedAt ?? '') <
            Date.parse(candidate.ended_at)
        )
          activeOverlap = true
        const existing = await readAllFlowtime<Session>('sessions', {
          from: candidate.started_at,
          to: candidate.ended_at,
          trash: 'include',
        })
        let intervals = [
          { start: Date.parse(candidate.started_at), end: Date.parse(candidate.ended_at) },
        ]
        for (const saved of existing) {
          const a = Date.parse(saved.started_at),
            b = Date.parse(saved.ended_at)
          intervals = intervals.flatMap((part) =>
            b <= part.start || a >= part.end
              ? [part]
              : [
                  { start: part.start, end: Math.min(a, part.end) },
                  { start: Math.max(b, part.start), end: part.end },
                ].filter((p) => p.end > p.start)
          )
        }
        covered +=
          candidate.work_seconds -
          intervals.reduce((sum, p) => sum + Math.floor((p.end - p.start) / 1000), 0)
        remainder.push(
          ...intervals
            .map((p) => ({
              ...candidate,
              id: crypto.randomUUID(),
              started_at: new Date(p.start).toISOString(),
              ended_at: new Date(p.end).toISOString(),
              work_seconds: Math.floor((p.end - p.start) / 1000),
              break_seconds: 0,
            }))
            .filter((p) => p.work_seconds > 0)
        )
      }
      setReview({
        ...group,
        revisions,
        timerRevision: serverTimer.revision,
        segments: remainder,
        covered,
        activeOverlap,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : (e as { message: string }).message)
    } finally {
      setBusy(false)
    }
  }
  async function importWork() {
    if (!review || !user) return
    setBusy(true)
    setError(null)
    try {
      await commandFlowtime(
        'recover_sessions',
        {
          expected_revisions: review.revisions,
          expected_timer_revision: review.timerRevision,
          operations: review.segments.map(({ task_name: _taskName, ...s }) => ({
            ...s,
            action: 'create',
            notes: 'Recovered offline work, reviewed and entered manually.',
          })),
        },
        review.entries.at(-1)!.id
      )
      discardTimerConflicts(review.entries)
      setReview(null)
      await queryClient.invalidateQueries({ queryKey: queryKeys.sessions(user.id) })
    } catch (e) {
      if ((e as { code?: string }).code === '40001') setReview(null)
      setError((e as { message: string }).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-4 w-full space-y-2 text-sm empty:hidden">
      {pending > 0 ? (
        <p role="status">
          {pending} timer {pending === 1 ? 'action' : 'actions'} saved on this device.{' '}
          <Button size="sm" variant="ghost" onClick={() => void retryTimerCommands()}>
            Retry sync
          </Button>
        </p>
      ) : null}
      {recoveryGroups(conflicts).map((group) => (
        <div className="rounded-lg border border-amber-700/50 p-3" key={group.entries[0].id}>
          <p>Offline work needs review: {group.entries[0].conflict}</p>
          <Button size="sm" loading={busy} onClick={() => void inspect(group)}>
            Compare with saved history
          </Button>
        </div>
      ))}
      {error && !review ? (
        <p role="alert" className="text-red-300">
          {error}
        </p>
      ) : null}
      <Modal isOpen={!!review} onClose={() => setReview(null)} title="Review offline work">
        {review ? (
          <div className="space-y-4">
            <p>
              The server timer is authoritative. {review.covered} seconds are already represented in
              saved history and will not be imported again.
            </p>
            {review.open ? (
              <p role="alert">
                No stop was recorded for{' '}
                {review.entries.at(-1)!.after.selectedTaskName ?? 'this task'} starting{' '}
                {new Date(
                  review.entries.at(-1)!.after.segmentStartedAt ??
                    review.entries.at(-1)!.input.occurred_at
                ).toLocaleString()}
                . Enter the actual interval in History before discarding this action.
              </p>
            ) : null}
            {review.segments.map((s) => (
              <p key={s.id}>
                {s.task_name ?? 'Work'}: {new Date(s.started_at).toLocaleString()} –{' '}
                {new Date(s.ended_at).toLocaleString()} ({s.work_seconds} seconds).
              </p>
            ))}
            <p>
              Import only work you actually performed. Recovery creates marked manual entries; it
              does not rewrite saved attribution. Use History to correct an existing entry.
            </p>
            {review.activeOverlap ? (
              <p role="alert">
                Stop the server timer before importing overlapping local work, then compare again.
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-red-300">
                {error}
              </p>
            ) : null}
            {review.segments.length && !review.activeOverlap ? (
              <Button loading={busy} onClick={() => void importWork()}>
                Confirm and import listed work
              </Button>
            ) : null}
            <Button
              disabled={busy}
              variant="outlined"
              onClick={() => {
                if (
                  window.confirm(
                    'Discard the reviewed local actions and keep saved server history?'
                  )
                ) {
                  discardTimerConflicts(review.entries)
                  setReview(null)
                }
              }}
            >
              Keep server history and discard local action
            </Button>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
