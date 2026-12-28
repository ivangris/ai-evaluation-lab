import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from 'csv-parse/sync'
import { drivePlan, driveCsv } from '../city/drivePlan.ts'
import { visitOrder } from '../city/fieldPlan.ts'

// Synthetic directed road costs in seconds and meters. The first (least busy)
// cell is fixed, and the faster route incurs more miles.
const stops = [1, 5, 10].map((open, i) => ({ id: i + '-2', lat: 31.77, lon: -106.48 + i * 0.005, open }))
const matrix = {
  durations: [
    [0, 90, 40],
    [5, 0, 60],
    [1, 45, 0],
  ],
  distances: [
    [0, 500, 820],
    [10, 0, 500],
    [10, 660, 0],
  ],
}
test('both road estimates use the identical start, stops and directed legs without a return', () => {
  const input = visitOrder(stops, '0-2').stops
  const original = structuredClone(input)
  const { baseline, optimized, savings, comparison, objective } = drivePlan(input, matrix)
  assert.equal(objective, 'time')
  assert.equal(comparison, 'straight')
  assert.deepEqual(input, original)
  assert.deepEqual(baseline.order, [0, 1, 2])
  assert.deepEqual(optimized.order, [0, 2, 1])
  assert.deepEqual(optimized.stops, [stops[0], stops[2], stops[1]])
  assert.deepEqual(optimized.legs, [
    { from: 0, to: 2, seconds: 40, meters: 820 },
    { from: 2, to: 1, seconds: 45, meters: 660 },
  ])
  assert.equal(baseline.seconds, 150)
  assert.equal(baseline.meters, 1000)
  assert.equal(optimized.seconds, 85)
  assert.equal(optimized.meters, 1480)
  assert.deepEqual(savings, { seconds: 65, meters: -480 })
})
test('volume benchmark keeps the chosen first stop and mileage can trade away driving time', () => {
  const plan = drivePlan(stops, matrix, { baseline: 'volume', objective: 'distance' })
  assert.deepEqual(plan.baseline.order, [0, 2, 1])
  assert.deepEqual(plan.optimized.order, [0, 1, 2])
  assert.deepEqual(plan.savings, { seconds: -65, meters: 480 })
  assert.deepEqual(drivePlan(stops, matrix, { objective: 'distance' }).savings, {
    seconds: 0,
    meters: 0,
  })
  assert.deepEqual(drivePlan(stops, matrix, { baseline: 'volume' }).savings, { seconds: 0, meters: 0 })
})
test('equal costs retain the benchmark, with no tiny gains from floating point summation', () => {
  const durations = [
    [0, 0.1, 0.3],
    [0.1, 0, 0.2],
    [0.1, 0, 0],
  ]
  const distances = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  for (const baseline of ['volume', 'straight']) {
    const plan = drivePlan(stops, { durations, distances }, { baseline })
    assert.deepEqual(plan.optimized.order, plan.baseline.order)
    assert.deepEqual(plan.savings, { seconds: 0, meters: 0 })
  }
  const tie = drivePlan(stops, { durations, distances: matrix.distances }, { baseline: 'volume' })
  assert.deepEqual(tie.savings, { seconds: 0, meters: 480 })
})
test('unreachable legs never use a reverse cost, zero or a straight-line substitute', () => {
  for (const key of ['distances', 'durations']) {
    const partial = structuredClone(matrix)
    partial[key][0][1] = null
    const some = drivePlan(stops, partial)
    assert.equal(some.baseline, null)
    assert.deepEqual(some.optimized.order, [0, 2, 1])
    assert.equal(some.savings, null)
    partial[key][2][1] = null
    const none = drivePlan(stops, partial)
    assert.equal(none.optimized, null)
    assert.equal(none.savings, null)
  }
  const single = drivePlan([stops[0]], { durations: [[null]], distances: [[null]] })
  assert.deepEqual(single.optimized.legs, [])
  assert.deepEqual(single.savings, { seconds: 0, meters: 0 })
})
test('rejects invalid stops, shapes, costs and modes', () => {
  for (const invalid of [
    [],
    Array(9).fill(stops[0]),
    [stops[1], stops[1], stops[2]],
    [{ ...stops[0], lat: -91 }, ...stops.slice(1)],
  ]) {
    assert.throws(() => drivePlan(invalid, matrix))
  }
  for (const value of [-1, '0', Infinity, NaN, undefined]) {
    const invalid = structuredClone(matrix)
    invalid.durations[1][2] = value
    assert.throws(() => drivePlan(stops, invalid))
  }
  assert.throws(() => drivePlan(stops, { ...matrix, distances: [[], [], []] }))
  assert.throws(() => drivePlan(stops, { ...matrix, durations: [] }))
  assert.throws(() => drivePlan(stops, matrix, { baseline: 'random' }))
  assert.throws(() => drivePlan(stops, matrix, { objective: 'both' }))
})
test('independent enumeration confirms both objectives on asymmetric incomplete eight-stop network', () => {
  const cells = Array.from({ length: 8 }, (_, i) => ({
    ...stops[i % 3],
    id: String(i),
    lat: 31.77 + i * 0.005,
  }))
  const costs = (seed) =>
    cells.map((_, i) =>
      cells.map((_, j) =>
        i === j ? 0 : (i + j * 2) % 7 === 3 ? null : 1 + ((i * 17 + j * seed + i * j * 19) % 41),
      ),
    )
  const network = { durations: costs(23), distances: costs(11) }
  const totals = []
  function enumerate(order, left) {
    if (left.length) {
      for (const to of left)
        enumerate(
          [...order, to],
          left.filter((i) => i !== to),
        )
      return
    }
    let seconds = 0,
      meters = 0
    for (let i = 1; i < order.length; i++) {
      const t = network.durations[order[i - 1]][order[i]],
        m = network.distances[order[i - 1]][order[i]]
      if (t === null || m === null) return
      seconds += t
      meters += m
    }
    totals.push({ seconds, meters })
  }
  enumerate([0], [1, 2, 3, 4, 5, 6, 7])
  assert.ok(totals.length > 10)
  for (const objective of ['time', 'distance']) {
    const route = drivePlan(cells, network, { objective }).optimized
    const expected = totals.sort((a, b) =>
      objective === 'time'
        ? a.seconds - b.seconds || a.meters - b.meters
        : a.meters - b.meters || a.seconds - b.seconds,
    )[0]
    assert.deepEqual({ seconds: route.seconds, meters: route.meters }, expected)
    assert.equal(route.order[0], 0)
    assert.deepEqual(route.order.slice().sort(), [0, 1, 2, 3, 4, 5, 6, 7])
  }
})
test('export preserves source, both sequences and signed estimates once, with blanks if unavailable', () => {
  const summary = {
    d: { city: 'elpaso', area: 'District 5', start: '2026-01-01' },
    f: { service: 'Pothole', start: 1, end: 5 },
  }
  const source = 'Example roads, "May" 2026'
  const rows = parse(driveCsv(summary, drivePlan(stops, matrix), source), { columns: true })
  assert.equal(rows.length, 6)
  assert.ok(
    rows.every(
      (r) =>
        r['Network source and date'] === source &&
        r.Area === 'District 5' &&
        r['Created from'] === '2026-01-02' &&
        r['Created through'] === '2026-01-06',
    ),
  )
  assert.deepEqual(
    rows.map((r) => r['500 m grid']),
    ['Cell 0-2', 'Cell 1-2', 'Cell 2-2', 'Cell 0-2', 'Cell 2-2', 'Cell 1-2'],
  )
  assert.deepEqual(
    rows.map((r) => r['Estimated seconds saved vs benchmark']),
    ['', '', '', '', '', '65'],
  )
  assert.equal(rows.at(-1)['Estimated miles saved vs benchmark'], (-480 / 1609.344).toFixed(5))
  const partial = structuredClone(matrix)
  partial.durations[0][1] = null
  const missing = parse(driveCsv(summary, drivePlan(stops, partial), '=1+2'), { columns: true })
  assert.equal(missing.length, 3)
  assert.ok(
    missing.every(
      (r) =>
        r.Plan === 'optimized' &&
        r['Estimated seconds saved vs benchmark'] === '' &&
        r['Network source and date'] === "'=1+2",
    ),
  )
})
