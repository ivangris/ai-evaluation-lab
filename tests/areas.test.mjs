import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'csv-parse/sync'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { initial, iso, summarize, csv, ids } from '../city/data.ts'
import { per10k, population, rankFlip } from '../city/population.ts'
import { joinHistory, analysis, span } from '../city/findings.ts'
import { districtCounts, districtPair, districtStats } from '../city/areas.ts'
const get = (dir, city) =>
  JSON.parse(gunzipSync(readFileSync('city/public/' + dir + '/' + city + '.bin')))
test('city denominators are comparable place estimates and preserve raw zero', () => {
  assert.deepEqual(new Set(ids), new Set(Object.keys(population)))
  assert.deepEqual(population, {
    dc: 693645,
    elpaso: 683012,
    sf: 826079,
    austin: 1002632,
    houston: 2397315,
  })
  for (const city of ids) {
    assert.equal(per10k(population[city], city), 10000)
    assert.equal(per10k(0, city), 0)
  }
})
test('a population comparison calls out only strict reversals, even after swapping cities', () => {
  const expected = { volume: 'houston', rate: 'austin' }
  assert.deepEqual(rankFlip('houston', 380668, 'austin', 266447), expected)
  assert.deepEqual(rankFlip('austin', 266447, 'houston', 380668), expected)
  assert.equal(rankFlip('houston', 2, 'austin', 2), null)
  assert.equal(rankFlip('austin', population.austin, 'houston', population.houston), null)
  assert.equal(rankFlip('houston', 10, 'elpaso', 0), null)
})
test('two sides of the same 500 m cell stay independent with unknown locations excluded', () => {
  const d = {
    city: 'elpaso',
    grid: [31.7, -106.4, 0.005, 0.005],
    start: '2026-01-01',
    types: [
      ['Noise', 'Noise'],
      ['Pothole', 'Roads'],
    ],
    districts: [[1, 7, 0, 7]],
    days: [[0, 1, 1, 1, 2, 0, 0, 1, 1, 7, 0, 1, 0, 2, 4, 10, 0, 0, 1, 2, 3, 5, 0, 0]],
  }
  const f = { ...initial, start: 0, end: 0 }
  assert.deepEqual(districtCounts(d, f), [10, 3, 0, 0, 0, 0, 0, 13, 0])
  assert.deepEqual(
    districtCounts(d, { ...f, group: 'Noise', status: 'open' }),
    [0, 2, 0, 0, 0, 0, 0, 0, 0],
  )
  const [local, rest] = districtPair(d, 1)
  assert.equal(summarize(local, f).total.total, 3)
  assert.equal(summarize(rest, f).total.total, 13)
  assert.equal(summarize(d, f).cells.find((v) => v.total === 11).total, 11)
  assert.throws(() => districtPair(d, 0))
  assert.throws(() => districtPair(d, 9))
})
test('2026 data stays continuous with full-year windows, including when there is no prior year', () => {
  for (const city of ids) {
    const d = get('data', city),
      h = get('context', city),
      full = joinHistory(d, h)
    const end = iso(d.start, 179)
    const f = {
      ...initial,
      focus: { start: '2026-01-01', end: end < '2026-12-31' ? end : '2026-12-31' },
    }
    const info = analysis(full, summarize(d, f))
    assert.equal(
      info.actual.days.length,
      1 + (Date.parse(f.focus.end) - Date.parse(f.focus.start)) / 86400000,
    )
    assert.ok(info.actual.days.every((day) => day.total > 0))
    assert.equal(info.reference, null)
    assert.equal(full.count, d.count + h.count)
    if (city !== 'elpaso') continue
    const result = districtStats(info, 8)
    assert.equal(result.recent.start, iso(f.focus.end, -29))
    assert.equal(result.prior.end, iso(f.focus.end, -30))
    assert.equal(
      result.local.total.total + result.rest.total.total + result.counts[0],
      info.actual.total.total,
    )
    assert.equal(result.local.total.total, result.counts[8])
    assert.equal(result.counts.length, 9)
  }
})
test('district exports reconcile filtered totals on both sides in historical and recent windows', () => {
  const data = get('data', 'elpaso'),
    full = joinHistory(data, get('context', 'elpaso'))
  for (const focus of [span('2026-01-01', 60), undefined]) {
    const f = { ...initial, focus, service: 'Pothole' }
    const info = analysis(full, summarize(data, f))
    const r = districtStats(info, 8)
    assert.ok(r.available)
    const rows = parse(csv([r.local, r.rest]), { columns: true })
    for (const s of [r.local, r.rest]) {
      assert.equal(
        rows.filter((v) => v.Area === s.d.area).reduce((a, v) => a + Number(v.Requests), 0),
        s.total.total,
      )
    }
    assert.equal(
      r.counts.reduce((a, b) => a + b),
      info.actual.total.total,
    )
    assert.equal(
      r.compare[0].previous.total.total +
        r.compare[1].previous.total.total +
        districtCounts(full, info.reference.f)[0],
      info.reference.total.total,
    )
    assert.equal(r.services.length, 1)
    assert.ok(!csv([r.local, r.rest]).includes('Population'))
  }
})
