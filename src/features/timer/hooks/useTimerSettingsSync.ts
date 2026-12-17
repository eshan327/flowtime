import { useEffect, useState } from 'react'
import { withRequestTimeout } from '@/lib/requestTimeout'
import { createTimerSync } from '@/features/timer/lib/timerSync'
import { sanitizeSettings, useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { supabase } from '@/lib/supabaseClient'
import { commandFlowtime } from '@/lib/flowtimeApi'
import { startVisiblePolling } from '@/lib/visiblePolling'

export function useTimerSettingsSync(userId: string | undefined) {
  const [status, setStatus] = useState<{ userId?: string; ready: boolean; error: unknown }>({
    ready: false,
    error: null,
  })

  useEffect(() => {
    if (!userId) return
    useTimerSettingsStore.getState().initializeForUser(userId)
    let applying = false
    const controller = createTimerSync({
      getLocal: () => {
        const state = useTimerSettingsStore.getState()
        return {
          snapshot: JSON.stringify(sanitizeSettings({ ...state })),
          revision: state.syncRevision,
          pending: state.syncPending,
        }
      },
      setLocal: (settings) => {
        if (useTimerSettingsStore.getState().ownerUserId !== userId) return
        applying = true
        try {
          useTimerSettingsStore.setState({
            ...sanitizeSettings(JSON.parse(settings.snapshot)),
            syncRevision: settings.revision,
            syncPending: settings.pending,
          })
        } finally {
          applying = false
        }
      },
      read: async () => {
        if (navigator.onLine === false) throw new Error('Offline')
        const { data, error } = await withRequestTimeout((signal) =>
          supabase
            .from('user_settings')
            .select(
              'timezone,break_divisor,chime_enabled,chime_id,focus_mode_lock,shortcuts_enabled,revision'
            )
            .eq('user_id', userId)
            .abortSignal(signal)
            .maybeSingle()
        )
        if (error) throw error
        return data
          ? {
              snapshot: JSON.stringify(
                sanitizeSettings({
                  timezone: data.timezone,
                  breakDivisor: data.break_divisor,
                  chimeEnabled: data.chime_enabled,
                  chimeId: data.chime_id,
                  focusModeLock: data.focus_mode_lock,
                  shortcutsEnabled: data.shortcuts_enabled,
                })
              ),
              revision: data.revision,
              pending: false,
            }
          : null
      },
      write: async (settings, expectedRevision) => {
        const state = sanitizeSettings(JSON.parse(settings.snapshot))
        const saved = await commandFlowtime<{ revision: string }>(
          'settings',
          {
            expected_revision: expectedRevision,
            timezone: state.timezone,
            break_divisor: state.breakDivisor,
            chime_enabled: state.chimeEnabled,
            chime_id: state.chimeId,
            focus_mode_lock: state.focusModeLock,
            shortcuts_enabled: state.shortcutsEnabled,
          },
          settings.revision!
        )
        return saved.revision
      },
      onStatus: (error) => {
        if (useTimerSettingsStore.getState().ownerUserId === userId) {
          polling.setDelay(error ? 60_000 : 180_000)
          setStatus((previous) =>
            previous.userId === userId && previous.ready && previous.error === error
              ? previous
              : { userId, ready: true, error }
          )
        }
      },
    })
    const unsubscribe = useTimerSettingsStore.subscribe((state, previous) => {
      if (applying || state.ownerUserId !== userId) return
      if (
        !state.syncPending ||
        (state.timezone === previous.timezone &&
          state.breakDivisor === previous.breakDivisor &&
          state.chimeEnabled === previous.chimeEnabled &&
          state.chimeId === previous.chimeId &&
          state.focusModeLock === previous.focusModeLock &&
          state.shortcutsEnabled === previous.shortcutsEnabled)
      )
        return
      void controller.sync()
    })
    const polling = startVisiblePolling(controller.sync, 180_000, 30_000)
    if (navigator.onLine === false) void controller.sync()
    return () => {
      controller.stop()
      unsubscribe()
      polling.stop()
    }
  }, [userId])

  return {
    settingsReady: !!userId && status.userId === userId && status.ready,
    settingsSyncError: status.userId === userId ? status.error : null,
  }
}
