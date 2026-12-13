export type ChimeOptionId = 'classic-rise' | 'gentle-bell' | 'bright-glock' | 'zen-gong'

export interface ChimeOption {
  id: ChimeOptionId
  name: string
  description: string
}

export const DEFAULT_DONE_CHIME_ID: ChimeOptionId = 'classic-rise'

export const DONE_CHIME_OPTIONS: ChimeOption[] = [
  {
    id: 'classic-rise',
    name: 'Classic Rise',
    description: 'Original 3-note rising chime. Bright and clear.',
  },
  {
    id: 'gentle-bell',
    name: 'Gentle Bell',
    description: 'Soft two-note bell for a subtler break ending cue.',
  },
  {
    id: 'bright-glock',
    name: 'Bright Glock',
    description: 'Crisp glockenspiel-style ping that cuts through background noise.',
  },
  {
    id: 'zen-gong',
    name: 'Zen Gong',
    description: 'Lower, calmer tone with a longer tail.',
  },
]

interface ChimeNote {
  frequency: number
  startOffset: number
  duration: number
  gain: number
  waveform: OscillatorType
}

const CHIME_NOTE_MAP: Record<ChimeOptionId, ChimeNote[]> = {
  'classic-rise': [
    { frequency: 528, startOffset: 0, duration: 0.35, gain: 0.24, waveform: 'sine' },
    { frequency: 660, startOffset: 0.14, duration: 0.35, gain: 0.22, waveform: 'sine' },
    { frequency: 792, startOffset: 0.28, duration: 0.5, gain: 0.2, waveform: 'sine' },
  ],
  'gentle-bell': [
    { frequency: 493.88, startOffset: 0, duration: 0.45, gain: 0.2, waveform: 'triangle' },
    { frequency: 587.33, startOffset: 0.2, duration: 0.6, gain: 0.17, waveform: 'triangle' },
  ],
  'bright-glock': [
    { frequency: 659.25, startOffset: 0, duration: 0.2, gain: 0.22, waveform: 'square' },
    { frequency: 783.99, startOffset: 0.12, duration: 0.2, gain: 0.2, waveform: 'square' },
    { frequency: 987.77, startOffset: 0.24, duration: 0.28, gain: 0.16, waveform: 'square' },
  ],
  'zen-gong': [
    { frequency: 329.63, startOffset: 0, duration: 0.9, gain: 0.18, waveform: 'sine' },
    { frequency: 392, startOffset: 0.22, duration: 0.8, gain: 0.14, waveform: 'sine' },
  ],
}

let audioContext: AudioContext | null = null
let audioPrepared = false
let activeChimes = 0

function getChimeAudioContext() {
  if (typeof window === 'undefined') return null
  const AudioContextClass =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextClass) return null
  if (!audioContext || audioContext.state === 'closed') {
    audioContext = new AudioContextClass({ latencyHint: 'playback' })
    audioPrepared = false
  }
  return audioContext
}

export function prepareChimeAudio(): void {
  const ctx = getChimeAudioContext()
  if (!ctx || (audioPrepared && (activeChimes === 0 || ctx.state === 'running'))) return
  void ctx
    .resume()
    .then(() => {
      audioPrepared = true
      suspendIdleAudio(ctx)
    })
    .catch(() => undefined)
}

function suspendIdleAudio(ctx: AudioContext) {
  if (activeChimes === 0 && ctx.state === 'running') {
    void ctx
      .suspend()
      .then(() => {
        if (activeChimes > 0) return ctx.resume()
      })
      .catch(() => undefined)
  }
}

function retainChime(ctx: AudioContext) {
  activeChimes++
  let released = false
  return () => {
    if (released) return
    released = true
    activeChimes--
    suspendIdleAudio(ctx)
  }
}

