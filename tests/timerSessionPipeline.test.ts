import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

let queued = ['older', 'newer'].map((id) => ({ id, payload: { id } }))
const calls: string[] = []
const counts: number[] = []
let effect: () => () => void
let offline = true
const mutation = {
  variables: queued[1].payload,
  isError: true,
  mutateAsync: async (payload: { id: string }) => {
    calls.push(payload.id)
    mutation.variables = payload
    mutation.isError = offline
    if (offline) throw new Error('offline')
  },
}
Object.assign(globalThis, {
  __sessionMutation: mutation,
  __effect: (callback: typeof effect) => {
    effect = callback
  },
  __state: (value: unknown) => [
    value,
    value === 0 ? (count: number) => counts.push(count) : () => {},
  ],
  __sessionOutbox: {
    getQueuedSessionCount: async () => queued.length,
    getQueuedSessions: async () => [...queued],
    removeQueuedSession: async (id: string) => {
      queued = queued.filter((row) => row.id !== id)
    },
    queueSession: async () => true,
  },
})
const mocks = {
  react:
    'export const useCallback=fn=>fn;export const useState=globalThis.__state;export const useEffect=globalThis.__effect;export const createContext=()=>({})',
  '@/features/sessions/hooks/useSessionSave':
    'export const useSessionSave=()=>globalThis.__sessionMutation',
  '@/features/sessions/lib/sessionOutbox':
    'export const {getQueuedSessionCount,getQueuedSessions,removeQueuedSession,queueSession}=globalThis.__sessionOutbox',
}
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(mocks, specifier))
      return {
        url: 'data:text/javascript,' + encodeURIComponent(mocks[specifier as keyof typeof mocks]),
        shortCircuit: true,
      }
    return nextResolve(specifier, context)
  },
})
const { useTimerSessionPipeline } =
  await import('../src/features/timer/hooks/useTimerSessionPipeline.ts')
hooks.deregister()

test('a failed retry retains both sessions; reconnect drains them once in order', async () => {
  await useTimerSessionPipeline({ userId: 'user' }).retryLastSessionSave()
  assert.deepEqual(
    queued.map((row) => row.id),
    ['older', 'newer']
  )
  offline = false
  await useTimerSessionPipeline({ userId: 'user' }).retryLastSessionSave()
  assert.deepEqual(calls, ['older', 'older', 'newer'])
  assert.deepEqual(queued, [])
  await useTimerSessionPipeline({ userId: 'user' }).retryLastSessionSave()
  assert.deepEqual(calls, ['older', 'older', 'newer'])
})

test('an unqueued failed save remains retryable', async () => {
  mutation.isError = true
  await useTimerSessionPipeline({ userId: 'user' }).retryLastSessionSave()
  assert.equal(calls.at(-1), 'newer')
  assert.equal(mutation.isError, false)
})

test('returning to the tab refreshes the outbox count without a recurring database read', async () => {
  const document = Object.assign(new EventTarget(), { visibilityState: 'hidden' })
  const window = Object.assign(new EventTarget(), { setTimeout: () => 1, clearTimeout() {} })
  Object.assign(globalThis, { document, window })
  counts.length = 0
  useTimerSessionPipeline({ userId: 'user' })
  const cleanup = effect()
  queued = [{ id: 'new', payload: { id: 'new' } }]
  document.dispatchEvent(new Event('visibilitychange'))
  await Promise.resolve()
  assert.deepEqual(counts, [])
  document.visibilityState = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  await Promise.resolve()
  assert.deepEqual(counts, [1])
  cleanup()
  queued = []
  document.dispatchEvent(new Event('visibilitychange'))
  await Promise.resolve()
  assert.deepEqual(counts, [1])
})
