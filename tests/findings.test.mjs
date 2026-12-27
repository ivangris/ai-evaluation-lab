import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, iso, report } from '../city/data.ts'
import {
  adjustedBase,
  analysis,
  change,
  compareStart,
  context,
  daily,
  dateWindow,
  eventComparison,
  findings,
  historyStats,
  holidays,
  joinHistory,
  span,
  view,
} from '../city/findings.ts'

// Dates, service IDs and map cells below are independent of the current release.
const signal = ['Signal', 'Lighting']
const noise = ['Noise', 'Noise']
const cell = (id, closed, open = 0, other = 0, x = 1) => [id, x, x, closed, open, other]
function dataset(start, days, types = [signal]) {
  let count = 0
  let mapped = 0
  for (const row of days) {
    for (let k = 0; k < row.length; k += 6) {
      const n = row[k + 3] + row[k + 4] + row[k + 5]
      count += n
      if (row[k + 1] >= 0) mapped += n
    }
  }
  return { city: 'elpaso', start, grid: [31.6, -106.6, 0.005, 0.006], types, count, mapped, days }
}
function series(start, values) {
  const d = dataset(
    start,
    values.map((n) => cell(0, n)),
  )
  return view(d, initial, span(start, values.length))
}

test('policy comparisons require two complete four-week windows for the selected service', () => {
  const d = dataset(
    '2025-08-04',
    Array.from({ length: 56 }, (_, i) => [...cell(0, i < 28 ? 2 : 1), ...cell(1, 8)]),
    [signal, noise],
  )
  const s = view(d, { ...initial, service: 'Signal' }, span(d.start, 56))
  const event = {
    kind: 'policy',
    city: d.city,
    start: '2025-09-01',
    end: '2025-09-01',
    services: ['Signal'],
  }
  assert.deepEqual(eventComparison(s, event), {
    a: 28,
    b: 56,
    after: span(event.start, 28),
    before: span(d.start, 28),
  })
  for (const start of ['2025-08-31', '2025-09-02'])
    assert.equal(eventComparison(s, { ...event, start, end: start }), null)
  for (const changed of [{ services: ['Noise'] }, { kind: 'weather' }, { city: 'dc' }])
    assert.equal(eventComparison(s, { ...event, ...changed }), null)
})

test('comparison windows preserve duration and anchor to a weekday, prior year or custom date', () => {
  const period = span('2026-11-27', 30)
  assert.equal(period.end, '2026-12-26')
  assert.equal(compareStart(period, 'previous'), '2026-10-28')
  assert.equal(compareStart(period, 'weekdays'), '2026-10-23')
  assert.equal(compareStart(span('2024-03-11', 14), 'weekdays'), '2024-02-26')
  assert.equal(compareStart(period, 'year'), '2025-11-27')
  assert.equal(compareStart(span('2024-02-29', 3), 'year'), '2023-02-28')
  assert.equal(compareStart(period, '2026-01-01'), '2026-01-01')
  assert.equal(compareStart(period, '2026-02-30'), '2026-10-28')
})

test('joined history remaps each service by label while preserving coordinates, counts and inputs', () => {
  const history = dataset(
    '2024-02-28',
    [[...cell(0, 3), ...cell(1, 0, 2, 0, -1)], cell(2, 0, 1, 1, 3)],
    [noise, ['Retired', 'Legacy'], signal],
  )
  const active = dataset('2024-03-01', [cell(0, 5, 6, 0, 3)], [signal, noise])
  const original = structuredClone({ active, history })
  const joined = joinHistory(active, history)
  assert.deepEqual(joined.types, [signal, noise, ['Retired', 'Legacy']])
  assert.deepEqual(joined.days[0], [...cell(1, 3), ...cell(2, 0, 2, 0, -1)])
  assert.equal(joined.count, 18)
  assert.equal(joined.mapped, 16)
  const f = { ...initial, group: 'Lighting', service: 'Signal', status: 'open' }
  assert.deepEqual(
    daily(joined, f).map((d) => d.n),
    [0, 1, 6],
  )
  const dates = span('2024-02-29', 2)
  const selected = view(joined, f, dates)
  assert.deepEqual(dateWindow(selected), dates)
  assert.equal(selected.total.total, 7)
  assert.equal(selected.cells.length, 1)
  assert.equal(selected.cells[0].types.get(0), 7)
  assert.deepEqual({ active, history }, original)
})

test('incompatible history, gaps and overlaps leave the live series intact', () => {
  const active = dataset('2025-01-01', [cell(0, 2)])
  const old = dataset('2024-12-31', [cell(0, 3)])
  for (const patch of [
    { city: 'dc' },
    { start: '2024-12-30' },
    { start: '2025-01-01' },
    { grid: [0, 0, 1, 1] },
  ]) {
    assert.equal(joinHistory(active, { ...old, ...patch }), active)
  }
})

