import test from 'node:test'
import assert from 'node:assert/strict'
import { iso } from '../city/data.ts'
import {
  addMonths,
  largestChanges,
  latestWeather,
  localDate,
  nextWeek,
  occasions,
  popular,
  seasonal,
  specialDays,
} from '../city/projections.ts'

const series = (first, length, count) =>
  Array.from({ length }, (_, i) => ({ date: iso(first, i), n: count(i) }))

test('next week matches weekdays using only the most recent eight weeks', () => {
  const days = series('2026-01-05', 126, (i) => 1 + (i % 7))
  const first = iso(days.at(-1).date, 3)
  const plan = nextWeek(days, first)
  assert.equal(plan.from, days[70].date)
  assert.equal(plan.through, days[125].date)
  assert.deepEqual(
    plan.projection.map((d) => d.n),
    [3, 4, 5, 6, 7, 1, 2],
  )
  assert.equal(plan.total, 28)
  assert.equal(plan.trials, 56)
  assert.equal(plan.averageError, 0)
  assert.equal(plan.flatError, 12 / 7)
  for (const [i, item] of plan.projection.entries()) {
    assert.equal(item.date, iso(first, i))
    assert.equal(item.examples.length, 8)
    assert.ok(item.examples.every((d) => d.date <= plan.through && d.date >= plan.from))
    assert.equal(item.min, item.n)
    assert.equal(item.max, item.n)
  }
})

test('weekly backtest respects publication lag and freezes each whole evaluation week', () => {
  const days = series('2026-01-05', 126, () => 4)
  // One spike on the day before the final evaluation week. With a three-day
  // gap this value may affect the observed error, but no subsequent forecast.
  days[118].n += 56
  const run = (gap) => nextWeek(days, iso(days.at(-1).date, gap))
  const delayed = run(3)
  assert.equal(delayed.averageError, 56 / 56)
  assert.equal(delayed.flatError, 56 / 56)
  // With no reporting delay the spike enters the last training window. It
  // adds 7 to the error on one weekday or 1 each day for the flat estimate.
  assert.equal(run(1).averageError, 63 / 56)
  assert.equal(run(1).flatError, 63 / 56)
  days[118].n -= 56
  days[119].n += 56
  assert.equal(run(1).flatError, 56 / 56)
  assert.equal(run(1).averageError, 56 / 56)
})

test('no estimates from short, sparse, stale or already observed windows', () => {
  const days = series('2025-11-10', 112, () => 1)
  const end = days.at(-1).date
  assert.equal(nextWeek(days.slice(1), iso(end, 1)), null)
  assert.equal(nextWeek(days, end), null)
  assert.equal(nextWeek(days, iso(end, 9)), null)
  assert.equal(nextWeek(days, iso(end, 8)).trials, 49)
  for (const d of days.slice(-49)) d.n = 0
  assert.equal(nextWeek(days, iso(end, 1)), null)
  days.at(-1).n = 1
  assert.equal(nextWeek(days, iso(end, 1)).total, 1)
})

test('city calendars handle year rollover and daylight saving, freshness uses NWS issuance', () => {
  const winter = Date.parse('2027-01-01T06:30:00Z')
  assert.equal(localDate('elpaso', winter), '2026-12-31')
  assert.equal(localDate('houston', winter), '2027-01-01')
  assert.equal(localDate('elpaso', Date.parse('2026-07-04T06:30:00Z')), '2026-07-04')
  const outlook = { issued: '2026-12-31T11:30:00-07:00', checked: '2027-01-01T06:30:00Z', cached: true }
  const issued = Date.parse(outlook.issued)
  assert.equal(latestWeather(outlook, winter), outlook)
  assert.equal(latestWeather(outlook, issued - 1), undefined)
  assert.equal(latestWeather(outlook, issued + 36 * 3600000), outlook)
  assert.equal(latestWeather(outlook, issued + 36 * 3600000 + 1), undefined)
  assert.equal(latestWeather({ issued: 'invalid' }, winter), undefined)
  assert.equal(latestWeather(undefined, winter), undefined)
})

