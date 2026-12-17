import { lazy, Suspense, useCallback, useContext, useMemo, useState } from 'react'
import { CloudUpload, Settings2, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { TaskSelector } from '@/features/timer/components/TaskSelector'
import { TimerClock } from '@/features/timer/components/TimerClock'
import { TimerControls } from '@/features/timer/components/TimerControls'
import { useTimerKeyboardShortcuts } from '@/features/timer/hooks/useTimerKeyboardShortcuts'
import { TimerSessionContext } from '@/features/timer/hooks/useTimerSessionPipeline'
import { useTodaySummary } from '@/features/timer/hooks/useTodaySummary'
import { useTimerSettingsStore } from '@/features/timer/stores/timerSettingsStore'
import { useTimerStore } from '@/features/timer/stores/timerStore'
import { useTasks } from '@/features/tasks/hooks/useTasks'
import { DEFAULT_TASK_COLOR } from '@/features/tasks/constants'
import { useUser } from '@/context/UserContext'
import { getErrorMessage } from '@/lib/errorMessages'
import { formatDuration } from '@/lib/formatting'
import { sendTimerCommand, useTimerCommandStatus } from '@/features/timer/hooks/useTimerSync'
import { resolveTimerTask } from '@/features/timer/lib/timerTask'
import { TimerRecovery } from '@/features/timer/components/TimerRecovery'

const loadTimerSettings = () => import('@/features/timer/components/TimerSettingsModal')
const TimerSettingsModal = lazy(() =>
  loadTimerSettings().then((mod) => ({ default: mod.TimerSettingsModal }))
)

export function TimerPage() {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)

  const { user, authLoading, timerReady, timerSyncError } = useUser()
  const { activeTasks: tasks, addTask, isLoading: tasksLoading, error: tasksError } = useTasks()

  const { breakDivisor, focusModeLock, shortcutsEnabled } = useTimerSettingsStore(
    useShallow((state) => ({
      breakDivisor: state.breakDivisor,
      focusModeLock: state.focusModeLock,
      shortcutsEnabled: state.shortcutsEnabled,
    }))
  )

  const timer = useTimerStore(
    useShallow((state) => ({
      phase: state.phase,
      revision: state.syncRevision,
      breakTotal: state.breakTotal,
      selectedTaskId: state.selectedTaskId,
      selectedTaskName: state.selectedTaskName,
      selectedTaskColor: state.selectedTaskColor,
      runawayDetected: state.runawayDetected,
    }))
  )

  const { phase, breakTotal, selectedTaskId, runawayDetected } = timer

  const { saveSession, retryLastSessionSave, queuedSessionCount, lastSaveQueued, outboxError } =
    useContext(TimerSessionContext)!

  const selectedTask = tasks.find((task) => task.id === selectedTaskId)
  const selectedTaskIsSelectable = selectedTask
    ? selectedTask.category_id === null || selectedTask.categories?.archived_at === null
    : false
  const displayedTask = resolveTimerTask(timer, selectedTaskIsSelectable ? selectedTask : undefined)
  const selectedTaskColor = displayedTask?.color ?? DEFAULT_TASK_COLOR
  const canStartWork = selectedTaskIsSelectable && !runawayDetected

  const { data: today, isError: summaryError } = useTodaySummary()

  const selectableTasks = useMemo(
    () =>
      tasks.filter(
        (task) =>
          task.category_id === null || (task.categories && task.categories.archived_at === null)
      ),
    [tasks]
  )

  const runDivisor = useTimerStore((s) => s.runBreakDivisor)
  const commandError = useTimerCommandStatus((state) => state.error)
  const handleStopWork = useCallback(() => {
    if (timerReady) void sendTimerCommand('stop_work', undefined, timer.revision)
  }, [timerReady, timer.revision])
  const handleStartWork = useCallback(() => {
    if (timerReady && canStartWork) void sendTimerCommand('start_work', undefined, timer.revision)
  }, [timerReady, canStartWork, timer.revision])
  const handleSkipBreak = useCallback(() => {
    if (timerReady) void sendTimerCommand('skip_break', undefined, timer.revision)
  }, [timerReady, timer.revision])

  const openSettings = useCallback(() => setIsSettingsOpen(true), [])
  useTimerKeyboardShortcuts({
    enabled: timerReady && shortcutsEnabled,
    phase,
    canStartWork,
    overlaysOpen: isSettingsOpen,
    onStartWork: handleStartWork,
    onStopWork: handleStopWork,
    onSkipBreak: handleSkipBreak,
    onOpenSettings: openSettings,
  })

  return (
    <section className="mx-auto flex w-full max-w-[800px] flex-col items-center">
      <div className="timer-panel w-full">
        <div className="mx-auto flex w-full max-w-[460px] items-center gap-2.5">
          <TaskSelector
            canClear={phase !== 'working'}
            disabled={!timerReady || (focusModeLock && phase === 'working')}
            isLoading={tasksLoading}
            onQuickAddTask={async (name) => {
              const createdTask = await addTask.mutateAsync({ name, categoryId: null })
              return createdTask.id
            }}
            onSelectTask={(taskId) => {
              void sendTimerCommand('select_task', taskId)
            }}
            selectedTaskId={displayedTask?.id ?? null}
            selectedTaskName={displayedTask?.name}
            selectedTaskColor={displayedTask?.color}
            shortcutsBlocked={isSettingsOpen}
            shortcutsEnabled={shortcutsEnabled}
            tasks={selectableTasks}
          />

          <Button
            aria-label="Timer settings"
            onFocus={() => void loadTimerSettings().catch(() => undefined)}
            onMouseEnter={() => void loadTimerSettings().catch(() => undefined)}
            className="h-[52px] w-[52px] shrink-0 rounded-xl border border-surface-border bg-surface-panel/50"
            onClick={openSettings}
            size="icon"
            title="Timer settings"
            variant="ghost"
          >
            <Settings2 className="h-5 w-5" strokeWidth={1.75} />
          </Button>
        </div>

        {!timerReady || timerSyncError ? (
          <p className="mx-auto mt-3 max-w-2xl text-sm text-ink-secondary" role="status">
            {!user && !authLoading
              ? 'Sign in from Account to sync your timer.'
              : timerSyncError
                ? navigator.onLine === false
                  ? 'Offline. Timer actions stay on this device until you reconnect.'
                  : 'Reconnecting to your timer. Reload if this continues.'
                : 'Loading your timer...'}
            {timerSyncError ? (
              <Button size="sm" variant="ghost" onClick={() => window.location.reload()}>
                Reload
              </Button>
            ) : null}
          </p>
        ) : null}

        {tasksError ? (
          <p className="mx-auto mt-3 max-w-2xl rounded-lg border border-red-300/40 bg-red-950/20 px-3 py-2 text-sm text-red-200">
            {getErrorMessage(tasksError, 'Unable to load tasks right now.')}
          </p>
        ) : null}

        <div className="timer-workspace mt-6 sm:mt-8 flex flex-col items-center">
          <TimerClock
            accentColor={selectedTaskColor}
            breakDivisor={phase === 'working' ? (runDivisor ?? breakDivisor) : breakDivisor}
            breakTotal={breakTotal}
            key={phase}
            phase={phase}
          />

          <fieldset disabled={!timerReady} className="mt-6 flex w-full justify-center sm:mt-8">
            <TimerControls
              canStartWork={canStartWork}
              onSkipBreak={handleSkipBreak}
              onStartWork={handleStartWork}
              onStopWork={handleStopWork}
              phase={phase}
              showShortcut={shortcutsEnabled && timerReady}
            />
          </fieldset>

          {commandError ? (
            <p role="alert" className="mt-3 text-sm text-red-300">
              {commandError}
            </p>
          ) : null}
          <TimerRecovery />
          {queuedSessionCount > 0 ? (
            <div
              aria-live="polite"
              className="mt-5 flex w-full items-center justify-center gap-2 text-sm text-ink-secondary"
              role="status"
            >
              <CloudUpload className="h-4 w-4 text-accent-primary" />
              <span>
                {lastSaveQueued ? 'Saved offline' : 'Syncing'} · {queuedSessionCount}{' '}
                {queuedSessionCount === 1 ? 'session' : 'sessions'} pending
              </span>
              <Button
                className="h-auto px-1 py-0 text-xs"
                loading={saveSession.isPending}
                onClick={retryLastSessionSave}
                size="sm"
                variant="ghost"
              >
                Retry
              </Button>
            </div>
          ) : null}

          {saveSession.isError && queuedSessionCount === 0 && saveSession.variables ? (
            <div
              className="mt-4 w-full rounded-lg border border-red-300/40 bg-red-950/20 px-3 py-2 text-sm text-red-200"
              role="alert"
            >
              <div className="flex items-start justify-between gap-3">
                <p>
                  Couldn't save or queue this session. You focused for{' '}
                  {formatDuration(saveSession.variables.work_seconds)}.
                </p>
                <div className="flex shrink-0 items-center gap-1">
                  <Button onClick={retryLastSessionSave} size="sm" variant="outlined">
                    Retry
                  </Button>
                  <Button
                    aria-label="Dismiss save error"
                    className="p-0 transition hover:bg-red-900/40"
                    onClick={() => saveSession.reset()}
                    size="icon"
                    variant="ghost"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {outboxError ? (
            <p className="mt-2 text-xs text-red-300" role="alert">
              Offline storage is unavailable. Keep this page open until the session saves.
            </p>
          ) : null}

          {runawayDetected ? (
            <div className="mx-auto mt-8 flex w-full max-w-2xl items-start justify-between gap-3 rounded-lg border border-amber-700/40 bg-amber-900/20 px-3 py-2 text-sm text-amber-200">
              <p>Looks like you left the timer running. We capped this session at 6 hours.</p>
              <Button
                aria-label="Dismiss runaway warning"
                className="p-0 transition hover:bg-amber-900/40"
                onClick={() => {
                  void sendTimerCommand('acknowledge_runaway', undefined, timer.revision)
                }}
                size="icon"
                variant="ghost"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : null}
        </div>

        <p className="timer-summary mt-5 min-h-6 text-center text-sm leading-6 text-ink-tertiary sm:text-base">
          {today && today.count > 0 ? (
            <>
              <span className="font-medium tabular-nums text-ink-secondary">
                {today.totalWorkSeconds < 60
                  ? `${today.totalWorkSeconds}s`
                  : formatDuration(today.totalWorkSeconds)}
              </span>{' '}
              focused today{' '}
              <span aria-hidden="true" className="mx-1.5">
                ·
              </span>{' '}
              <span className="whitespace-nowrap">
                <span className="font-medium tabular-nums text-ink-secondary">{today.count}</span>{' '}
                {today.count === 1 ? 'session' : 'sessions'}
              </span>
            </>
          ) : summaryError ? (
            'Couldn’t load today’s summary.'
          ) : null}
        </p>
      </div>

      {isSettingsOpen ? (
        <Suspense fallback={<Spinner />}>
          <TimerSettingsModal isOpen onClose={() => setIsSettingsOpen(false)} />
        </Suspense>
      ) : null}
    </section>
  )
}