test('a single day can be mapped while invalid dates are rejected', () => {
  const d = dataset('2024-12-31', [cell(0, 5), cell(0, 8)])
  assert.equal(view(d, initial, span('2025-01-01', 1)).mapped, 8)
  for (const dates of [
    span('2024-12-30', 2),
    span('2025-01-01', 2),
    { start: '2025-01-01', end: '2024-12-31' },
    { start: '', end: '2025-01-01' },
  ])
    assert.throws(() => view(d, initial, dates))
  const feb = dataset('2024-02-29', [cell(0, 2), cell(0, 3)])
  assert.throws(() => view(feb, initial, { start: '2024-02-30', end: '2024-03-01' }))
  assert.throws(() => view(feb, initial, { start: '2024-02-29', end: '2024-02-30' }))
})

test('the prior report uses its own dates for holiday, weather and weekend context', () => {
  const d = dataset(
    '2026-07-03',
    [1, 2, 3, 4, 5, 6].map((n) => cell(0, n)),
  )
  const r = report(d, { ...initial, start: 3, end: 5 })
  const station = { observations: { '2026-07-03': 2 } }
  const prior = context(r.prior, station)
  const current = context(r.current, station)
  assert.deepEqual(prior.dates, span('2026-07-03', 3))
  assert.deepEqual(current.dates, span('2026-07-06', 3))
  assert.deepEqual([prior.holidays.length, prior.rain, prior.weekends], [1, 2, 2])
  assert.deepEqual([current.holidays.length, current.rain, current.weekends], [0, 0, 0])
})

test('focused analysis handles history boundaries, overlapping custom dates and expired links', () => {
  const start = '2024-01-01'
  const d = dataset(
    start,
    Array.from({ length: 400 }, (_, i) => cell(0, i + 1)),
  )
  function inspect(focus, vs) {
    return analysis(d, report(d, { ...initial, start: 370, end: 399, focus, vs }).current)
  }
  const first = inspect(span(start, 1), 'year')
  assert.equal(first.reference, null)
  assert.equal(first.actual.mapped, 1)
  const focus = span('2025-01-01', 14)
  const year = inspect(focus, 'year')
  assert.equal(year.id, 'year')
  assert.deepEqual(dateWindow(year.reference), span(start, 14))
  assert.equal(year.reference.total.total, 105)
  assert.equal(year.actual.cells[0].total, (14 * (367 + 380)) / 2)
  const custom = inspect(focus, '2024-08-09')
  assert.equal(custom.id, 'custom')
  assert.deepEqual(dateWindow(custom.reference), span('2024-08-09', 14))
  for (const vs of ['2024-12-26', '2023-12-31', '2025-01-03']) {
    assert.deepEqual(dateWindow(inspect(focus, vs).reference), span('2024-12-18', 14))
  }
  for (const invalid of [span(start, 367), span('2023-12-31', 2), span('2030-01-01', 7)]) {
    const expired = inspect(invalid, 'previous')
    assert.equal(expired.expired, true)
    assert.deepEqual(expired.dates, span(iso(start, 370), 30))
  }
})

function movements(pairs, filter = {}) {
  const days = [0, 1].map((i) => pairs.flatMap((pair, id) => cell(id, pair[i])))
  const types = pairs.map((_, i) => ['Service ' + i, i < 2 ? 'A' : 'B'])
  const d = dataset('2025-01-05', days, types)
  return findings(report(d, { ...initial, start: 1, end: 1, ...filter }))
}
test('biggest movements use absolute counts within active filters', () => {
  const pairs = [
    [5, 15],
    [30, 12],
    [100, 120],
    [180, 145],
    [4, 99],
    [99, 4],
  ]
  const byGroup = movements(pairs, { group: 'A' })
  assert.equal(byGroup.find((s) => s.tag === 'Biggest rise').service, 'Service 0')
  assert.equal(byGroup.find((s) => s.tag === 'Biggest drop').service, 'Service 1')
  const all = movements(pairs)
  assert.equal(all.find((s) => s.tag === 'Biggest rise').service, 'Service 2')
  assert.equal(all.find((s) => s.tag === 'Biggest drop').service, 'Service 3')
  assert.deepEqual(movements(pairs, { group: 'Missing' }), [])
})

test('movement thresholds include five reports and a three-report difference, excluding tiny changes', () => {
  const qualifies = movements([
    [5, 8],
    [8, 5],
  ])
  assert.equal(qualifies.filter((s) => s.tag.startsWith('Biggest')).length, 2)
  const excluded = movements([
    [4, 80],
    [99, 4],
    [5, 7],
    [9, 7],
    [0, 12],
  ])
  assert.ok(excluded.every((s) => !s.tag.startsWith('Biggest')))
  assert.equal(change(8, 5), '+60.0%')
  assert.equal(change(5, 8), '-37.5%')
  assert.equal(change(1, 0), 'No prior reports')
  assert.equal(change(0, 0), '—')
})

