import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { ids, initial, iso } from '../city/data.ts'
import { daily } from '../city/findings.ts'
import { forecastRows } from '../city/forecastHistory.ts'
import { nextWeek } from '../city/projections.ts'
import {
  mergeHistory,
  readPublished,
  recordCity,
  validateHistory,
  version,
} from '../scripts/record-forecasts.mjs'

const first = '2026-07-01'
const time = (date) => Date.parse(date + 'T18:00:00Z')
function fixture(city, day, delay = 1) {
  const end = iso(day, -delay)
  const manifest = { checked: new Date(time(day) - 3600000).toISOString(), end }
  const data = {
    city,
    start: iso(end, -179),
    types: [
      ['Pothole', 'Street'],
      ['Noise', 'Code'],
      ['Rare', 'Code'],
    ],
    days: Array.from({ length: 180 }, (_, i) => [
      0,
      1,
      2,
      1,
      1,
      i % 3,
      0,
      -1,
      -1,
      2,
      0,
      0,
      1,
      1,
      2,
      3,
      0,
      0,
      ...(i >= 173 ? [2, 1, 2, 1, 0, 0] : []),
    ]),
  }
  return { data, manifest }
}
function publish(date, previous, delay = 1) {
  const cities = {}
  for (const city of ids) {
    const { data, manifest } = fixture(city, date, delay)
    cities[city] = recordCity(data, previous?.cities[city], manifest, time(date))
  }
  return validateHistory({ schema: 1, cities }, time(date))
}

test('issued forecasts match the dashboard at every lead, including unmapped reports and all statuses', () => {
  const history = publish(first)
  const { data } = fixture('elpaso', first)
  for (const service of ['', 'Pothole', 'Noise']) {
    const rows = forecastRows(history, 'elpaso', service)
    const week = nextWeek(daily(data, { ...initial, service }), iso(first, 1))
    assert.equal(rows.length, 7)
    for (const [i, row] of rows.entries()) {
      assert.equal(row.version, version)
      assert.equal(row.issuedDay, first)
      assert.equal(row.lead, i + 1)
      assert.equal(row.date, week.projection[i].date)
      assert.equal(row.predicted, week.projection[i].n)
      assert.equal(row.through, week.through)
      assert.equal(row.actual, null)
      assert.equal(row.verified, null)
    }
  }
  assert.deepEqual(forecastRows(history, 'elpaso', 'Rare'), [])
  assert.deepEqual(forecastRows(history, 'elpaso', 'Unknown'), [])
  assert.deepEqual(forecastRows(undefined, 'elpaso'), [])
  assert.deepEqual(forecastRows({ schema: 1 }, 'elpaso'), [])
})

test('first daily issue is immutable, and only complete target dates become verified', () => {
  const seed = publish(first)
  const original = structuredClone(seed)
  const sameDay = fixture('elpaso', first)
  sameDay.data.days.at(-1)[3] = 700
  const entry = recordCity(sameDay.data, seed.cities.elpaso, sameDay.manifest, time(first) + 1000)
  assert.deepEqual(entry, original.cities.elpaso)
  const second = publish('2026-07-02', seed)
  assert.ok(forecastRows(second, 'elpaso').every((r) => r.actual === null))
  const third = publish('2026-07-03', second)
  const rows = forecastRows(third, 'elpaso')
  assert.equal(rows[0].issuedDay, '2026-07-03')
  assert.equal(rows.length, 21)
  assert.deepEqual(
    rows.filter((r) => r.actual !== null).map((r) => [r.date, r.lead, r.actual]),
    [['2026-07-02', 1, 10]],
  )
  // After a missed refresh, two distinct leads share one newly published actual.
  const fifth = publish('2026-07-05', third)
  const all = forecastRows(fifth, 'elpaso')
  assert.deepEqual(
    all.filter((r) => r.date === '2026-07-03').map((r) => r.lead),
    [1, 2],
  )
  assert.equal(new Set(all.filter((r) => r.date === '2026-07-03').map((r) => r.actual)).size, 1)
  assert.equal(all.find((r) => r.date === '2026-07-02').actual, 10)
  assert.equal(all.filter((r) => r.issuedDay === '2026-07-04').length, 0)
  assert.deepEqual(seed, original)
})

