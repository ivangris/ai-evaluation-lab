import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { ids, initial, iso } from '../city/data.ts'
import { daily, joinHistory } from '../city/findings.ts'
import {
  isRainService,
  lags,
  minimumPairs,
  rainServices,
  thresholds,
  weatherLag,
} from '../city/weatherLag.ts'

const grass = 'Overgrown Grass/Weeds/Trash'

function sample(length = 60, start = '2026-03-01') {
  const days = Array.from({ length }, (_, i) => ({ date: iso(start, i), n: i }))
  const obs = Object.fromEntries(days.map(({ date }) => [date, 0]))
  const put = (i, x) => {
    obs[days[i].date] = x
  }
  return { days, obs, put }
}

test('rain scenarios are opt-in by city and service', () => {
  for (const id of ids) {
    for (const service of ['', 'Traffic Signal', 'All services', 'Water/Sewer/Drainage Billing'])
      assert.equal(isRainService(id, service), false)
  }
  assert.deepEqual(rainServices.elpaso, ['Pothole', grass])
  assert.equal(isRainService('houston', 'Drainage'), true)
  assert.equal(isRainService('dc', 'Drainage'), false)
})

test('weather windows group consecutive readings and select only prior dry weekdays', () => {
  const { days, obs, put } = sample()
  put(21, 0.1)
  put(22, 0.7)
  put(26, 0.1)
  put(14, 'T')
  const result = weatherLag(days, obs, 0.1)
  assert.equal(result.candidates, 3)
  assert.equal(result.excluded.repeat, 2)
  assert.equal(result.pairs.length, 1)
  const [pair] = result.pairs
  assert.deepEqual(pair.wet, days.slice(21, 25))
  assert.deepEqual(pair.dry, days.slice(7, 11)) // Trace at day 14 makes week 2 unsuitable.
  assert.deepEqual(
    result.series.map((x) => x.lag),
    [0, 1, 2, 3],
  )
  assert.ok(result.series.every((x) => x.average === null))
  assert.equal(weatherLag(days, obs, 0.5).pairs[0].wet[0].date, days[22].date)
})

test('weather matching rejects gaps, truncated outcomes, missing readings and observed holidays', () => {
  const { days, obs, put } = sample(43, '2026-01-01')
  put(1, 0.3)
  put(18, 0.3) // MLK Day occurs within the observation window.
  put(25, 0.3)
  put(32, 0.3)
  put(35, null)
  put(42, 0.3)
  const r = weatherLag(days, obs, 0.1)
  assert.equal(r.pairs.length, 1)
  assert.equal(r.pairs[0].dry[0].date, '2026-01-12')
  assert.equal(r.missing, 1)
  assert.deepEqual(r.excluded, { holiday: 1, incomplete: 3, repeat: 0, unmatched: 0, overlap: 0 })
  assert.equal(
    weatherLag(
      days.filter((_, i) => i !== 24),
      obs,
      0.1,
    ).pairs.length,
    0,
  )
  assert.equal(weatherLag(days, {}, 0.1).missing, days.length)
  assert.throws(() => weatherLag(days, obs, 0))
})

test('a dry match cannot be reused or come from more than eight weeks earlier', () => {
  const { days, obs, put } = sample(78)
  put(11, 0.1)
  put(18, 0.2)
  put(74, 0.3)
  for (let i = 25; i < 74; i += 7) put(i, 'T')
  const r = weatherLag(days, obs, 0.1)
  assert.equal(r.pairs.length, 1)
  assert.equal(r.excluded.unmatched, 2)
})

