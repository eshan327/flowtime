import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const queries: any[] = []
let rangeData: { by_day: unknown[]; by_hour: unknown[] } | undefined
const calls: any[] = []
const pages: any[] = []
const connection = { visible: true, online: true }
Object.assign(globalThis, {
  statsTest: {
    connection,
    query: (options: any) => {
      queries.push(options)
      const data = options.queryKey[2] === 'heatmap' ? undefined : rangeData
      return { data, isLoading: !data }
    },
    read: async (operation: string, input: unknown) => {
      calls.push({ operation, input })
      if (pages.length) return pages.shift()
      return {
        session_count: 12,
        work_seconds: 3600,
        by_task_snapshot: [],
        by_category_snapshot: [],
        by_day: [],
        by_hour: [],
        next_cursor: null,
      }
    },
  },
})
const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const mocks: Record<string, string> = {
      react:
        'export const useMemo = fn => fn(); export const useSyncExternalStore = (subscribe, getSnapshot) => getSnapshot()',
      '@tanstack/react-query':
        'export const useQuery = globalThis.statsTest.query; export const keepPreviousData = value => value; export const focusManager = {subscribe:()=>()=>{},isFocused:()=>globalThis.statsTest.connection.visible}; export const onlineManager = {subscribe:()=>()=>{},isOnline:()=>globalThis.statsTest.connection.online}',
      '@/context/UserContext':
        'export const useUser = () => ({ user: { id: "owner" }, settingsReady: true, timerReady: true, timerSyncError: null })',
      '@/features/timer/stores/timerSettingsStore':
        'export const useTimerSettingsStore = fn => fn({timezone:"America/New_York"})',
      '@/lib/flowtimeApi': 'export const readFlowtime = globalThis.statsTest.read',
      './flowtimeApi': 'export const readFlowtime = globalThis.statsTest.read',
    }
    if (mocks[specifier]) return { url: moduleUrl(mocks[specifier]), shortCircuit: true }
    if (specifier.startsWith('./') && !specifier.endsWith('.ts'))
      return nextResolve(specifier + '.ts', context)
    return nextResolve(
      specifier.startsWith('@/')
        ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
        : specifier,
      context
    )
  },
})
const { useStats } = await import('../src/features/stats/hooks/useStats.ts')
const { useTodaySummary } = await import('../src/features/timer/hooks/useTodaySummary.ts')
hooks.deregister()

test('Insights loads only summaries and timer totals request just one page', async () => {
  useStats('week', new Date('2026-11-06T12:00:00Z'))
  const [range, activity] = queries.splice(0)
  await range.queryFn({ signal: new AbortController().signal })
  assert.deepEqual(await activity.queryFn({ signal: new AbortController().signal }), [])
  useStats('month', new Date('2026-10-06T12:00:00Z'))
  const [otherRange, otherActivity] = queries.splice(0)
  assert.notDeepEqual(otherRange.queryKey, range.queryKey)
  assert.deepEqual(otherActivity.queryKey, activity.queryKey)
  assert.deepEqual(activity.queryKey, ['sessions', 'owner', 'heatmap', 'America/New_York'])
  assert.equal(calls.length, 2)
  assert.ok(calls.every((call) => call.operation === 'summary'))
  calls.length = 0
  useTodaySummary()
  assert.deepEqual(await queries.pop().queryFn({ signal: new AbortController().signal }), {
    count: 12,
    totalWorkSeconds: 3600,
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].input.limit, 1)
})

test('summary polling is infrequent in front and registers no interval while hidden or offline', () => {
  const intervals = () => {
    useStats('week', new Date())
    useTodaySummary()
    return queries.splice(0).map((query) => query.refetchInterval)
  }
  assert.deepEqual(intervals(), [60_000, 300_000, 180_000])
  connection.visible = false
  assert.deepEqual(intervals(), [false, false, false])
  connection.visible = true
  connection.online = false
  assert.deepEqual(intervals(), [false, false, false])
  connection.online = true
})

test('sparse activity occupies calendar slots across DST and leap days', () => {
  const anchor = new Date('2024-03-10T16:00:00Z')
  const record = (date: string) => ({
    date,
    work_seconds: 1200,
    by_category: [
      { category_id: 'id', category_name: 'Reading', color: '#ff0000', work_seconds: 1200 },
    ],
  })
  rangeData = {
    by_day: [record('2024-03-12'), record('2024-03-16')],
    by_hour: [record('2024-03-10T13')],
  }
  try {
    const week = useStats('week', anchor).chartData
    assert.deepEqual(
      week.map((slot) => slot.totalSeconds),
      [0, 0, 1200, 0, 0, 0, 1200]
    )
    assert.equal(week[0].date, '2024-03-10')
    const hours = useStats('day', anchor).chartData
    assert.equal(hours.length, 24)
    assert.equal(hours[13].totalSeconds, 1200)
    assert.equal(hours[12].totalSeconds, 0)
    const leap = useStats('month', new Date('2024-02-15T12:00:00Z')).chartData
    assert.equal(leap.length, 29)
    assert.equal(leap[28].date, '2024-02-29')
    const year = useStats('year', anchor).chartData
    assert.equal(year.length, 12)
    assert.equal(year[2].date, '2024-03-01')
    assert.equal(year[2].totalSeconds, 2400)
    assert.equal(year[2].byCategory[0].seconds, 2400)
    assert.equal(year[1].totalSeconds, 0)
  } finally {
    rangeData = undefined
    queries.length = 0
  }
})

test('activity stops after the last day while rankings continue through task-only pages', async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({
    date: i,
    by_category: [],
    work_seconds: 60,
  }))
  const last = { date: 100, by_category: [], work_seconds: 120 }
  const page = (by_day: unknown[], offset: number | null) => ({
    by_day,
    next_cursor: offset ? { offset } : null,
    by_task_snapshot: [{ task_id: offset }],
    by_category_snapshot: [],
  })
  queries.length = 0
  calls.length = 0
  useStats('year', new Date())
  const [range, activity] = queries.splice(0)
  const options = { signal: new AbortController().signal }
  pages.push(page(first, 100), page([last], 200))
  const rows = await activity.queryFn(options)
  assert.equal(rows.length, 101)
  assert.equal(rows.at(-1), last)
  assert.equal(calls.length, 2)
  pages.push(page(first, 100), page([last], 200), page([], null))
  const summary = await range.queryFn(options)
  assert.equal(summary.by_task_snapshot.length, 3)
  assert.equal(calls.length, 5)
})
