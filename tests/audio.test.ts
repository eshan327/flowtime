import assert from 'node:assert/strict'
import test from 'node:test'
import { playDoneChime, prepareChimeAudio, scheduleDoneChime } from '../src/lib/audio.ts'

class FakeAudioContext extends EventTarget {
  state = 'running'
  currentTime = 10
  destination = {}
  notes: { starts: number[]; stops: number[]; end: () => void }[] = []
  constructor() {
    super()
    contexts.push(this)
  }
  resume() {
    this.state = 'running'
    this.dispatchEvent(new Event('statechange'))
    return Promise.resolve()
  }
  suspend() {
    this.state = 'suspended'
    this.dispatchEvent(new Event('statechange'))
    return Promise.resolve()
  }
  createOscillator() {
    const oscillator = {
      onended: () => {},
      connect() {},
      disconnect() {},
      frequency: { setValueAtTime() {} },
      start(time: number) {
        note.starts.push(time)
      },
      stop(time = 0) {
        note.stops.push(time)
      },
    }
    const note = { starts: [] as number[], stops: [] as number[], end: () => oscillator.onended() }
    this.notes.push(note)
    return oscillator
  }
  createGain() {
    return {
      connect() {},
      disconnect() {},
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
    }
  }
}
const contexts: FakeAudioContext[] = []
Object.defineProperty(globalThis, 'window', {
  value: { AudioContext: FakeAudioContext },
  configurable: true,
})

test('the audio clock schedules expiry without waiting for a page tick; cancellation stops pending notes', (t) => {
  t.mock.method(Date, 'now', () => 1000)
  const cancel = scheduleDoneChime(new Date(61000), 'classic-rise')!
  const ctx = contexts.at(-1)!
  assert.equal(ctx.notes.length, 3)
  assert.equal(ctx.notes[0].starts[0], 70)
  cancel()
  assert.ok(ctx.notes.every((note) => note.stops.at(-1) === 0))
  assert.equal(contexts.length, 1)
})

test('expired restored timers stay silent and normal expiry cleanup lets the chime finish', (t) => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const ctx = contexts.at(-1)!
  const count = ctx.notes.length
  assert.equal(scheduleDoneChime(new Date(999), 'classic-rise'), undefined)
  assert.equal(ctx.notes.length, count)
  const cancel = scheduleDoneChime(new Date(2000), 'gentle-bell')!
  const notes = ctx.notes.slice(count)
  now = 2000
  cancel()
  assert.equal(notes.length, 2)
  assert.ok(notes.every((note) => note.stops.length === 1))
  notes.forEach((note) => note.end())
  assert.equal(ctx.state, 'suspended')
})

test('suspended audio re-arms only before the deadline and never chimes on a late return', (t) => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const ctx = contexts.at(-1)!
  const cancel = scheduleDoneChime(new Date(11000), 'classic-rise')!
  const originalNotes = ctx.notes.slice(-3)
  ctx.state = 'suspended'
  ctx.dispatchEvent(new Event('statechange'))
  assert.ok(originalNotes.every((note) => note.stops.at(-1) === 0))
  now = 5000
  prepareChimeAudio()
  assert.equal(ctx.notes.at(-3)!.starts[0], 16)
  ctx.state = 'suspended'
  ctx.dispatchEvent(new Event('statechange'))
  const count = ctx.notes.length
  now = 12000
  prepareChimeAudio()
  assert.equal(ctx.notes.length, count)
  cancel()
})

test('unlocking and repeated gestures leave idle audio suspended; previews release it after the final note', async () => {
  prepareChimeAudio()
  await Promise.resolve()
  const ctx = contexts.at(-1)!
  assert.equal(ctx.state, 'suspended')
  prepareChimeAudio()
  assert.equal(ctx.state, 'suspended')
  playDoneChime('gentle-bell')
  await Promise.resolve()
  assert.equal(ctx.state, 'running')
  const notes = ctx.notes.slice(-2)
  notes[0].end()
  assert.equal(ctx.state, 'running')
  notes[1].end()
  assert.equal(ctx.state, 'suspended')
})

test('finishing one preview does not suspend another chime that is still playing', async () => {
  const ctx = contexts.at(-1)!
  const count = ctx.notes.length
  playDoneChime('classic-rise')
  playDoneChime('gentle-bell')
  await Promise.resolve()
  const notes = ctx.notes.slice(count)
  assert.equal(notes.length, 5)
  notes.slice(0, 3).forEach((note) => note.end())
  assert.equal(ctx.state, 'running')
  notes.slice(3).forEach((note) => note.end())
  assert.equal(ctx.state, 'suspended')
})

test('visible breaks leave audio asleep until near expiry, but hide arms it ahead of suspension', (t) => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const timers = new Map<number, () => void>()
  const window = Object.assign(new EventTarget(), {
    AudioContext: FakeAudioContext,
    setTimeout: (callback: () => void, delay: number) => {
      timers.set(delay, callback)
      return delay
    },
    clearTimeout: (id: number) => timers.delete(id),
  })
  Object.defineProperty(globalThis, 'window', { value: window, configurable: true })
  Object.assign(globalThis, { document })
  const ctx = contexts.at(-1)!
  const count = ctx.notes.length
  const cancelled = scheduleDoneChime(new Date(61000), 'classic-rise')!
  assert.equal(ctx.state, 'suspended')
  assert.equal(ctx.notes.length, count)
  cancelled()
  assert.equal(timers.size, 0)
  const cancel = scheduleDoneChime(new Date(61000), 'classic-rise')!
  now = 58000
  timers.get(57000)!()
  assert.equal(ctx.notes.length, count + 3)
  assert.equal(ctx.notes.at(-3)!.starts[0], 13)
  cancel()
  assert.equal(ctx.state, 'suspended')
  const background = scheduleDoneChime(new Date(118000), 'gentle-bell')!
  document.visibilityState = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(timers.size, 0)
  assert.equal(ctx.notes.length, count + 5)
  assert.equal(ctx.notes.at(-2)!.starts[0], 70)
  now += 10_000
  document.visibilityState = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(ctx.state, 'suspended')
  assert.equal(timers.size, 1)
  assert.ok(timers.has(47000))
  document.visibilityState = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(ctx.notes.length, count + 7)
  assert.equal(ctx.notes.at(-2)!.starts[0], 60)
  background()
  assert.equal(timers.size, 0)
  assert.equal(ctx.state, 'suspended')
})
