import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const requests: { id: string; fields: unknown }[] = []
let saved: Record<string, unknown> | null = null
const guard = { code: '55000' }
const supabase = {
  from: () => {
    let inserting = false
    return {
      insert() {
        inserting = true
        return this
      },
      select() {
        return this
      },
      eq() {
        return this
      },
      single() {
        return inserting ? { error: guard, data: null } : { error: null, data: saved }
      },
    }
  },
}
Object.assign(globalThis, {
  writesTest: {
    supabase,
    command: async (_resource: string, fields: unknown, id: string) => {
      requests.push({ id, fields })
      if (requests.length === 1) throw new Error('Timeout after commit')
      return { items: [{ id }] }
    },
  },
})
const mocks: Record<string, string> = {
  react: 'export const useRef=current=>({current})',
  '@tanstack/react-query':
    'export const useMutation=options=>options.mutationFn;export const useQueryClient=()=>({})',
  '@/lib/supabaseClient': 'export const supabase=globalThis.writesTest.supabase',
  '@/lib/flowtimeApi': 'export const commandFlowtime=globalThis.writesTest.command',
}
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (mocks[specifier])
      return {
        url: 'data:text/javascript,' + encodeURIComponent(mocks[specifier]),
        shortCircuit: true,
      }
    return next(
      specifier.startsWith('@/')
        ? new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url).href
        : specifier,
      context
    )
  },
})
const { useCreateRecord } = await import('../src/features/tasks/hooks/useCreateRecord.ts')
const { useSessionSave } = await import('../src/features/sessions/hooks/useSessionSave.ts')
hooks.deregister()

test('resubmitting a timed-out creation preserves both IDs, and a new submission gets fresh IDs', async () => {
  for (const kind of ['tasks', 'categories'] as const) {
    requests.length = 0
    const create = useCreateRecord(kind, 'user')
    await assert.rejects(create({ name: 'Example' }), /Timeout/)
    await create({ name: 'Example' })
    assert.deepEqual(requests[0], requests[1])
    await create({ name: 'Example' })
    assert.notEqual(requests[1].id, requests[2].id)
  }
})

test('a guarded legacy retry drains only after verifying the stored segment', async () => {
  const save = useSessionSave() as unknown as (input: Record<string, unknown>) => Promise<unknown>
  const row = {
    id: 'session',
    user_id: 'user',
    started_at: '2025-01-01T00:00Z',
    ended_at: '2025-01-01T00:10Z',
    work_seconds: 600,
    break_seconds: 120,
    snapshot: {},
  }
  saved = null
  await assert.rejects(save(row), guard)
  saved = { ...row, work_seconds: 42 }
  await assert.rejects(save(row), guard)
  saved = { ...row, started_at: '2024-12-31T19:00:00-05:00' }
  assert.equal(await save(row), saved)
})
