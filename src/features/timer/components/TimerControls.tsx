import type { TimerPhase } from '@/features/timer/stores/timerStore'
import { Coffee, Play, SkipForward } from 'lucide-react'
import { Button } from '@/components/ui/Button'

interface TimerControlsProps {
  phase: TimerPhase
  canStartWork: boolean
  showShortcut: boolean
  onStartWork: () => void
  onStopWork: () => void
  onSkipBreak: () => void
}

export function TimerControls({
  phase,
  canStartWork,
  showShortcut,
  onStartWork,
  onStopWork,
  onSkipBreak,
}: TimerControlsProps) {
  const working = phase === 'working'
  const breaking = phase === 'breaking'
  const disabled = !working && !breaking && !canStartWork
  const Icon = working ? Coffee : breaking ? SkipForward : Play

  return (
    <Button
      aria-keyshortcuts={showShortcut && !disabled ? 'Space' : undefined}
      className="relative h-14 w-full max-w-[440px] gap-3 rounded-[14px] text-lg font-semibold"
      disabled={disabled}
      onClick={working ? onStopWork : breaking ? onSkipBreak : onStartWork}
      variant={breaking || disabled ? 'outlined' : 'filled'}
    >
      <Icon className="h-5 w-5" fill={Icon === Play ? 'currentColor' : 'none'} />
      {working ? 'Done, take a break' : breaking ? 'Skip break' : 'Start working'}
      {showShortcut && !disabled ? (
        <kbd
          aria-hidden="true"
          className="absolute right-4 hidden rounded-md border border-current px-2 py-0.5 font-sans text-xs font-medium opacity-60 md:block"
        >
          Space
        </kbd>
      ) : null}
    </Button>
  )
}
