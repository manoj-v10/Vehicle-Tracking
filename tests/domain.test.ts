import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluate, transition, allowed, rules } from '../server/domain'
import { strings, display } from '../shared/strings'
import { period } from '../server/queries'
import { exportText } from '../server/export'
const time = 1800000000000
const prev = {
  point: [11, 78] as [number, number],
  time,
  speed: 0,
  stationary: time - 80000,
}
test('manual state machine accepts the full round trip and rejects other transitions', () => {
  let state = 'CREATED'
  for (const action of ['start', 'pause', 'resume', 'complete'])
    state = transition(state, action)
  assert.equal(state, 'COMPLETED')
  for (const [s, a] of [
    ['CREATED', 'complete'],
    ['PAUSED', 'complete'],
    ['STARTED', 'resume'],
    ['COMPLETED', 'start'],
  ])
    assert.throws(() => transition(s, a))
})
test('duplicates, old times, invalid coordinates, impossible speed and jumps are rejected', () => {
  for (const f of [
    { point: prev.point, time },
    { point: prev.point, time: time - 10 },
    { point: [100, 0], time: time + 12000 },
    { point: [13, 79], time: time + 12000 },
    { point: prev.point, time: time + 12000, speed: -1 },
  ]) {
    assert.equal(
      evaluate(
        prev,
        { ...f, point: f.point as [number, number] },
        time + 12000,
      ),
      null,
    )
  }
})
test('drift and stop duration use observation time, with separate reported and derived speed', () => {
  const r = evaluate(
    prev,
    { point: [11.000005, 78], time: time + 12000, speed: 0 },
    time + 12100,
  )!
  assert.equal(r.confirmed, true)
  assert.equal(r.delta, 0)
  assert.equal(r.source, 'reported')
  const moving = evaluate(
    prev,
    { point: [11.001, 78], time: time + 12000 },
    time + 12100,
  )!
  assert.equal(moving.source, 'calculated')
  assert.ok(moving.delta > 0.1)
  assert.ok(moving.speed > 30)
  assert.equal(moving.stationary, null)
  const early = evaluate(
    { ...prev, stationary: time },
    { point: prev.point, time: time + 1000, speed: 0 },
    time + 1000,
  )!
  assert.equal(early.confirmed, false)
  const gap = evaluate(
    prev,
    { point: prev.point, time: time + (rules.staleSeconds + 10) * 1000 },
    time + (rules.staleSeconds + 10) * 1000,
  )!
  assert.equal(gap.delta, 0)
  assert.equal(gap.stationary, null)
  assert.equal(gap.source, 'unknown')
})
test('role matrix separates dispatch, evidence, export and administration', () => {
  assert.ok(allowed('admin', 'dispatch'))
  assert.ok(allowed('dispatcher', 'dispatch'))
  assert.ok(!allowed('dispatcher', 'export'))
  assert.ok(allowed('supervisor', 'evidence'))
  assert.ok(!allowed('supervisor', 'dispatch'))
})
test('every translation has both values and Tamil reports preserve raw identifiers', () => {
  for (const [key, [en, ta]] of Object.entries(strings)) {
    assert.ok(en && ta, key)
    if (!['english', 'tamil', 'of'].includes(key))
      assert.match(ta, /[\u0b80-\u0bff]/, key)
  }
  assert.equal(display('ta', 'registration', 'DEMO TN 1001'), 'DEMO TN 1001')
  assert.equal(display('ta', 'status', 'moving'), strings.moving[1])
  const csv = exportText(
    'ta',
    'fleet',
    ['registration', 'status'],
    [{ registration: '=test', status: 'moving' }],
    'csv',
    '',
  )
  assert.ok(csv.includes(strings.status[1]))
  assert.ok(csv.includes("'=test"))
})
test('Indian civil day and monthly boundaries including leap day', () => {
  assert.deepEqual(period('2024-02-29', 'month'), [
    '2024-01-31T18:30:00.000Z',
    '2024-02-29T18:30:00.000Z',
  ])
  assert.throws(() => period('2025-02-29', 'day'))
})