test('matched changes include zeros and show variation across events without reordering dates', () => {
  const { days, obs, put } = sample(89)
  days.forEach((day) => (day.n = 0))
  for (let i = 0; i < 6; i++) {
    const wet = 11 + i * 14
    put(wet, 0.1)
    days[wet + 2].n = [4, 0, 3, 0, 99, 1][i]
    days[wet - 7 + 2].n = [0, 1, 0, 3, 0, 0][i]
  }
  const r = weatherLag(days, obs, 0.1)
  assert.equal(r.pairs.length, 6)
  assert.deepEqual(r.series[lags.indexOf(2)].average, {
    wet: 107 / 6,
    dry: 4 / 6,
    difference: 103 / 6,
    higher: 4,
    low: -3,
    high: 99,
  })
  assert.deepEqual(r.series[0].average, { wet: 0, dry: 0, difference: 0, higher: 0, low: 0, high: 0 })
  assert.deepEqual(
    r.pairs.map((pair) => pair.wet[2].n),
    [4, 0, 3, 0, 99, 1],
  )
})

test('grass compares day seven only with enough complete weeklong pairs', () => {
  const long = sample(160, '2026-01-01')
  for (const i of [23, 65, 86, 128, 146]) long.put(i, 0.2)
  const full = weatherLag(long.days, long.obs, 0.1, grass)
  assert.equal(full.weekCount, 5)
  assert.equal(full.horizon, 7)
  assert.deepEqual(
    full.series.map((x) => x.lag),
    [0, 1, 2, 3, 7],
  )
  for (const { wet, dry } of full.pairs) {
    assert.equal(wet[4].date, iso(wet[0].date, 7))
    assert.equal(dry[4].date, iso(dry[0].date, 7))
  }
  // A missing reading on day six prevents using the entire extended window.
  long.put(29, null)
  const short = weatherLag(long.days, long.obs, 0.1, grass)
  assert.equal(short.weekCount, 4)
  assert.equal(short.horizon, 3)
  assert.deepEqual(
    short.series.map((x) => x.lag),
    [0, 1, 2, 3],
  )
})

test('published weather comparisons preserve the selected service and use disjoint calendar dates', () => {
  const source = JSON.parse(readFileSync('city/public/context/weather.json')).cities
  for (const id of ids) {
    const read = (folder) =>
      JSON.parse(gunzipSync(readFileSync('city/public/' + folder + '/' + id + '.bin')))
    const d = joinHistory(read('data'), read('context'))
    const observations = source[id].observations
    for (const service of rainServices[id]) {
      assert(d.types.some(([name]) => name === service))
      const status = service === 'Pothole' ? 'open' : 'total'
      const days = daily(d, { ...initial, service, status })
      for (const threshold of thresholds) {
        const { pairs, candidates, excluded, series, horizon } = weatherLag(
          days,
          observations,
          threshold,
          service,
        )
        assert.equal(candidates, Object.values(excluded).reduce((a, b) => a + b, 0) + pairs.length)
        assert.equal(!!series[0].average, pairs.length >= minimumPairs)
        const dates = pairs.map((p) => p.wet[0].date)
        assert.deepEqual(dates, dates.slice().sort())
        const observed = new Set()
        for (const { wet, dry } of pairs) {
          assert.ok(observations[wet[0].date] >= threshold)
          for (let i = -1; i <= horizon; i++) {
            const date = iso(dry[0].date, i)
            assert.equal(observations[date], 0)
            for (const day of [date, iso(wet[0].date, i)]) {
              assert(!observed.has(day))
              observed.add(day)
            }
          }
          for (const [i, a] of wet.entries()) {
            const b = dry[i]
            assert.equal(a.date, iso(wet[0].date, series[i].lag))
            assert.equal(b.date, iso(dry[0].date, series[i].lag))
            assert.equal(observations[b.date], 0)
            const gap = (Date.parse(a.date) - Date.parse(b.date)) / 86400000
            assert.ok(gap >= 7 && gap <= 56 && gap % 7 === 0)
            for (const day of [a, b]) {
              const row = d.days[(Date.parse(day.date) - Date.parse(d.start)) / 86400000]
              let n = 0
              for (let k = 0; k < row.length; k += 6)
                if (d.types[row[k]][0] === service)
                  n += status === 'open' ? row[k + 4] : row[k + 3] + row[k + 4] + row[k + 5]
              assert.equal(day.n, n)
            }
          }
        }
      }
    }
  }
})
