import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { ids, initial, iso } from '../city/data.ts'
import { daily, joinHistory } from '../city/findings.ts'
import { lags, minimumPairs, thresholds, weatherLag } from '../city/weatherLag.ts'

function sample(length = 60, start = '2026-03-01') {
  const days = Array.from({ length }, (_, i) => ({ date: iso(start, i), n: i }))
  const obs = Object.fromEntries(days.map(({ date }) => [date, 0]))
  const put = (i, x) => {
    obs[days[i].date] = x
  }
  return { days, obs, put }
}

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
  assert.deepEqual(pair.wet, days.slice(20, 25))
  assert.deepEqual(pair.dry, days.slice(6, 11)) // Trace at day 14 makes week 2 unsuitable.
  assert.ok(result.series.every((x) => x.average === null))
  assert.equal(weatherLag(days, obs, 0.5).pairs[0].wet[1].date, days[22].date)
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
  assert.equal(r.pairs[0].dry[1].date, '2026-01-12')
  assert.equal(r.missing, 1)
  assert.deepEqual(r.excluded, { holiday: 1, incomplete: 3, repeat: 0, unmatched: 0 })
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

test('paired differences use equal weights, preserve zeros and limit outlier influence on the median', () => {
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
  assert.deepEqual(r.series[lags.indexOf(2)].average, { wet: 107 / 6, dry: 4 / 6, median: 2, higher: 4 })
  assert.deepEqual(r.series[0].average, { wet: 0, dry: 0, median: 0, higher: 0 })
})

test('published weather comparisons preserve the selected service and use disjoint calendar dates', () => {
  const source = JSON.parse(readFileSync('city/public/context/weather.json')).cities
  for (const id of ids) {
    const read = (folder) =>
      JSON.parse(gunzipSync(readFileSync('city/public/' + folder + '/' + id + '.bin')))
    const d = joinHistory(read('data'), read('context'))
    const service = {
      elpaso: 'Pothole',
      dc: 'Pothole',
      sf: 'Sewer',
      austin: 'TPW - Pothole Repair',
      houston: 'Drainage',
    }[id]
    const days = daily(d, { ...initial, service })
    const observations = source[id].observations
    for (const threshold of thresholds) {
      const { pairs, candidates, excluded, series } = weatherLag(days, observations, threshold)
      assert.equal(candidates, Object.values(excluded).reduce((a, b) => a + b, 0) + pairs.length)
      assert.equal(!!series[0].average, pairs.length >= minimumPairs)
      const observed = new Set()
      for (const { wet, dry } of pairs) {
        assert.ok(observations[wet[1].date] >= threshold)
        for (const [i, a] of wet.entries()) {
          const b = dry[i]
          assert.equal(observations[b.date], 0)
          const gap = (Date.parse(a.date) - Date.parse(b.date)) / 86400000
          assert.ok(gap >= 7 && gap <= 56 && gap % 7 === 0)
          for (const day of [a, b]) {
            assert.ok(!observed.has(day.date))
            observed.add(day.date)
            const row = d.days[(Date.parse(day.date) - Date.parse(d.start)) / 86400000]
            let n = 0
            for (let k = 0; k < row.length; k += 6)
              if (d.types[row[k]][0] === service) n += row[k + 3] + row[k + 4] + row[k + 5]
            assert.equal(day.n, n)
          }
        }
      }
    }
  }
})
