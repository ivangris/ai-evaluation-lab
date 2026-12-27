import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { initial, iso, summarize } from '../city/data.ts'
import { joinHistory } from '../city/findings.ts'
import { durations, openAges } from '../city/durations.ts'

const d = {
  city: 'austin',
  start: '2026-01-01',
  grid: [30, -97, 0.005, 0.005],
  types: [
    ['Pothole', 'Roads'],
    ['Leak', 'Water'],
  ],
  days: [
    [0, 1, 1, 10, 0, 0, 1, 1, 1, 2, 0, 0],
    [0, -1, -1, 1, 0, 0],
    [1, 0, 0, 0, 3, 0],
  ],
  durations: [
    // 5 within the first 24 hours, 2 more up to 72 hours, one each at
    // the 30 day boundary and beyond it, and one invalid time.
    [0, -1, 1, 0, 0, 3, 0, 25, 2, 0, 50, 2, 0, 77, 1, 0, 78, 1, 1, 111, 2],
    [0, -1, 1],
    [],
  ],
}
const result = (start, end, selection = {}, prior = false) =>
  durations(summarize(d, { ...initial, start, end, ...selection }, prior))

test('nearest ranks use inclusive time buckets, exclude invalid closures and honor filters', () => {
  const r = result(0, 0, { service: 'Pothole' })
  assert.deepEqual([r.closed, r.measured, r.missing], [10, 9, 1])
  assert.equal(r.median, '23–24 hours')
  assert.equal(r.p90, '30–31 days')
  assert.equal(r.within24, 5)
  assert.equal(r.over30, 1)
  assert.deepEqual(
    r.bands.map((b) => b.count),
    [5, 2, 0, 0, 1, 1],
  )
  assert.deepEqual(result(1, 1, { group: 'Roads', status: 'closed' }, true), r)
  assert.equal(result(0, 0, { group: 'Water' }).median, 'Over 365 days')
  assert.equal(result(0, 2).measured, 11)
  assert.equal(result(0, 2).missing, 2)
})

test('no invented durations for unsupported feeds, no closures, invalid times or filtered-out closures', () => {
  for (const status of ['other', 'open']) assert.equal(result(0, 2, { status }), null)
  for (const day of [1, 2]) {
    const r = result(day, day)
    assert.equal(r.measured, 0)
    assert.equal(r.over30, 0)
    assert.equal(r.median, null)
    assert.equal(r.p90, null)
    assert.equal(r.missing, day === 1 ? 1 : 0)
  }
  assert.equal(
    durations(
      summarize({ ...d, city: 'elpaso', durations: undefined }, { ...initial, start: 0, end: 2 }),
    ),
    null,
  )
})

test('currently open cohorts age to the same reporting cutoff, and include unmapped requests', () => {
  const days = Array.from({ length: 33 }, (_, i) => [0, -1, -1, 1, [0, 1, 2, 32].includes(i) ? 1 : 0, 0])
  const data = { ...d, days, durations: undefined, city: 'elpaso' }
  const ages = (start, end, prior = false) =>
    openAges(summarize(data, { ...initial, start, end }, prior))
  assert.deepEqual(ages(0, 32), { open: 4, over30: 2, oldest: 32, median: 30.5, asOf: '2026-02-02' })
  assert.deepEqual(ages(2, 3, true), ages(0, 1))
  assert.deepEqual(ages(30, 31), { open: 0, over30: 0, oldest: null, median: null, asOf: '2026-02-02' })
  assert.equal(ages(32, 32).median, 0)
})

test('historical service indices are remapped across both report files', () => {
  const h = {
    ...d,
    start: iso(d.start, -1),
    types: d.types.slice().reverse(),
    days: [[1, 0, 0, 3, 0, 0]],
    durations: [[1, 0, 3]],
  }
  const both = joinHistory(d, h)
  assert.deepEqual(both.durations[0], [0, 0, 3])
  const r = durations(summarize(both, { ...initial, start: 0, end: 1, service: 'Pothole' }))
  assert.equal(r.median, '≤15 min')
  assert.equal(r.measured, 12)
})

test('all four published time feeds reconcile their history and share the same inclusive cutoff', () => {
  for (const city of ['austin', 'dc', 'houston', 'sf']) {
    const file = (folder) =>
      JSON.parse(gunzipSync(readFileSync('city/public/' + folder + '/' + city + '.bin')))
    const current = file('data'),
      history = file('context')
    const data = joinHistory(current, history)
    assert.equal(data.durations.length, data.days.length)
    for (const dataset of [data, current, history]) {
      const s = summarize(dataset, { ...initial, start: 0, end: dataset.days.length - 1 })
      const r = durations(s)
      const rows = dataset.durations
      const invalid = rows.reduce(
        (n, row) => n + row.reduce((t, b, i) => (i % 3 === 1 && b === -1 ? t + row[i + 1] : t), 0),
        0,
      )
      assert.equal(r.measured + invalid, s.total.closed)
      assert.equal(r.missing, invalid)
      assert.equal(
        r.measured,
        r.bands.reduce((n, b) => n + b.count, 0),
      )
      assert.equal(r.over30, r.bands.at(-1).count)
      assert.equal(r.within24, r.bands[0].count)
    }
  }
})
