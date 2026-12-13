import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { predictTimer } from '../src/features/timer/lib/timerCommands.ts'
import { resolveTimerTask } from '../src/features/timer/lib/timerTask.ts'

const stored = new Map([
  [
    'flowtime-timer-settings',
    JSON.stringify({ version: 2, state: { breakDivisor: 8, chimeId: 'zen-gong' } }),
  ],
])
let writes = 0
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes++
      stored.set(key, value)
    },
    removeItem: (key: string) => stored.delete(key),
  },
})
Object.assign(globalThis, { window: { localStorage } })
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(
      specifier.startsWith('@/')
        ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
        : specifier,
      context
    )
  },
})
const { useTimerStore: timer } = await import('../src/features/timer/stores/timerStore.ts')
const {
  useTimerSettingsStore: settings,
  sanitizeSettings,
  sanitizeBreakDivisor,
} = await import('../src/features/timer/stores/timerSettingsStore.ts')
hooks.deregister()

test('timer actions persist, ticks do not, and reload preserves the session and work snapshot', async (t) => {
  t.mock.method(Date, 'now', () => 1760000000000)
  const id = crypto.randomUUID()
  timer.setState({
    ownerUserId: 'user',
    sessionId: id,
    selectedTaskId: 'task',
    phase: 'working',
    startedAt: new Date(Date.now() - 120000),
  })
  const count = writes
  timer.setState({ workSeconds: 120 })
  assert.equal(writes, count)
  await timer.persist.rehydrate()
  const restored = timer.getState()
  assert.equal(restored.sessionId, id)
  assert.equal(restored.workSeconds, 120)
  assert.equal(resolveTimerTask(restored, undefined)?.id, 'task')
  const { state } = predictTimer(
    JSON.parse(JSON.stringify(restored)),
    {
      action: 'stop_work',
      expected_revision: null,
      next_revision: crypto.randomUUID(),
      occurred_at: new Date(Date.now()).toISOString(),
    },
    null,
    { breakDivisor: 5, focusModeLock: false }
  )
  timer.setState({
    phase: state.phase,
    breakTotal: state.breakTotal,
    workSeconds: state.workSeconds,
    breakEndAt: new Date(state.breakEndAt!),
  })
  const saved = JSON.parse(stored.get('flowtime-timer-state')!).state
  assert.equal(saved.phase, 'breaking')
  assert.equal(saved.breakTotal, 24)
  assert.equal(saved.workSeconds, 120)
  assert.equal(resolveTimerTask(timer.getState(), undefined), null)
  timer.getState().clearUserState()
  assert.equal(timer.getState().ownerUserId, null)
  assert.equal(timer.getState().sessionId, null)
})

test('legacy settings survive migration, invalid settings are sanitized, and another account gets defaults', () => {
  settings.getState().initializeForUser('user')
  assert.equal(settings.getState().breakDivisor, 8)
  assert.equal(settings.getState().chimeId, 'zen-gong')
  const safe = sanitizeSettings({
    timezone: 'invalid/timezone',
    breakDivisor: Infinity,
    chimeId: 'unknown',
    chimeEnabled: 'false',
  })
  assert.equal(safe.breakDivisor, 5)
  assert.equal(safe.chimeId, 'classic-rise')
  assert.equal(safe.chimeEnabled, true)
  assert.equal(safe.timezone, Intl.DateTimeFormat().resolvedOptions().timeZone)
  assert.deepEqual([-4, 3.7, 1e30].map(sanitizeBreakDivisor), [1, 4, 2147483647])
  settings.getState().setBreakDivisor(12)
  settings.getState().initializeForUser('other')
  assert.equal(settings.getState().breakDivisor, 5)
  assert.equal(settings.getState().syncPending, false)
  assert.equal(settings.getState().syncRevision, null)
})
