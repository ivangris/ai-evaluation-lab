import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { districtStats } from '../city/areas.ts'
import { initial, summarize } from '../city/data.ts'
import { analysis } from '../city/findings.ts'
import { census, districtRates } from '../city/equity.ts'

test('district population estimates match the pinned map and cover all eight districts only', () => {
  const map = readFileSync('city/public/context/districts.json')
  assert.equal(
    createHash('sha256').update(map).digest('hex'),
    census.boundarySHA256,
    'Review population estimates after replacing the district map',
  )
  assert.equal(census.year, 2020)
  assert.equal(census.countyBlocks, 9995)
  assert.deepEqual(
    Object.keys(census.population),
    JSON.parse(map).features.map((e) => String(e.properties.district)),
  )
  assert.equal(
    Object.values(census.population).reduce((a, b) => a + b, 0),
    678745,
  )
})
const fixture = {
  city: 'elpaso',
  grid: [31.7, -106.4, 0.005, 0.005],
  start: '2026-01-01',
  types: [
    ['Noise', 'Noise'],
    ['Pothole', 'Roads'],
  ],
  districts: [[1], [1, 2, 3, 0, 1]],
  days: [
    [0, 1, 1, 65, 0, 0],
    [0, 1, 1, 3, 1, 1, 0, 1, 1, 0, 2, 0, 0, 2, 1, 8, 0, 0, 0, -1, -1, 50, 5, 0, 1, 2, 3, 60, 1, 0],
  ],
}
function selection(filters = {}, id = 1) {
  const s = summarize(fixture, { ...initial, start: 1, end: 1, service: 'Noise', ...filters })
  return districtStats(analysis(fixture, s), id)
}
test('rates honor the service, date and status, pool the rest, and exclude unassigned requests', () => {
  const values = districtRates(selection(), 'demand')
  assert.equal(values.local.value, (5 * 10000) / 80535)
  assert.equal(values.other, (10 * 10000) / (678745 - 80535))
  assert.equal(values.gap, values.local.value - values.other)
  assert.equal(districtRates(selection({ status: 'open' }), 'demand').local.value, 10000 / 80535)
  assert.equal(districtRates(selection({ service: '', group: 'Roads' }), 'demand').local.count, 61)
})
test('closure shares always divide completed reports by all statuses for selected services', () => {
  const values = districtRates(selection({ status: 'open' }), 'closed')
  assert.equal(values.local.count, 3)
  assert.equal(values.local.base, 5)
  assert.equal(values.local.value, 60)
  assert.equal(values.other, 80)
  assert.equal(values.gap, -20)
  assert.equal(values.rows[1].value, 0)
  assert.equal(values.rows[3].value, null)
  assert.equal(districtRates(selection({ service: 'Pothole' }), 'closed').other, null)
})
test('zero requests have a defined per-capita rate but no closure share or gap', () => {
  const data = selection({ service: 'Missing service' })
  const rates = districtRates(data, 'demand')
  assert.equal(rates.local.value, 0)
  assert.equal(rates.other, 0)
  assert.equal(rates.max, 0)
  const closed = districtRates(data, 'closed')
  assert.equal(closed.local.value, null)
  assert.equal(closed.other, null)
  assert.equal(closed.gap, null)
})
test('published district totals and completed counts reconcile with the selected map', () => {
  const d = JSON.parse(gunzipSync(readFileSync('city/public/data/elpaso.bin')))
  const data = districtStats(analysis(d, summarize(d, initial)), 5)
  const demand = districtRates(data, 'demand')
  const closed = districtRates(data, 'closed')
  assert.equal(demand.local.count, data.local.total.total)
  assert.equal(closed.local.count, data.local.total.closed)
  assert.equal(closed.other, (100 * data.rest.total.closed) / data.rest.total.total)
  assert.equal(
    demand.rows.reduce((total, r) => total + r.count, 0) + data.counts[0],
    data.citywide.total.total,
  )
})
