import { mock } from 'node:test'
import { calibrateServerClock, serverClock } from '../src/features/timer/lib/serverClock.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createTimerCommandQueue,
  isTimerConflict,
  predictTimer,
  readTimerJournal,
  recoveryGroups,
  storeTimerCommand,
  type CommandState,
  type TimerCommand,
} from '../src/features/timer/lib/timerCommands.ts'
import { calendarRange, fromZonedInput, zonedInput } from '../src/lib/timezone.ts'
const initial: CommandState = {
  phase: 'idle',
  selectedTaskId: null,
  startedAt: null,
  breakEndAt: null,
  workSeconds: 0,
  breakTotal: 0,
  runawayDetected: false,
}
const task = { selectedTaskId: crypto.randomUUID(), selectedTaskName: 'A' }
const settings = { breakDivisor: 5, focusModeLock: false }
function command(
  action: TimerCommand['action'],
  seconds: number,
  revision: string | null = null
): TimerCommand {
  return {
    action,
    expected_revision: revision,
    next_revision: crypto.randomUUID(),
    occurred_at: new Date(Date.parse('2026-10-01T12:00:00Z') + seconds * 1000).toISOString(),
  }
}

test('offline transitions retain fractional credit, frozen divisor, segment IDs and six-hour cap across switches', () => {
  const start = command('start_work', 0)
  const working = predictTimer(initial, start, task, settings).state
  const change = command('select_task', 62.8, start.next_revision)
  const switched = predictTimer(
    working,
    change,
    { selectedTaskId: crypto.randomUUID(), selectedTaskName: 'B' },
    settings
  )
  assert.equal(switched.segments[0].id, start.next_revision)
  const end = command('stop_work', 126.4, change.next_revision)
  const stopped = predictTimer(switched.state, end, null, { ...settings, breakDivisor: 2 })
  assert.equal(switched.segments[0].work_seconds + stopped.segments[0].work_seconds, 126)
  assert.equal(switched.segments[0].break_seconds + stopped.segments[0].break_seconds, 25)
  assert.equal(stopped.state.breakTotal, 25)
  const cap = predictTimer(switched.state, command('stop_work', 30000), null, settings)
  assert.equal(switched.segments[0].work_seconds + cap.segments[0].work_seconds, 21600)
  assert.equal(cap.state.runawayDetected, true)
  assert.throws(
    () => predictTimer(working, change, task, { ...settings, focusModeLock: true }),
    /Focus lock/
  )
})

test('journal retries retired clock reviews, retains server conflicts and orders dependency chains', () => {
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return values.size
      },
      key: (i: number) => [...values.keys()][i] ?? null,
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k),
    },
  })
  const first = command('start_work', 0),
    second = command('stop_work', 60, first.next_revision),
    branch = command('select_task', 1)
  const clockReview =
    'Device clock changed or resumed without calibration. Review the local work before importing.'
  for (const [id, input, conflict] of [
    ['z', first, clockReview],
    ['a', second, undefined],
    ['b', branch, 'Timer changed on another device.'],
  ] as const)
    storeTimerCommand({
      id,
      userId: 'owner',
      queuedAt: '2026-10-01T00:00:00Z',
      input,
      before: initial,
      after: initial,
      segments: [],
      conflict,
    })
  const otherKey = 'flowtime-command-v2:another-owner:z'
  const otherEntry = JSON.stringify({
    ...JSON.parse(values.get('flowtime-command-v2:owner:z')!),
    userId: 'another-owner',
  })
  values.set(otherKey, otherEntry)
  const entries = readTimerJournal('owner')
  assert.equal(entries.length, 3)
  assert.ok(entries.findIndex((e) => e.id === 'z') < entries.findIndex((e) => e.id === 'a'))
  const retried = entries.find((e) => e.id === 'z')!
  assert.equal(retried.conflict, undefined)
  assert.deepEqual(retried.input, first)
  assert.deepEqual(JSON.parse(values.get('flowtime-command-v2:owner:z')!), retried)
  assert.equal(entries.find((e) => e.id === 'b')!.conflict, 'Timer changed on another device.')
  assert.equal(values.get(otherKey), otherEntry)
  assert.equal(readTimerJournal('other').length, 0)

  // Reverse timestamps put the newest dependency first after a clock correction.
  const chain = Array.from({ length: 500 }, (_, i) => ({
    ...retried,
    id: String(i),
    queuedAt: String(500 - i).padStart(3, '0'),
    input: { ...first, expected_revision: i ? String(i - 1) : null, next_revision: String(i) },
  }))
  values.clear()
  for (const entry of chain) storeTimerCommand(entry)
  assert.deepEqual(
    readTimerJournal('owner').map((e) => e.id),
    chain.map((e) => e.id)
  )
})