test('annual peaks require two distinct years and both highest-volume days on the same month and day', () => {
  const rows = Array.from({ length: 367 }, () => cell(0, 1))
  rows[0] = [...cell(1, 3), ...cell(1, 4, 1, 0, 2)]
  rows[366] = cell(1, 4, 4, 1)
  const d = dataset('2023-07-04', rows, [signal, noise])
  const f = { ...initial, start: 360, end: 366 }
  const annual = () => findings(report(d, f), d).find((s) => s.tag === 'Annual peaks')
  assert.equal(annual().service, 'Noise')
  assert.deepEqual(annual().focus, span('2024-07-04', 1))
  assert.ok(!findings(report(d, { ...f, service: 'Signal' }), d).some((s) => s.tag === 'Annual peaks'))
  rows[0] = cell(1, 7)
  assert.equal(annual(), undefined)
  rows[0] = cell(1, 8)
  rows[200] = cell(1, 12)
  assert.equal(annual(), undefined)
})

test('month rankings use daily averages, exclude partial months, and require full weather coverage', () => {
  const observations = {}
  const days = Array.from({ length: 62 }, (_, i) => {
    const date = iso('2024-01-31', i)
    observations[date] = 0
    return { date, n: i === 0 || i === 61 ? 999 : i === 30 ? 1 : 2 }
  })
  observations['2024-02-03'] = 'T'
  observations['2024-02-04'] = 0.25
  observations['2024-02-29'] = 0.5
  observations['2024-03-02'] = 7
  observations['2024-03-16'] = null
  const { months, highest, wettest } = historyStats(days, { observations })
  assert.deepEqual(
    months.map((m) => [m.whole, m.count]),
    [
      [false, 1],
      [true, 29],
      [true, 31],
      [false, 1],
    ],
  )
  assert.equal(months[2].n, 61)
  assert.equal(highest.n, 58)
  assert.equal(highest.rate, 2)
  assert.equal(wettest.start, '2024-02-01')
  assert.equal(wettest.rain, 0.75)
  assert.equal(historyStats(days).wettest, undefined)
  assert.equal(historyStats(days.slice(0, 8)).highest, undefined)
  const missingLeapMonthDay = days.slice(1, 30).filter((d) => d.date !== '2024-02-20')
  assert.equal(historyStats(missingLeapMonthDay).highest, undefined)
  const d = dataset(
    days[0].date,
    days.map(({ n }) => cell(0, n)),
  )
  const stories = findings(report(d, { ...initial, service: 'Signal', start: 56, end: 61 }), d)
  assert.deepEqual(stories.find((s) => s.tag === 'Peak month').focus, span('2024-02-01', 29))
})

test('wet and dry means exclude traces and missing readings without dropping service records', () => {
  const s = series('2025-05-01', [10, 11, 12, 13, 14, 15, 16])
  const c = context(s, {
    observations: {
      '2025-05-01': 0,
      '2025-05-02': 'T',
      '2025-05-03': 0.25,
      '2025-05-04': 0.75,
      '2025-05-05': null,
      '2025-05-06': 0,
    },
  })
  assert.deepEqual([c.days.length, c.wet.length, c.dry.length, c.traces, c.missing], [7, 2, 2, 1, 2])
  assert.equal(c.wetAvg, 12.5)
  assert.equal(c.dryAvg, 12.5)
  assert.equal(c.rain, 1)
  assert.equal(c.wettest.date, '2025-05-04')
  assert.equal(c.peak.n, 16)
  const none = context(s)
  assert.deepEqual([none.wetAvg, none.dryAvg, none.missing, none.wettest], [null, null, 7, undefined])
})

test('weekday standardization weights prior means by current weekday counts and needs two weeks', () => {
  const week = [10, 10, 10, 10, 10, 2, 2]
  const prior = context(series('2025-01-06', [...week, ...week, 10, 10]))
  const current = context(series('2025-01-24', Array(16).fill(3)))
  assert.deepEqual([prior.weekends, current.weekends], [4, 5])
  assert.equal(adjustedBase(current, prior), 11 * 10 + 5 * 2)
  const short = context(series('2025-01-01', Array(13).fill(1)))
  assert.equal(adjustedBase(short, prior), null)
  assert.equal(adjustedBase(current, short), null)
  assert.equal(adjustedBase(current, { ...prior, averages: [null, ...week.slice(1)] }), null)
})

test('the federal calendar handles floating holidays, weekend observance and year boundaries', () => {
  const dates = holidays(2026)
  assert.equal(dates['2026-05-25'], 'Memorial Day')
  assert.equal(dates['2026-11-26'], 'Thanksgiving')
  assert.equal(dates['2026-07-03'], 'Independence Day (observed)')
  assert.equal(holidays(2021)['2021-12-31'], 'New Year’s Day (observed)')
  assert.equal(holidays(2022)['2022-12-26'], 'Christmas Day (observed)')
  const crossYear = context(series('2025-12-25', Array(8).fill(1)))
  assert.deepEqual(
    crossYear.holidays.map((d) => d.date),
    ['2025-12-25', '2026-01-01'],
  )
})
