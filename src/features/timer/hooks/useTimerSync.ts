import { calibrateServerClock, serverClock } from '@/features/timer/lib/serverClock'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { createInitialTimerState, useTimerStore } from '@/features/timer/stores/timerStore'
import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import {
  createTimerCommandQueue,
  isTimerConflict,
  predictTimer,
  readTimerJournal,
  removeTimerCommand,
  storeTimerCommand,
  timerJournalPrefix,
  type CommandState,
  type TimerAction,
  type TimerJournalEntry,
} from '@/features/timer/lib/timerCommands'
import { readFlowtime, commandFlowtime } from '@/lib/flowtimeApi'
import { queryClient } from '@/lib/queryClient'
import { queryKeys } from '@/lib/queryKeys'
import { startVisiblePolling } from '@/lib/visiblePolling'
import type { TaskWithCategory } from '@/types'
interface ServerTimer {
  state: CommandState
  revision: string | null
  server_time: string
}
export const useTimerCommandStatus = create<{
  pending: number
  conflicts: TimerJournalEntry[]
  error: string | null
}>(() => ({ pending: 0, conflicts: [], error: null }))
let active: {
  send: (
    action: TimerAction,
    taskId?: string | null,
    expectedRevision?: string | null
  ) => Promise<void>
  sync: () => Promise<void>
} | null = null
export async function sendTimerCommand(
  action: TimerAction,
  taskId?: string | null,
  expectedRevision?: string | null
) {
  try {
    if (!active) throw new Error('Loading your timer.')
    await active.send(action, taskId, expectedRevision)
  } catch (error) {
    useTimerCommandStatus.setState({
      error: error instanceof Error ? error.message : 'Timer command failed.',
    })
  }
}
export async function retryTimerCommands() {
  await active?.sync()
}
export function discardTimerConflicts(entries: TimerJournalEntry[]) {
  for (const entry of entries) removeTimerCommand(entry)
  void active?.sync()
}
export function serializeTimer(): CommandState {
  return JSON.parse(JSON.stringify(useTimerStore.getState()))
}
export function applyServerTimer(timer: ServerTimer, userId: string, pending = false) {
  if (useTimerStore.getState().ownerUserId && useTimerStore.getState().ownerUserId !== userId)
    return
  const source = timer.state,
    initial = createInitialTimerState()
  const s = { ...initial }
  for (const key of Object.keys(initial) as (keyof typeof initial)[]) {
    if (['ownerUserId', 'syncRevision', 'syncPending'].includes(key) || !(key in source)) continue
    const value = (source as unknown as Record<string, unknown>)[key]
    if (
      key === 'runBreakDivisor' &&
      value !== null &&
      (typeof value !== 'number' || !Number.isInteger(value) || value < 1)
    )
      throw new Error('Invalid server break divisor.')
    if (key === 'phase' && !['idle', 'working', 'breaking', 'done'].includes(String(value)))
      throw new Error('Invalid server timer phase.')
    if (
      typeof initial[key] === 'number' &&
      (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    )
      throw new Error('Invalid server timer duration.')
    if (typeof initial[key] === 'boolean' && typeof value !== 'boolean')
      throw new Error('Invalid server timer flag.')
    if (
      initial[key] === null &&
      value !== null &&
      typeof value !== 'string' &&
      key !== 'runBreakDivisor'
    )
      throw new Error('Invalid server timer field.')
    Object.assign(s, { [key]: value })
  }
  const startedAt = source.startedAt ? new Date(source.startedAt) : null,
    breakEndAt = source.breakEndAt ? new Date(source.breakEndAt) : null
  if (
    (startedAt && Number.isNaN(startedAt.getTime())) ||
    (breakEndAt && Number.isNaN(breakEndAt.getTime()))
  )
    throw new Error('Invalid server timer timestamp.')
  if ((source.phase === 'working' && !startedAt) || (source.phase === 'breaking' && !breakEndAt))
    throw new Error('Missing server timer timestamp.')
  const current = useTimerStore.getState()
  if (
    current.ownerUserId === userId &&
    current.syncRevision === timer.revision &&
    current.syncPending === pending
  )
    return
  useTimerStore.setState({
    ...s,
    ownerUserId: userId,
    syncRevision: timer.revision,
    syncPending: pending,
    startedAt,
    breakEndAt,
  })
}
export function useTimerSync(userId: string | undefined) {
  const [status, setStatus] = useState<{ userId?: string; ready: boolean; error: unknown }>({
    ready: false,
    error: null,
  })
  useEffect(() => {
    if (!userId) return
    let stopped = false,
      ready = false
    let lastIdleRevision: string | null | undefined
    function updateStatus(error: unknown = null, journal = readTimerJournal(userId!)) {
      if (stopped) return
      const conflicts = journal.filter((entry) => entry.conflict)
      const pending = journal.length - conflicts.length
      const previousStatus = useTimerCommandStatus.getState()
      if (
        pending !== previousStatus.pending ||
        conflicts.length !== previousStatus.conflicts.length ||
        conflicts.some(
          (entry, i) =>
            entry.id !== previousStatus.conflicts[i].id ||
            entry.conflict !== previousStatus.conflicts[i].conflict
        )
      ) {
        useTimerCommandStatus.setState({ pending, conflicts })
      }
      const { phase, syncRevision } = useTimerStore.getState()
      const idle = (phase === 'idle' || phase === 'done') && !pending && !error
      // Back off only after the idle revision stays unchanged. Actions still read before writing.
      polling.setDelay(!idle ? 15_000 : syncRevision === lastIdleRevision ? 60_000 : 30_000)
      lastIdleRevision = idle ? syncRevision : undefined
      setStatus((previous) =>
        previous.userId === userId && previous.ready === ready && previous.error === error
          ? previous
          : { userId, ready, error }
      )
    }
    async function refresh({
      freshRequestId,
      journal,
    }: {
      freshRequestId?: string
      journal?: TimerJournalEntry[]
    } = {}) {
      if (stopped) return
      let historyChanged = false
      try {
        if (navigator.onLine === false) throw new Error('Offline')
        let freshTimer: ServerTimer | undefined
        const batch = (journal ?? readTimerJournal(userId!)).filter((entry) => !entry.conflict)
        for (const entry of batch) {
          try {
            const timer = await commandFlowtime<ServerTimer>('timer', { ...entry.input }, entry.id)
            if (stopped) return
            removeTimerCommand(entry)
            // Fresh writes are applied below. Replays also need a read for newer remote changes.
            if (entry.id === freshRequestId) freshTimer = timer
            else if (entry === batch.at(-1) && !readTimerJournal(userId!).some((e) => !e.conflict))
              applyServerTimer(timer, userId!)
            // Only a command leaving a work segment can add to session history.
            if (entry.before.phase === 'working') historyChanged = true
          } catch (error) {
            if (stopped) return
            if (!isTimerConflict(error)) throw error
            for (const pending of readTimerJournal(userId!)) {
              if (!pending.conflict)
                storeTimerCommand({ ...pending, conflict: (error as { message: string }).message })
            }
            break
          }
        }
        // A newly committed command already returns the authoritative state and clock.
        const timer = freshTimer ?? (await readFlowtime<ServerTimer>('timer'))
        if (stopped) return
        calibrateServerClock(timer.server_time)
        const current = useTimerStore.getState()
        if (timer.revision !== current.syncRevision) historyChanged = true
        if (!ready) {
          if (
            current.syncPending &&
            !readTimerJournal(userId!).length &&
            current.ownerUserId === userId &&
            current.startedAt
          ) {
            const before = serializeTimer()
            const id = crypto.randomUUID()
            const input = {
              action: 'stop_work' as const,
              expected_revision: current.syncRevision,
              next_revision: crypto.randomUUID(),
              occurred_at: new Date().toISOString(),
            }
            const predicted =
              before.phase === 'working'
                ? predictTimer(before, input, null, useTimerSettingsStore.getState())
                : { state: before, segments: [] }
            storeTimerCommand({
              id,
              userId: userId!,
              queuedAt: new Date().toISOString(),
              input,
              before,
              after: predicted.state,
              segments: predicted.segments,
              conflict: 'A timer action from the previous browser version needs review.',
            })
          }
        }
        const remaining = readTimerJournal(userId!)
        // Unchanged polls still calibrate time. Skip rebuilding the same validated snapshot.
        if (
          (!ready || current.syncPending || current.syncRevision !== timer.revision) &&
          !remaining.some((e) => !e.conflict)
        )
          applyServerTimer(timer, userId!)
        ready = true
        updateStatus(null, remaining)
        if (useTimerCommandStatus.getState().error) useTimerCommandStatus.setState({ error: null })
      } catch (error) {
        ready = ready || useTimerStore.getState().ownerUserId === userId
        try {
          updateStatus(error)
        } catch (storageError) {
          const message =
            storageError instanceof Error
              ? storageError.message
              : 'Local timer storage is unavailable.'
          useTimerCommandStatus.setState({ error: message })
          setStatus({ userId, ready: false, error: storageError })
        }
      } finally {
        // One refresh per replay batch, including when a later write failed.
        if (!stopped && historyChanged)
          void queryClient.invalidateQueries({ queryKey: queryKeys.sessions(userId) })
      }
    }
    const queue = createTimerCommandQueue(refresh)
    const sync = queue.sync
    const controller = {
      sync,
      send: (action: TimerAction, taskId?: string | null, expectedRevision?: string | null) =>
        queue.send(async () => {
          if (stopped) return
          // Compare after earlier clicks have settled so a quick A → B → A is preserved.
          if (action === 'select_task' && taskId === useTimerStore.getState().selectedTaskId) return
          // Refresh before a new online action so ChatGPT changes do not use a stale revision.
          const journal = readTimerJournal(userId!)
          if (navigator.onLine !== false && !journal.some((entry) => !entry.conflict))
            await refresh({ journal })
          if (stopped) return
          // The action belongs to the timer shown when the user clicked or expiry was scheduled.
          if (
            expectedRevision !== undefined &&
            useTimerStore.getState().syncRevision !== expectedRevision
          )
            return
          if (
            readTimerJournal(userId!).some((e) => e.conflict) &&
            !['stop_work', 'skip_break', 'finish_break', 'acknowledge_runaway'].includes(action)
          )
            throw new Error('Review the offline conflict before controlling the timer.')
          const current = useTimerStore.getState(),
            before = serializeTimer(),
            settings = useTimerSettingsStore.getState()
          const selectedId = taskId === undefined ? before.selectedTaskId : taskId
          const tasks = queryClient.getQueryData<TaskWithCategory[]>(queryKeys.tasks(userId)) ?? []
          const task = tasks.find((t) => t.id === selectedId)
          if (
            ['select_task', 'start_work'].includes(action) &&
            selectedId &&
            (!task ||
              task.completed_at ||
              task.deleted_at ||
              task.categories?.deleted_at ||
              task.categories?.archived_at)
          )
            throw new Error('Select an available task.')
          const target = task
            ? {
                selectedTaskId: task.id,
                selectedTaskName: task.name,
                selectedTaskColor: task.categories?.color ?? task.color,
                selectedCategoryId: task.category_id,
                selectedCategoryName: task.categories?.name ?? null,
                selectedCategoryColor: task.categories?.color ?? null,
              }
            : null
          const clock = serverClock()
          const input = {
            action,
            expected_revision: current.syncRevision,
            next_revision: crypto.randomUUID(),
            occurred_at: new Date(clock.now).toISOString(),
            ...(taskId !== undefined ? { task_id: taskId } : {}),
          }
          const predicted = predictTimer(before, input, target, settings)
          const entry: TimerJournalEntry = {
            id: crypto.randomUUID(),
            userId: userId!,
            queuedAt: new Date().toISOString(),
            input,
            before,
            after: predicted.state,
            segments: predicted.segments,
          }
          storeTimerCommand(entry)
          applyServerTimer(
            {
              state: predicted.state,
              revision: input.next_revision,
              server_time: input.occurred_at,
            },
            userId!,
            true
          )
          // Persist immediately, but only show recovery for actions left after a sync attempt.
          if (useTimerCommandStatus.getState().error)
            useTimerCommandStatus.setState({ error: null })
          if (navigator.onLine === false) updateStatus(new Error('Offline'))
          else await refresh({ freshRequestId: entry.id })
        }),
    }
    active = controller
    const polling = startVisiblePolling(sync, 15_000)
    if (navigator.onLine === false) void sync()
    const syncOtherTab = (event: StorageEvent) => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return
      if (event.key === null || event.key.startsWith(timerJournalPrefix(userId))) void sync()
    }
    window.addEventListener('storage', syncOtherTab)
    return () => {
      stopped = true
      if (active === controller) active = null
      polling.stop()
      window.removeEventListener('storage', syncOtherTab)
    }
  }, [userId])
  return {
    timerReady: !!userId && status.userId === userId && status.ready,
    timerSyncError: status.userId === userId ? status.error : null,
  }
}
