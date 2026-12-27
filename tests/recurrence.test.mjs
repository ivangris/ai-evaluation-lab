import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recurring, monthsFor, nearby, spotID, hotCsv } from '../city/recurrence.ts'
import { parse } from 'csv-parse/sync'

function sample() {
  const d = {
    start: '2026-01-30',
    city: 'elpaso',
    grid: [31, -106, 0.0045, 0.005],
    types: [
      ['Noise', 'Code'],
      ['Pothole', 'Street'],
      ['Drain', 'Street'],
    ],
    days: Array.from({ length: 93 }, () => []),
    districts: Array.from({ length: 93 }, () => []),
  }
  function add(i, service, closed = 1, open = 0, zone = 1, x = 5, y = 7) {
    d.days[i].push(service, x, y, closed, open, 0)
    d.districts[i].push(zone)
  }
  add(0, 0, 1, 3)
  add(0, 0, 0, 1, 2)
  add(1, 0, 2)
  add(30, 0, 1)
  add(63, 0, 3)
  add(30, 1, 99)
  add(31, 2, 3)
  add(63, 0, 4, 1, 0, -1, -1)
  add(1, 0, 4, 0, 1, 8)
  add(30, 1, 4, 0, 1, 8)
  add(63, 2, 4, 0, 1, 8)
  return { d, add }
}
const f = { status: 'total' }
test('recurrence counts distinct months for a single service, preserving gaps and partial edges', () => {
  const { d } = sample()
  const h = recurring(d, f)
  assert.deepEqual(
    h.months.map((m) => m.partial),
    [true, false, false, false, true],
  )
  assert.equal(h.list.length, 1)
  const [s] = h.list
  assert.equal(spotID(d, s), '5-7')
  assert.equal(s.service, 'Noise')
  assert.deepEqual(s.counts, [7, 0, 1, 3, 0])
  assert.equal(s.peak, 0)
  assert.equal(s.active, 3)
  assert.equal(s.days, 4)
  assert.equal(s.total, 11)
  assert.equal(h.unmapped, 5)
  assert.equal(h.mapped, 125)
  assert.equal(h.best.get('8-7').active, 1)
})
test('volume breaks persistence ties then alphabetical order, each location counted once', () => {
  const { d, add } = sample()
  for (const i of [0, 63]) {
    add(i, 1)
    add(i, 2, 49)
  }
  assert.equal(recurring(d, f).list[0].service, 'Drain')
  add(63, 1)
  assert.equal(recurring(d, f).list[0].service, 'Pothole')
  assert.equal(recurring(d, { ...f, service: 'Noise' }).list[0].total, 11)
  assert.equal(recurring(d, { ...f, group: 'Code' }).list[0].total, 11)
})
test('district boundaries can split a cell and status filters apply before qualifying', () => {
  const { d } = sample()
  assert.equal(recurring(d, { ...f, hotZone: 1 }).list[0].total, 10)
  assert.equal(recurring(d, { ...f, hotZone: 2 }).list.length, 0)
  assert.equal(recurring(d, { ...f, hotZone: 2 }).best.get('5-7').total, 1)
  assert.equal(recurring(d, { status: 'open' }).list.length, 0)
  const h = recurring(d, { status: 'closed' })
  assert.equal(h.list[0].total, 7)
  assert.equal(h.unmapped, 4)
})
test('year selection stays fixed across rollover, rolling ranges include latest month', () => {
  const d = { start: '2025-04-01', days: Array(650) }
  assert.equal(monthsFor(d, 'all').length, 22)
  assert.equal(monthsFor(d, '6')[0].key, '2026-08')
  assert.equal(monthsFor(d)[0].key, '2026-02')
  assert.equal(monthsFor(d, '2026').at(-1).end, '2026-12-31')
})
test('nearby places respect distance and export preserves zeros and explicitly selected one-offs', () => {
  const { d } = sample()
  const h = recurring(d, f)
  const s = h.best.get('8-7')
  assert.equal(nearby(s, [{ lat: 30, lon: -106, name: 'Far' }]), 'Cell 8-7')
  assert.equal(nearby(s, [{ ...s, name: 'Park' }]), 'Near Park')
  const rows = parse(hotCsv(d, f, h, s), { columns: true })
  assert.equal(rows.length, 10)
  assert.equal(rows[0]['Selected cell'], 'true')
  assert.equal(rows[0].Qualifies, 'false')
  assert.equal(rows.at(-1)['Monthly reports'], '0')
  assert.equal(rows.at(-1)['Partial month'], 'true')
})
