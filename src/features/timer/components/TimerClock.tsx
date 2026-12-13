import { useClockSeconds } from '@/features/timer/hooks/useTimer'
import { getBreakSeconds } from '@/features/timer/stores/timerSettingsStore'
import type { TimerPhase } from '@/features/timer/stores/timerStore'
import { formatClock } from '@/lib/formatting'

interface TimerClockProps {
  phase: TimerPhase
  breakDivisor: number
  breakTotal: number
  accentColor: string
}

// Build the two static SVG paths once for all clock instances.
function ticks(major: boolean) {
  let path = ''
  for (let i = 0; i < 60; i++) {
    if ((i % 5 === 0) !== major) continue
    const angle = (i * Math.PI) / 30
    const point = (r: number) =>
      (200 + r * Math.sin(angle)).toFixed(2) + ' ' + (200 - r * Math.cos(angle)).toFixed(2)
    path += 'M' + point(182) + 'L' + point(major ? 164 : 174)
  }
  return path
}
const dialMarks = (
  <g stroke="currentColor">
    <path d={ticks(true)} strokeWidth="2.5" />
    <path d={ticks(false)} />
  </g>
)

export function TimerClock({ phase, breakDivisor, breakTotal, accentColor }: TimerClockProps) {
  const seconds = useClockSeconds()
  const clock = formatClock(seconds)
  const working = phase === 'working'
  const breaking = phase === 'breaking'
  const progress = breaking && breakTotal > 0 ? Math.max(0, 1 - seconds / breakTotal) : 0
  const accent = working || breaking ? accentColor : 'rgb(var(--accent-primary))'

  return (
    <div className="timer-dial relative mx-auto flex aspect-square shrink-0 items-center justify-center">
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="0 0 400 400">
        <circle
          cx="200"
          cy="200"
          r="192"
          fill={accent}
          fillOpacity="0.055"
          stroke={breaking ? 'rgb(var(--surface-border))' : accent}
          strokeWidth="2"
        />
        {dialMarks}
        {breaking ? (
          <circle
            cx="200"
            cy="200"
            r="192"
            fill="none"
            pathLength="1"
            stroke={accent}
            strokeDasharray={`${progress} 1`}
            strokeWidth="3"
            transform="rotate(-90 200 200)"
          />
        ) : null}
        <circle
          cx="200"
          cy="8"
          r="6.5"
          fill={accent}
          transform={`rotate(${360 * progress} 200 200)`}
        />
      </svg>
      <p className="absolute bottom-[64%] pl-[0.36em] text-[clamp(11px,3.7cqw,17px)] font-semibold uppercase tracking-[0.36em] text-accent-primary">
        {breaking ? 'Recover' : 'Focus'}
      </p>
      <p
        role="timer"
        className={`relative whitespace-nowrap font-extralight leading-none tabular-nums tracking-[-0.008em] ${clock.length > 5 ? 'text-[15.5cqw]' : 'text-[24cqw]'}`}
      >
        {clock}
      </p>
      {working || breaking ? (
        <div className="absolute top-[65%] flex flex-col items-center gap-0.5 text-center">
          <p className="text-[clamp(12px,3.5cqw,16px)] text-ink-secondary">
            {working ? 'Break earned' : 'Total break'}
          </p>
          <p className="text-[6.5cqw] font-medium leading-tight tabular-nums text-accent-primary">
            {formatClock(working ? getBreakSeconds(seconds, breakDivisor) : breakTotal)}
          </p>
        </div>
      ) : null}
    </div>
  )
}
