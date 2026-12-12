import type { TimerPhase } from '@/features/timer/stores/timerStore'
import { Coffee, Play, SkipForward } from 'lucide-react'
import { Button } from '@/components/ui/Button'

interface TimerControlsProps {
  phase: TimerPhase
  canStartWork: boolean
  onStartWork: () => void
  onStopWork: () => void
  onSkipBreak: () => void
}

export function TimerControls({
  phase,
  canStartWork,
  onStartWork,
  onStopWork,
  onSkipBreak,
}: TimerControlsProps) {
  if (phase === 'working') {
    return (
      <Button
        className="h-14 w-full max-w-[408px] gap-3 rounded-[14px] text-lg font-semibold lg:text-xl"
        onClick={onStopWork}
        variant="filled"
      >
        <Coffee className="h-5 w-5" />
        Done, take a break
      </Button>
    )
  }

  if (phase === 'breaking') {
    return (
      <Button
        className="h-14 w-full max-w-[408px] gap-3 rounded-[14px] text-lg font-semibold lg:text-xl"
        onClick={onSkipBreak}
        variant="outlined"
      >
        <SkipForward className="h-5 w-5" />
        Skip break
      </Button>
    )
  }

  return (
    <Button
      className="h-14 w-full max-w-[408px] gap-3 rounded-[14px] text-lg font-semibold lg:text-xl"
      disabled={!canStartWork}
      onClick={onStartWork}
      variant={canStartWork ? 'filled' : 'outlined'}
    >
      <Play className="h-5 w-5" fill="currentColor" />
      Start working
    </Button>
  )
}
