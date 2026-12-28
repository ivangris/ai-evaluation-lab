import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from 'csv-parse/sync'
import { summarize, initial } from '../city/data.ts'
import { districtPair } from '../city/areas.ts'
import { groupAreas, visitOrder, visitCsv } from '../city/fieldPlan.ts'

const d = {
  city: 'elpaso',
  start: '2026-11-03',
  grid: [31.81, -106.45, 0.0045, 0.0053],
  types: [
    ['Pothole', 'Streets'],
    ['Noise Complaint', 'Other'],
  ],
  // Two districts share 1-2. Closed, other, unlocated and unrelated reports are mixed in.
  days: [
    [
      0, 1, 2, 3, 4, 6, 0, 1, 2, 0, 6, 0, 0, 2, 2, 0, 3, 0, 0, 1, 3, 4, 0, 0, 0, 1, 4, 0, 1, 0, 0, -1,
      -1, 0, 2, 0, 1, 2, 2, 0, 11, 0, 0, 5, 2, 0, 2, 0,
    ],
    [0, 1, 2, 0, 2, 0],
  ],
  districts: [[1, 2, 1, 1, 1, 0, 1, 1], [1]],
}
const f = { ...initial, service: 'Pothole', start: 0, end: 0 }
const s = summarize(d, f)

test('work areas respect the date, open status, service, location and district filters', () => {
  const groups = groupAreas(s)
  assert.equal(s.total.open, 18)
  assert.deepEqual(
    groups.map((g) => g.open),
    [14, 2],
  )
  assert.deepEqual(
    groups[0].cells.map((c) => c.id),
    ['1-2', '2-2', '1-4'],
  )
  assert.deepEqual(groupAreas(summarize(d, { ...f, status: 'open' })), groups)
  assert.deepEqual(
    groupAreas(summarize(d, { ...f, end: 1 })).map((g) => g.open),
    [16, 2],
  )
  const local = summarize(districtPair(d, 1)[0], f)
  assert.deepEqual(
    groupAreas(local).map((g) => g.open),
    [8, 2],
  )
  for (const change of [
    { status: 'other' },
    { status: 'closed' },
    { service: '' },
    { service: 'Noise Complaint' },
    { group: 'Other' },
  ])
    assert.deepEqual(groupAreas(summarize(d, { ...f, ...change })), [])
})
test('each stop is assigned once, with a strict group size limit', () => {
  const groups = groupAreas(s, 2)
  const ids = groups.flatMap((g) => g.cells.map((c) => c.id))
  assert.equal(ids.length, 4)
  assert.equal(new Set(ids).size, 4)
  assert.ok(groups.every((g) => g.cells.length <= 2))
  assert.deepEqual(groupAreas({ ...s, cells: [...s.cells].reverse() }, 2), groups)
  assert.throws(() => groupAreas(s, 9))
})
test('straight-line open path can be constrained to a chosen starting cell', () => {
  const points = [3, 1, 4, 0, 2].map((x) => ({ lat: 0, lon: x * 0.005, id: String(x), open: 1 }))
  const best = visitOrder(points)
  assert.deepEqual(
    best.stops.map((c) => c.leg === 0),
    [true, false, false, false, false],
  )
  assert.ok(Math.abs(best.total - 1.382) < 0.001)
  const constrained = visitOrder(points, '2')
  assert.equal(constrained.stops[0].id, '2')
  assert.ok(Math.abs(constrained.total - best.total * 1.5) < 1e-9)
  assert.ok(Math.abs(constrained.total - constrained.stops.reduce((t, c) => t + c.leg, 0)) < 1e-9)
  assert.equal(visitOrder([points[0]]).total, 0)
  assert.throws(() => visitOrder(points, 'impossible'))
  assert.throws(() => visitOrder([]))
})
test('export includes dates, approximate grid centers, assigned open reports and ordered legs', () => {
  const local = summarize(districtPair(d, 1)[0], f)
  const route = visitOrder(groupAreas(local)[0].cells, '1-4')
  const rows = parse(visitCsv(local, route), { columns: true })
  assert.equal(rows.length, 3)
  assert.equal(rows[0].Area, 'District 1')
  assert.equal(rows[0]['Created from'], '2026-11-03')
  assert.equal(rows[0]['Created through'], '2026-11-03')
  assert.equal(rows[0]['500 m grid'], 'Cell 1-4')
  assert.equal(rows[0]['Reports marked open'], '1')
  assert.equal(rows[0]['Approximate center latitude'], '31.828')
  assert.deepEqual(
    rows.map((r) => r['Visit order']),
    ['1', '2', '3'],
  )
  assert.equal(
    rows.reduce((t, c) => t + Number(c['Reports marked open']), 0),
    8,
  )
})