test('service identities survive reordering and an observed zero is distinct from a pending count', () => {
  const seed = publish(first)
  const date = '2026-07-03'
  const { data, manifest } = fixture('elpaso', date)
  data.types = [
    ['Noise', 'Code'],
    ['Pothole', 'Street'],
    ['New', 'Street'],
  ]
  data.days[data.days.length - 1] = [1, 1, 2, 7, 0, 0, 2, 1, 2, 5, 0, 0]
  const latest = recordCity(data, seed.cities.elpaso, manifest, time(date))
  const history = validateHistory({ ...seed, cities: { ...seed.cities, elpaso: latest } }, time(date))
  const actual = (s) => forecastRows(history, 'elpaso', s).find((r) => r.date === '2026-07-02').actual
  assert.equal(actual(''), 12)
  assert.equal(actual('Noise'), 0)
  assert.equal(actual('Pothole'), 7)
  assert.deepEqual(forecastRows(history, 'elpaso', 'New'), [])
})

test('city time zones control the issuance day and stale, partial or regressing data is refused', () => {
  const now = Date.parse('2026-07-02T05:00:00Z') // 11 PM in El Paso, 1 AM in DC
  const { data, manifest } = fixture('elpaso', first)
  const local = recordCity(data, undefined, manifest, now)
  assert.equal(local.issues[0].day, first)
  assert.equal(recordCity({ ...data, city: 'dc' }, undefined, manifest, now).issues[0].day, '2026-07-02')
  assert.throws(() => recordCity(data, undefined, manifest, time('2026-07-03')), /Refresh/)
  const partial = fixture('elpaso', first, 0)
  assert.throws(() => recordCity(partial.data, undefined, partial.manifest, now), /unfinished/)
  const regressed = fixture('elpaso', first, 2)
  assert.throws(() => recordCity(regressed.data, local, regressed.manifest, now), /regressed/)
})

test('remote and local copies merge only when immutable prefixes agree', () => {
  const seed = publish(first)
  const next = publish('2026-07-04', seed)
  const now = time('2026-07-04')
  assert.deepEqual(mergeHistory(seed, next, now), next)
  assert.deepEqual(mergeHistory(next, seed, now), next)
  const changed = structuredClone(next)
  changed.cities.elpaso.issues[0].eighths[1][3]++
  assert.throws(() => mergeHistory(seed, changed, now), /conflicting issues/)
  changed.cities.elpaso = structuredClone(next.cities.elpaso)
  changed.cities.elpaso.outcomes[0].counts[1]++
  changed.cities.elpaso.outcomes[0].counts[0]++
  assert.throws(() => mergeHistory(next, changed, now), /conflicting outcomes/)
})

test('history validation rejects missing or premature outcomes and unexpected fields', () => {
  const history = publish('2026-07-04', publish(first))
  const now = time('2026-07-04')
  for (const alter of [
    (c) => c.outcomes.shift(),
    (c) => c.outcomes.pop(),
    (c) => (c.outcomes[0].verified = '2026-07-02T19:00:00.000Z'),
    (c) => c.issues[0].eighths[1].pop(),
    (c) => (c.issues[0].eighths[1][2] = -1),
    (c) => (c.issues[0].version = 'unknown'),
    (c) => (c.issues[0].comment = 'extra'),
    (c) => c.services.push('https://example.org'),
    (c) => c.issues.reverse(),
  ]) {
    const copy = structuredClone(history)
    alter(copy.cities.elpaso)
    assert.throws(() => validateHistory(copy, now))
  }
})

test('CI bootstrap only accepts a fresh single-issue seed and an explicit 404', async () => {
  const seed = publish(first)
  const next = publish('2026-07-02', seed)
  const now = time('2026-07-02')
  const response = (status, value, asOf = now) => async (url, options) => {
    assert.equal(url, 'https://cityscope.ivangris.com/context/predictions.json?asof=' + asOf)
    assert.equal(options.redirect, 'error')
    return new Response(JSON.stringify(value), { status })
  }
  assert.deepEqual(await readPublished(seed, false, response(200, next), now), next)
  assert.deepEqual(await readPublished(seed, true, response(404), now), seed)
  await assert.rejects(readPublished(seed, false, response(404), now))
  await assert.rejects(readPublished(next, true, response(404), now))
  const expired = time('2026-07-04')
  await assert.rejects(readPublished(seed, true, response(404, undefined, expired), expired), /Expired bootstrap seed/)
  await assert.rejects(readPublished(seed, true, response(503), now))
  await assert.rejects(readPublished(seed, true, response(200, { schema: 2 }), now))
})

test('published payload has a complete lead set for each city-wide issue', () => {
  const snapshot = validateHistory(JSON.parse(readFileSync('city/public/context/predictions.json')))
  for (const city of ids) {
    const rows = forecastRows(snapshot, city)
    assert.equal(rows.length, 7 * snapshot.cities[city].issues.length)
    assert.ok(rows.every((r) => r.through < r.issuedDay && r.issuedDay < r.date))
  }
})
