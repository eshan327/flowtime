import { lazy, Suspense, useCallback, useContext, useMemo, useState } from 'react'
import { CalendarDays, CloudUpload, Settings2, X } from 'lucide-react'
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
  const canStartWork = Boolean(selectedTask && selectedTaskIsSelectable)

  const todaySummary = useTodaySummary()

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
    if (timerReady) void sendTimerCommand('stop_work')
  }, [timerReady])
  const handleStartWork = useCallback(() => {
    if (timerReady && canStartWork) void sendTimerCommand('start_work')
  }, [timerReady, canStartWork])
  const handleSkipBreak = useCallback(() => {
    if (timerReady) void sendTimerCommand('skip_break')
  }, [timerReady])

  useTimerKeyboardShortcuts({
    enabled: timerReady && shortcutsEnabled,
    phase,
    canStartWork,
    overlaysOpen: isSettingsOpen,
    onStartWork: handleStartWork,
    onStopWork: handleStopWork,
    onSkipBreak: handleSkipBreak,
    onOpenSettings: () => setIsSettingsOpen(true),
  })

  return (
    <section className="mx-auto flex w-full max-w-[800px] flex-col items-center">
      <div className="timer-panel w-full">
        <div className="mx-auto flex w-full max-w-[648px] items-center gap-3">
          <TaskSelector
            disabled={!timerReady || (focusModeLock && phase === 'working')}
            isLoading={tasksLoading}
            label="Active task"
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
            className="h-16 w-14 shrink-0 rounded-xl border border-ink-tertiary/60 bg-surface-panel/25 sm:w-16"
            onClick={() => setIsSettingsOpen(true)}
            size="icon"
            title="Timer settings"
            variant="ghost"
          >
            <Settings2 className="h-6 w-6" strokeWidth={1.75} />
          </Button>
        </div>

        {!timerReady || timerSyncError ? (
          <p className="mx-auto mt-3 max-w-2xl text-sm text-ink-secondary" role="status">
            {!user && !authLoading
              ? 'Sign in from Account to sync your timer.'
              : timerSyncError
                ? 'Reconnecting to your timer. Reload if this continues.'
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

        <div className="timer-workspace mt-5 flex flex-col items-center">
          <TimerClock
            accentColor={selectedTaskColor}
            breakDivisor={phase === 'working' ? (runDivisor ?? breakDivisor) : breakDivisor}
            breakTotal={breakTotal}
            key={phase}
            phase={phase}
          />

          <div className="mt-5 flex w-full justify-center">
            <fieldset disabled={!timerReady} className="flex w-full justify-center">
              <TimerControls
                canStartWork={canStartWork}
                onSkipBreak={handleSkipBreak}
                onStartWork={handleStartWork}
                onStopWork={handleStopWork}
                phase={phase}
              />
            </fieldset>
          </div>

          {shortcutsEnabled &&
          timerReady &&
          (canStartWork || phase === 'working' || phase === 'breaking') ? (
            <p className="mt-4 hidden items-center gap-2.5 text-base text-ink-tertiary md:flex">
              <kbd className="rounded-md border border-ink-tertiary/70 px-2.5 py-0.5 font-sans text-base text-ink-primary">
                Space
              </kbd>
              {phase === 'working'
                ? 'to take a break'
                : phase === 'breaking'
                  ? 'to skip break'
                  : 'to start'}
            </p>
          ) : null}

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
                  void sendTimerCommand('acknowledge_runaway')
                }}
                size="icon"
                variant="ghost"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : null}
        </div>

        <div className="timer-summary mx-auto mt-7 flex min-h-12 w-full items-center justify-center divide-x divide-surface-border border-t border-surface-border pt-5 text-center text-sm text-ink-secondary sm:mt-8 sm:pt-6 sm:text-base lg:text-xl">
          {todaySummary.isError ? (
            <p className="col-span-3 text-red-300">Unable to load today's summary.</p>
          ) : todaySummary.isPending && user && !todaySummary.isPaused ? (
            <div className="col-span-3 flex items-center justify-center gap-2">
              <Spinner />
              <span>Loading today...</span>
            </div>
          ) : (
            <>
              <span className="flex items-center gap-2 px-4 font-medium text-ink-primary sm:px-5 lg:px-10">
                <CalendarDays className="hidden h-5 w-5 sm:block" />
                Today
              </span>
              <span className="flex flex-col items-center gap-x-1.5 px-4 sm:flex-row sm:px-5 lg:px-10">
                <strong className="text-lg font-semibold tabular-nums text-ink-primary sm:text-xl lg:text-2xl">
                  {todaySummary.data?.count ?? 0}
                </strong>
                {todaySummary.data?.count === 1 ? 'session' : 'sessions'}
              </span>
              <span className="flex flex-col items-center gap-x-1.5 px-4 sm:flex-row sm:px-5 lg:px-10">
                <strong className="whitespace-nowrap text-lg font-semibold tabular-nums text-ink-primary sm:text-xl lg:text-2xl">
                  {formatDuration(todaySummary.data?.totalWorkSeconds ?? 0)}
                </strong>
                focus
              </span>
            </>
          )}
        </div>
      </div>

      {isSettingsOpen ? (
        <Suspense fallback={<Spinner />}>
          <TimerSettingsModal isOpen onClose={() => setIsSettingsOpen(false)} />
        </Suspense>
      ) : null}
    </section>
  )
}
