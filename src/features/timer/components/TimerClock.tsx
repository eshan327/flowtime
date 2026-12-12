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

// Reuse the same SVG elements on each tick.
const dialMarks = (
  <g stroke="currentColor">
    {Array.from({ length: 60 }, (_, i) => (
      <path
        key={i}
        d={i % 5 === 0 ? 'M200 18v18' : 'M200 18v8'}
        strokeWidth={i % 5 === 0 ? 2.5 : 1}
        transform={`rotate(${i * 6} 200 200)`}
      />
    ))}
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
