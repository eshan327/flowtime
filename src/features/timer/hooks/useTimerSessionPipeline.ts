import { createContext, useCallback, useEffect, useState } from 'react'
import { useSessionSave } from '@/features/sessions/hooks/useSessionSave'
import {
  getQueuedSessionCount,
  getQueuedSessions,
  removeQueuedSession,
} from '@/features/sessions/lib/sessionOutbox'

// Drain sessions left by older clients. New timer actions use the command journal.
interface UseTimerSessionPipelineOptions {
  userId?: string
}

export function useTimerSessionPipeline({ userId }: UseTimerSessionPipelineOptions) {
  const saveSession = useSessionSave()
  const mutateSession = saveSession.mutateAsync
  const [queuedSessionCount, setQueuedSessionCount] = useState(0)
  const [lastSaveQueued, setLastSaveQueued] = useState(false)
  const [outboxError, setOutboxError] = useState<unknown>(null)

  const refreshQueuedSessionCount = useCallback(async () => {
    const count = userId ? await getQueuedSessionCount(userId) : 0
    setQueuedSessionCount(count)
    if (count === 0) setLastSaveQueued(false)
  }, [userId])

  const flushQueuedSessions = useCallback(async () => {
    if (!userId) return false
    const queuedSessions = await getQueuedSessions(userId)
    setOutboxError(null)
    setQueuedSessionCount(queuedSessions.length)
    if (!queuedSessions.length) {
      setLastSaveQueued(false)
      return false
    }

    for (const queuedSession of queuedSessions) {
      try {
        await mutateSession(queuedSession.payload)
        await removeQueuedSession(queuedSession.id)
      } catch {
        setLastSaveQueued(true)
        break
      }
    }

    await refreshQueuedSessionCount()
    return true
  }, [mutateSession, refreshQueuedSessionCount, userId])

  const retryLastSessionSave = useCallback(async () => {
    try {
      if (await flushQueuedSessions()) return
      if (!saveSession.isError || !saveSession.variables) return
      await mutateSession(saveSession.variables)
      setLastSaveQueued(false)
    } catch {
      setLastSaveQueued(true)
      // The mutation retains the error so the retry control remains visible.
    }
  }, [flushQueuedSessions, mutateSession, saveSession.isError, saveSession.variables])

  useEffect(() => {
    if (!userId) return

    const handleOnline = () => {
      void flushQueuedSessions().catch(setOutboxError)
    }

    // Another tab may have drained the queue while this page was in the background.
    const refreshOnReturn = () => {
      if (document.visibilityState === 'visible')
        void refreshQueuedSessionCount().catch(setOutboxError)
    }
    const initialSyncTimeout = window.setTimeout(() => {
      if (navigator.onLine) handleOnline()
      else void refreshQueuedSessionCount().catch(setOutboxError)
    }, 0)

    document.addEventListener('visibilitychange', refreshOnReturn)
    window.addEventListener('online', handleOnline)
    return () => {
      window.clearTimeout(initialSyncTimeout)
      document.removeEventListener('visibilitychange', refreshOnReturn)
      window.removeEventListener('online', handleOnline)
    }
  }, [flushQueuedSessions, refreshQueuedSessionCount, userId])

  return {
    saveSession,
    retryLastSessionSave,
    queuedSessionCount,
    lastSaveQueued,
    outboxError,
  }
}

export const TimerSessionContext = createContext<ReturnType<typeof useTimerSessionPipeline> | null>(
  null
)
