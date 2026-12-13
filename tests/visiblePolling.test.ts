import assert from 'node:assert/strict'
import test from 'node:test'
import { startVisiblePolling } from '../src/lib/visiblePolling.ts'

test('polling stops while hidden or offline, refreshes on return, and cleans up its listeners', () => {
  let expectedDelay = 15_000
  const intervals = new Map<number, () => void>()
  let id = 0
  const window = Object.assign(new EventTarget(), {
    setInterval: (callback: () => void, delay: number) => {
      assert.equal(delay, expectedDelay)
      intervals.set(++id, callback)
      return id
    },
    clearInterval: (key: number) => intervals.delete(key),
  })
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const navigator = { onLine: true }
  Object.assign(globalThis, { window, document })
  Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true })
  let reads = 0
  const polling = startVisiblePolling(() => reads++, 15_000)
  assert.equal(reads, 1)
  assert.equal(intervals.size, 1)
  intervals.values().next().value!()
  assert.equal(reads, 2)
  document.visibilityState = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(intervals.size, 0)
  window.dispatchEvent(new Event('focus'))
  assert.equal(reads, 2)
  document.visibilityState = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(reads, 3)
  navigator.onLine = false
  window.dispatchEvent(new Event('offline'))
  assert.equal(intervals.size, 0)
  window.dispatchEvent(new Event('pageshow'))
  assert.equal(reads, 3)
  navigator.onLine = true
  window.dispatchEvent(new Event('online'))
  assert.equal(reads, 4)
  assert.equal(intervals.size, 1)
  window.dispatchEvent(new Event('pageshow'))
  window.dispatchEvent(new Event('focus'))
  assert.equal(reads, 4)
  expectedDelay = 30_000
  polling.setDelay(expectedDelay)
  assert.equal(reads, 4)
  assert.equal(intervals.size, 1)
  intervals.values().next().value!()
  assert.equal(reads, 5)
  polling.stop()
  assert.equal(intervals.size, 0)
  window.dispatchEvent(new Event('focus'))
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(reads, 5)
})

test('fresh settings survive rapid tab switches and reconnect still refreshes immediately', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const window = Object.assign(new EventTarget(), { setInterval: () => 1, clearInterval() {} })
  Object.assign(globalThis, { document, window })
  let calls = 0
  const polling = startVisiblePolling(() => calls++, 180_000, 30_000)
  const toggle = () => {
    document.visibilityState = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    document.visibilityState = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
  }
  now = 5000
  toggle()
  assert.equal(calls, 1)
  now = 31000
  toggle()
  assert.equal(calls, 2)
  window.dispatchEvent(new Event('offline'))
  window.dispatchEvent(new Event('online'))
  assert.equal(calls, 3)
  polling.stop()
})
