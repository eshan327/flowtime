import { useMemo } from 'react'
import { useUser } from '@/context/UserContext'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { DONE_CHIME_OPTIONS, playDoneChime } from '@/lib/audio'
import {
  sanitizeBreakDivisor,
  sanitizeChimeId,
  useTimerSettingsStore,
} from '@/features/timer/stores/timerSettingsStore'

interface TimerSettingsModalProps {
  isOpen: boolean
  onClose: () => void
}

function ToggleRow({
  checked,
  label,
  onChange,
}: {
  checked: boolean
  label: string
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-5 py-3.5">
      <span className="text-sm text-ink-primary">{label}</span>

      <input
        checked={checked}
        className="peer sr-only"
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <span className="relative h-5 w-9 shrink-0 rounded-full bg-surface-hover transition-colors duration-150 after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-ink-secondary after:transition-transform after:duration-150 peer-checked:bg-accent-primary peer-checked:after:translate-x-4 peer-checked:after:bg-surface-sidebar peer-focus-visible:ring-2 peer-focus-visible:ring-accent-primary peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface-panel" />
    </label>
  )
}

export function TimerSettingsModal({ isOpen, onClose }: TimerSettingsModalProps) {
  const { settingsReady, settingsSyncError } = useUser()
  const timezone = useTimerSettingsStore((s) => s.timezone)
  const setTimezone = useTimerSettingsStore((s) => s.setTimezone)
  const syncPending = useTimerSettingsStore((state) => state.syncPending)
  const breakDivisor = useTimerSettingsStore((state) => state.breakDivisor)
  const chimeEnabled = useTimerSettingsStore((state) => state.chimeEnabled)
  const chimeId = useTimerSettingsStore((state) => state.chimeId)
  const focusModeLock = useTimerSettingsStore((state) => state.focusModeLock)
  const shortcutsEnabled = useTimerSettingsStore((state) => state.shortcutsEnabled)
  const setBreakDivisor = useTimerSettingsStore((state) => state.setBreakDivisor)
  const setChimeEnabled = useTimerSettingsStore((state) => state.setChimeEnabled)
  const setChimeId = useTimerSettingsStore((state) => state.setChimeId)
  const setFocusModeLock = useTimerSettingsStore((state) => state.setFocusModeLock)
  const setShortcutsEnabled = useTimerSettingsStore((state) => state.setShortcutsEnabled)
  const resetSettings = useTimerSettingsStore((state) => state.resetSettings)
  const timeZones = useMemo(
    () =>
      [...new Set([timezone, 'UTC', ...Intl.supportedValuesOf('timeZone')])].map((zone) => (
        <option key={zone}>{zone}</option>
      )),
    [timezone]
  )

  const selectedChime =
    DONE_CHIME_OPTIONS.find((option) => option.id === sanitizeChimeId(chimeId)) ??
    DONE_CHIME_OPTIONS[0]

  return (
    <Modal className="max-w-lg" isOpen={isOpen} onClose={onClose} title="Timer settings">
      <div>
        <p className="mb-3 text-sm text-ink-secondary" role="status">
          {!settingsReady
            ? 'Loading settings...'
            : settingsSyncError
              ? 'Settings saved on this device. Server sync will retry when connected.'
              : syncPending
                ? 'Saving settings...'
                : 'Settings synced.'}
        </p>
        <fieldset disabled={!settingsReady}>
          <label className="mb-4 block text-sm">
            Time zone
            <select
              aria-label="Time zone"
              className="mt-2 h-10 w-full rounded-lg border border-surface-border bg-surface-panel px-3"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {timeZones}
            </select>
          </label>
          <div className="flex items-center justify-between gap-4 border-b border-surface-border-subtle pb-4">
            <label htmlFor="break-divisor" className="text-sm">
              Work minutes per break minute
              <span className="mt-1 block text-xs text-ink-tertiary">
                Applies to your next focus session.
              </span>
            </label>
            <Input
              id="break-divisor"
              containerClassName="w-20 shrink-0"
              className="h-10 text-center tabular-nums"
              defaultValue={String(breakDivisor)}
              inputMode="numeric"
              key={breakDivisor}
              onBlur={(event) => {
                const value = Number(event.currentTarget.value)
                const next =
                  Number.isInteger(value) && value > 0 ? sanitizeBreakDivisor(value) : breakDivisor
                event.currentTarget.value = String(next)
                if (next !== breakDivisor) setBreakDivisor(next)
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                event.currentTarget.blur()
              }}
              type="text"
            />
          </div>

          <div className="divide-y divide-surface-border-subtle">
            <ToggleRow
              checked={focusModeLock}
              label="Focus mode lock"
              onChange={setFocusModeLock}
            />

            <ToggleRow
              checked={shortcutsEnabled}
              label="Keyboard shortcuts"
              onChange={setShortcutsEnabled}
            />

            <ToggleRow
              checked={chimeEnabled}
              label="Break completion chime"
              onChange={setChimeEnabled}
            />

            <div className="py-4">
              <label className="block text-sm" htmlFor="chime-sound">
                Chime sound
              </label>

              <div className="mt-2 flex gap-2">
                <select
                  className="h-10 min-w-0 flex-1 rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-ink-primary outline-none transition-colors duration-150 focus:border-accent-primary focus:ring-2 focus:ring-accent-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!chimeEnabled}
                  id="chime-sound"
                  onChange={(event) => setChimeId(sanitizeChimeId(event.target.value))}
                  value={selectedChime.id}
                >
                  {DONE_CHIME_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>

                <Button
                  disabled={!chimeEnabled}
                  onClick={() => {
                    playDoneChime(selectedChime.id)
                  }}
                  size="md"
                  variant="outlined"
                >
                  Preview
                </Button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-surface-border-subtle pt-4">
            <Button onClick={resetSettings} variant="ghost">
              Reset defaults
            </Button>
            <Button onClick={onClose} variant="filled">
              Done
            </Button>
          </div>
        </fieldset>
      </div>
    </Modal>
  )
}
