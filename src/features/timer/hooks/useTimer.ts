import { timerNow, serverClock } from '@/features/timer/lib/serverClock'
import { useEffect, useState } from 'react'
import { MAX_SESSION_SECONDS, useTimerStore } from '@/features/timer/stores/timerStore'
import type { TimerState } from '@/features/timer/stores/timerStore'
import { prepareChimeAudio, scheduleDoneChime } from '@/lib/audio'
import { sendTimerCommand } from './useTimerSync'
import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'

function timerDeadline(state: TimerState) {
  if (state.phase === 'breaking') return state.breakEndAt?.getTime()
  if (state.phase !== 'working' || !state.startedAt) return
  const start = state.runStartedAt ? Date.parse(state.runStartedAt) : state.startedAt.getTime()
  if (Number.isFinite(start)) return start + MAX_SESSION_SECONDS * 1000
}

// Keep the display clock in the dial. Ticking the persisted store also runs every
// subscriber and serializes the session, even when localStorage writes are skipped.
export function useClockSeconds() {
  const deadline = useTimerStore(timerDeadline)
  const working = useTimerStore((state) => state.phase === 'working')
  const [secondsLeft, setSecondsLeft] = useState(() =>
    deadline === undefined ? 0 : Math.ceil((deadline - timerNow()) / 1000)
  )

  useEffect(() => {
    if (deadline === undefined) return
    let timeout: number | undefined
    const tick = () => {
      window.clearTimeout(timeout)
      if (document.visibilityState !== 'visible') return
      // Align to the next displayed second, even after suspension or a slow frame.
      const remaining = Math.ceil(deadline - timerNow())
      setSecondsLeft(Math.ceil(remaining / 1000))
      if (remaining > 0) timeout = window.setTimeout(tick, remaining % 1000 || 1000)
    }
    tick()
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('pageshow', tick)
    return () => {
      window.clearTimeout(timeout)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('pageshow', tick)
    }
  }, [deadline])

  if (deadline === undefined) return 0
  const remaining = Math.max(0, secondsLeft)
  return working ? Math.max(0, MAX_SESSION_SECONDS - remaining) : remaining
}

export function useTimer(enabled: boolean) {
  const chimeEnabled = useTimerSettingsStore((state) => state.chimeEnabled)
  const chimeId = useTimerSettingsStore((state) => state.chimeId)
  const phase = useTimerStore((state) => state.phase)
  const revision = useTimerStore((state) => state.syncRevision)
  const deadline = useTimerStore(timerDeadline)

  useEffect(() => {
    if (!enabled || !chimeEnabled) return
    // Unlock audio during a user gesture, before the browser goes into the background.
    document.addEventListener('pointerdown', prepareChimeAudio)
    document.addEventListener('keydown', prepareChimeAudio)
    return () => {
      document.removeEventListener('pointerdown', prepareChimeAudio)
      document.removeEventListener('keydown', prepareChimeAudio)
    }
  }, [enabled, chimeEnabled])

  useEffect(() => {
    if (!enabled || !chimeEnabled || phase !== 'breaking' || deadline === undefined) return
    if (serverClock().uncertain) return
    return scheduleDoneChime(new Date(Date.now() + deadline - timerNow()), chimeId)
  }, [enabled, chimeEnabled, phase, deadline, chimeId])

  // The six-hour cap and break expiry must still run without a visible dial.
  useEffect(() => {
    if (!enabled || deadline === undefined) return
    let timeout: number | undefined
    let pending = false
    let stopped = false
    const checkDeadline = () => {
      if (pending || stopped) return
      window.clearTimeout(timeout)
      const remaining = Math.ceil(deadline - timerNow())
      if (remaining > 0) {
        timeout = window.setTimeout(checkDeadline, remaining)
        return
      }
      pending = true
      const action = phase === 'working' ? 'stop_work' : 'finish_break'
      void sendTimerCommand(action, undefined, revision).then(() => {
        pending = false
        // The command's preflight read may have corrected the clock after sleep.
        if (!stopped && timerNow() < deadline) checkDeadline()
      })
    }
    checkDeadline()
    document.addEventListener('visibilitychange', checkDeadline)
    window.addEventListener('pageshow', checkDeadline)
    return () => {
      stopped = true
      window.clearTimeout(timeout)
      document.removeEventListener('visibilitychange', checkDeadline)
      window.removeEventListener('pageshow', checkDeadline)
    }
  }, [enabled, phase, revision, deadline])
}