function playNotes(
  ctx: AudioContext,
  chimeId: ChimeOptionId,
  startAt: number,
  onFinished: () => void
) {
  const notes = CHIME_NOTE_MAP[chimeId] ?? CHIME_NOTE_MAP[DEFAULT_DONE_CHIME_ID]
  let ended = 0
  let cancelled = false
  const oscillators = notes.map((note) => {
    const oscillator = ctx.createOscillator()
    const gainNode = ctx.createGain()
    oscillator.connect(gainNode)
    gainNode.connect(ctx.destination)
    const noteStart = startAt + note.startOffset
    const noteEnd = noteStart + note.duration
    oscillator.type = note.waveform
    oscillator.frequency.setValueAtTime(note.frequency, noteStart)
    gainNode.gain.setValueAtTime(note.gain, noteStart)
    gainNode.gain.exponentialRampToValueAtTime(0.001, noteEnd)
    oscillator.onended = () => {
      oscillator.disconnect()
      gainNode.disconnect()
      if (!cancelled && ++ended === notes.length) onFinished()
    }
    oscillator.start(noteStart)
    oscillator.stop(noteEnd)
    return oscillator
  })
  return () => {
    cancelled = true
    oscillators.forEach((oscillator) => oscillator.stop())
  }
}

export function playDoneChime(chimeId: ChimeOptionId = DEFAULT_DONE_CHIME_ID): void {
  const ctx = getChimeAudioContext()
  if (!ctx) return
  const release = retainChime(ctx)
  void ctx
    .resume()
    .then(() => playNotes(ctx, chimeId, ctx.currentTime, release))
    .catch(release)
}

// Avoid running a silent audio graph throughout a visible break. Arm immediately
// when leaving the page so Safari can play the notes even if JS timers are paused.
const CHIME_LEAD_MS = 3000

export function scheduleDoneChime(deadline: Date, chimeId: ChimeOptionId) {
  const leadTime = deadline.getTime() - CHIME_LEAD_MS
  if (leadTime <= Date.now() || typeof document === 'undefined')
    return armDoneChime(deadline, chimeId)

  let timeout: number | undefined
  let cancel: (() => void) | undefined
  const arm = () => {
    window.clearTimeout(timeout)
    cancel ??= armDoneChime(deadline, chimeId)
  }
  const update = () => {
    const delay = leadTime - Date.now()
    if (delay <= 0 || document.visibilityState !== 'visible') return arm()
    // A quick tab switch should not leave the audio graph awake for the rest of a long break.
    cancel?.()
    cancel = undefined
    window.clearTimeout(timeout)
    timeout = window.setTimeout(arm, delay)
  }
  update()
  document.addEventListener('visibilitychange', update)
  window.addEventListener('pagehide', arm)
  window.addEventListener('pageshow', update)
  return () => {
    window.clearTimeout(timeout)
    document.removeEventListener('visibilitychange', update)
    window.removeEventListener('pagehide', arm)
    window.removeEventListener('pageshow', update)
    cancel?.()
  }
}

function armDoneChime(deadline: Date, chimeId: ChimeOptionId) {
  if (deadline.getTime() <= Date.now()) return
  const ctx = getChimeAudioContext()
  if (!ctx) return
  const release = retainChime(ctx)
  let finished = false
  let cancelNotes: (() => void) | undefined
  const finish = () => {
    if (finished) return
    finished = true
    ctx.removeEventListener('statechange', schedule)
    release()
  }
  const schedule = () => {
    if (finished) return
    cancelNotes?.()
    cancelNotes = undefined
    const remaining = (deadline.getTime() - Date.now()) / 1000
    if (ctx.state === 'running' && remaining > 0) {
      cancelNotes = playNotes(ctx, chimeId, ctx.currentTime + remaining, finish)
    } else if (remaining <= 0 || ctx.state === 'closed') {
      finish()
    }
  }
  schedule()
  // Audio time pauses on suspension: re-arm against wall time, never replay an expired break.
  ctx.addEventListener('statechange', schedule)
  if (ctx.state !== 'running') void ctx.resume().catch(() => undefined)
  return () => {
    ctx.removeEventListener('statechange', schedule)
    // A normal timer tick marks the break done while the scheduled notes are still ringing.
    if (Date.now() < deadline.getTime() || ctx.state !== 'running' || !cancelNotes) {
      cancelNotes?.()
      finish()
    }
  }
}