test('seasonal outlook uses only complete matching months and adjusts for leap years', () => {
  const days = [
    ...series('2023-02-02', 27, () => 100),
    ...series('2024-02-01', 29, () => 2),
    ...series('2025-02-01', 28, () => 4),
    ...series('2025-12-01', 26, () => 100),
  ]
  assert.equal(addMonths('2025-12-31', 2), '2026-02-01')
  const months = seasonal(days, '2025-12-27')
  assert.equal(months.length, 12)
  assert.equal(months[0].start, '2026-01-01')
  assert.equal(months[1].expected, 84)
  assert.deepEqual(
    months[1].examples.map((v) => v.n),
    [58, 112],
  )
  assert.equal(months[11].expected, null)
  assert.equal(seasonal(days, '2027-12-01')[1].expected, 87)
})

test('July 4 uses the celebration date, and controls are earlier matching weekdays', () => {
  const days = series('2026-06-01', 36, () => 2)
  days.find((d) => d.date === '2026-07-03').n = 99 // Friday office observance
  days.find((d) => d.date === '2026-07-04').n = 12 // Saturday celebration
  assert.equal(occasions(2026).find((e) => e.name === 'July 4').date, '2026-07-04')
  const july = specialDays(days, '2026-07-06').find((e) => e.name === 'July 4')
  assert.equal(july.date, '2027-07-04')
  assert.equal(july.observed, 12)
  assert.equal(july.usual, 2)
  assert.deepEqual(july.past[0].dates, ['2026-06-27', '2026-06-20', '2026-06-13', '2026-06-06'])
  assert.equal(specialDays(days.slice(6), '2026-07-06').find((e) => e.name === 'July 4').usual, null)
})

test('prior holiday controls skip holidays, including other named occasions', () => {
  const days = series('2025-10-25', 70, () => 2)
  const plan = specialDays(days, '2026-01-03')
  const christmas = plan.find((e) => e.name === 'Christmas Day')
  const newYear = plan.find((e) => e.name === 'New Year’s Eve')
  assert.deepEqual(christmas.past[0].dates, ['2025-12-18', '2025-12-11', '2025-12-04', '2025-11-20'])
  assert.deepEqual(newYear.past[0].dates, ['2025-12-17', '2025-12-10', '2025-12-03', '2025-11-26'])
  assert.equal(new Set(plan.map((e) => e.name)).size, plan.length)
})

test('top five combines statuses and unmapped records and changes follow the net direction', () => {
  const types = ['Zoo', 'Park', 'Oil', 'Noise', 'Signal', 'Drain'].map((name) => [name, 'Group'])
  const rows = types.flatMap((_, i) => [i, 2, 3, i + 1, 0, 0])
  const data = { types, days: [[0, 2, 3, 99, 0, 0], rows, [1, -1, -1, 0, 2, 1], rows] }
  assert.deepEqual(popular(data, 1, 2), [
    { name: 'Drain', n: 6 },
    { name: 'Park', n: 5 },
    { name: 'Signal', n: 5 },
    { name: 'Noise', n: 4 },
    { name: 'Oil', n: 3 },
  ])
  const totals = (ns) => new Map(ns.map((total, i) => [i, { total }]))
  const current = totals([0, 4, 3, 3, 2, 1])
  const previous = totals([5, 1, 3, 1])
  assert.deepEqual(largestChanges(data, current, previous, 1), [{ service: 'Park', n: 4, diff: 3 }])
  assert.deepEqual(largestChanges(data, previous, current), [
    { service: 'Park', n: 1, diff: -3 },
    { service: 'Noise', n: 1, diff: -2 },
    { service: 'Signal', n: 0, diff: -2 },
  ])
  assert.deepEqual(largestChanges(data, current, current), [])
})