test('account calendar boundaries and precise local edits handle DST, offsets, milliseconds and nonexistent times', () => {
  const zone = 'America/New_York'
  const spring = calendarRange('day', new Date('2026-03-08T12:00:00Z'), zone)
  assert.equal(spring.to.getTime() - spring.from.getTime(), 23 * 3600000)
  const autumn = calendarRange('day', new Date('2026-11-01T12:00:00Z'), zone)
  assert.equal(autumn.to.getTime() - autumn.from.getTime(), 25 * 3600000)
  assert.throws(() => fromZonedInput('2026-03-08T02:30:00', zone), /does not exist/)
  assert.equal(
    fromZonedInput('2026-10-01T09:30:00.123', zone).toISOString(),
    '2026-10-01T13:30:00.123Z'
  )
  assert.equal(zonedInput('2026-10-01T13:30:00Z', zone), '2026-10-01T09:30:00')
})

test('server-calibrated clocks track elapsed time and detect wall-clock jumps and sleep', (t) => {
  let wall = 100000,
    mono = 1000
  const wallMock = mock.method(Date, 'now', () => wall),
    monoMock = mock.method(performance, 'now', () => mono)
  t.after(() => {
    wallMock.mock.restore()
    monoMock.mock.restore()
  })
  calibrateServerClock('2026-10-01T12:00:00Z')
  const initial = serverClock().now
  wall += 1000
  mono += 1000
  assert.equal(serverClock().now, initial + 1000)
  assert.equal(serverClock().uncertain, false)
  wall -= 3600000
  mono += 1000
  assert.equal(serverClock().now, initial + 2000)
  assert.equal(serverClock().uncertain, true)
  calibrateServerClock('2026-10-01T12:00:02Z')
  wall += 3600000
  assert.equal(serverClock().uncertain, true)
})

test('timer clicks wait for a poll, retain their order, and a failed action does not block the next', async () => {
  let release!: () => void
  const blocked = new Promise<void>((resolve) => {
    release = resolve
  })
  const events: string[] = []
  const queue = createTimerCommandQueue(async () => {
    events.push('poll')
    await blocked
    events.push('refreshed')
  })
  const poll = queue.sync()
  assert.equal(queue.sync(), poll)
  const start = queue.send(async () => {
    events.push('start')
  })
  const stop = queue.send(async () => {
    events.push('stop')
  })
  await Promise.resolve()
  assert.deepEqual(events, ['poll'])
  release()
  await Promise.all([poll, start, stop])
  assert.deepEqual(events, ['poll', 'refreshed', 'start', 'stop'])
  await assert.rejects(
    queue.send(async () => {
      throw new Error('unavailable')
    }),
    /unavailable/
  )
  await queue.send(async () => {
    events.push('retry')
  })
  assert.equal(events.at(-1), 'retry')
})

test('only definitive timer rejections require recovery; temporary failures retain retryable commands', () => {
  for (const code of ['40001', '23505', '22023', 'P0002', '55000'])
    assert.equal(isTimerConflict({ code }), true, code)
  for (const code of [undefined, '', 'PGRST301', 'PGRST002', '57014', '08006', '53300', '42501'])
    assert.equal(isTimerConflict({ code }), false, String(code))
  assert.equal(isTimerConflict(null), false)
})

test('calendar boundaries use the first real instant when midnight is skipped', () => {
  for (const [zone, date] of [
    ['America/Santiago', '2026-09-06'],
    ['America/Havana', '2026-03-08'],
  ]) {
    const { from, to } = calendarRange('day', new Date(date + 'T12:00Z'), zone)
    assert.equal(zonedInput(from.toISOString(), zone), date + 'T01:00:00')
    assert.equal(to.getTime() - from.getTime(), 23 * 3600000)
    assert.throws(() => fromZonedInput(date + 'T00:00:00', zone), /does not exist/)
  }
})
test('review joins a rejected start to its recorded stop and never guesses a missing end', () => {
  const start = command('start_work', 0),
    stop = command('stop_work', 900, start.next_revision)
  const working = predictTimer(initial, start, task, settings)
  const done = predictTimer(working.state, stop, null, settings)
  const entry = {
    id: 'start',
    userId: 'user',
    queuedAt: start.occurred_at,
    input: start,
    before: initial,
    after: working.state,
    segments: working.segments,
  }
  const [open] = recoveryGroups([entry])
  assert.equal(open.open, true)
  assert.deepEqual(open.segments, [])
  const groups = recoveryGroups([
    entry,
    {
      ...entry,
      id: 'stop',
      input: stop,
      before: working.state,
      after: done.state,
      segments: done.segments,
    },
  ])
  assert.equal(groups.length, 1)
  assert.equal(groups[0].segments[0].work_seconds, 900)
  assert.equal(groups[0].entries.length, 2)
  assert.equal(groups[0].open, false)
})
