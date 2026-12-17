import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import type { SessionWithTask } from '../src/types/index.ts'
import { workSecondsInDateRange } from '../src/lib/sessionTime.ts'

process.env.TZ = 'America/New_York'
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
const { snapshotSession } = await import('../src/lib/sessionSnapshot.ts')
const { createSessionExportPayload } = await import('../src/features/sessions/lib/sessionExport.ts')
hooks.deregister()
const saved = {
  task_id: 'task',
  task_id_snapshot: 'task',
  task_name_snapshot: 'Original',
  task_color_snapshot: '#111111',
  category_id_snapshot: null,
  category_name_snapshot: null,
  category_color_snapshot: null,
  started_at: '2024-12-31T23:30:00-05:00',
  ended_at: '2025-01-01T00:30:00-05:00',
  work_seconds: 3600,
  tasks: {
    id: 'task',
    name: 'Renamed',
    color: '#222222',
    category_id: 'category',
    categories: { name: 'New category', color: '#333333' },
  },
} as SessionWithTask

test('saved attribution survives renames, moves and deletion; legacy rows still use live tasks', () => {
  const snapshot = snapshotSession(saved)
  assert.equal(snapshot.taskNameSnapshot, 'Original')
  assert.equal(snapshot.categoryIdSnapshot, null)
  assert.equal(snapshot.taskColorSnapshot, '#111111')
  assert.deepEqual(snapshotSession({ ...saved, task_id: null, tasks: null }), snapshot)
  assert.equal(
    snapshotSession({ ...saved, task_id_snapshot: null, task_name_snapshot: null })
      .taskNameSnapshot,
    'Renamed'
  )
})

test('range exports and history allocate crossing sessions consistently in JSON and CSV', () => {
  const from = new Date('2025-01-01T00:00:00-05:00')
  const to = new Date('2025-01-02T00:00:00-05:00')
  const sessions = [{ ...saved, work_seconds: 3001, break_seconds: 600, notes: 'first\rsecond' }]
  const input = { sessions, scope: 'range', range: 'day', from, to } as const
  const result = JSON.parse(createSessionExportPayload({ ...input, format: 'json' }).content)
    .sessions[0]
  assert.equal(result.workSeconds, 1500)
  assert.equal(result.breakSeconds, 300)
  assert.equal(result.workSeconds, workSecondsInDateRange(sessions[0], from, to))
  assert.equal(result.workSeconds + workSecondsInDateRange(sessions[0], null, from), 3001)
  const csv = createSessionExportPayload({ ...input, format: 'csv' }).content
  assert.match(csv, /,1500,300,25,5,/)
  assert.ok(csv.includes('"first\rsecond"'))
  const full = JSON.parse(
    createSessionExportPayload({ sessions, format: 'json', scope: 'history', range: 'all-time' })
      .content
  )
  assert.equal(full.sessions[0].workSeconds, 3001)
})
