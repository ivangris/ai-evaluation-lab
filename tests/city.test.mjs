import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { parse } from 'csv-parse/sync'
import { csv, initial, iso, live, loadCity, pct, rangeLabel, report, summarize } from '../city/data.ts'

// Each record is [service index, x, y, closed, open, other]. Two services share
// a cell and two requests for the third service have no published location.
const dataset = {
  city: 'dc',
  start: '2024-12-29',
  types: [
    ['Pothole', 'Streets & sidewalks'],
    ['Curb', 'Streets & sidewalks'],
    ['Noise', 'Noise'],
  ],
  grid: [38.8, -77, 0.01, 0.02],
  count: 23,
  mapped: 20,
  days: [
    [0, 0, 0, 5, 1, 0],
    [1, 1, 1, 1, 2, 1],
    [0, -1, -1, 1, 0, 0, 0, 1, 2, 2, 1, 1, 1, 1, 2, 0, 2, 0, 2, 2, 0, 0, 1, 0],
    [0, 1, 2, 1, 0, 0, 2, -1, -1, 0, 1, 1, 2, 2, 0, 0, 0, 2],
  ],
}
const selected = { ...initial, start: 2, end: 3 }

test('city report respects inclusive dates and the immediately preceding equal-length window', () => {
  const { current, prior } = report(dataset, selected)
  assert.deepEqual(current.days, [
    { total: 8, closed: 3, open: 4, other: 1 },
    { total: 5, closed: 1, open: 1, other: 3 },
  ])
  assert.deepEqual(current.total, { total: 13, closed: 4, open: 5, other: 4 })
  assert.deepEqual(prior.total, { total: 10, closed: 6, open: 3, other: 1 })
  assert.deepEqual(
    prior.days.map((day) => day.total),
    [6, 4],
  )
  assert.equal(current.byType.get(0).total, 6)
  assert.equal(current.byGroup.get('Streets & sidewalks').total, 8)
  assert.equal(current.byGroup.get('Noise').total, 5)
  const single = report(dataset, { ...selected, start: 3 })
  assert.equal(single.current.total.total, 5)
  assert.equal(single.prior.total.total, 8)
})

test('map merges cells across services and days, preserving unlocated requests in the city totals', () => {
  const { cells, mapped, total } = summarize(dataset, selected)
  assert.equal(mapped, 10)
  assert.equal(total.total - mapped, 3)
  assert.deepEqual(
    cells.map((c) => c.total),
    [7, 3],
  )
  assert.deepEqual(
    cells[0].types,
    new Map([
      [0, 5],
      [1, 2],
    ]),
  )
  assert.equal(cells[0].lat, 38.8 + 2 * 0.01)
  assert.equal(cells[0].lon, -77 + 0.02)
  assert.deepEqual(cells[1].types, new Map([[2, 3]]))
})

test('status, service and group filters intersect and preserve zero days', () => {
  const group = { ...selected, group: 'Streets & sidewalks', status: 'open' }
  const { current, prior } = report(dataset, group)
  assert.deepEqual(current.total, { total: 3, closed: 0, open: 3, other: 0 })
  assert.deepEqual(
    current.days.map((day) => day.total),
    [3, 0],
  )
  assert.equal(prior.total.total, 3)
  assert.equal(summarize(dataset, { ...group, service: 'Curb' }).mapped, 2)
  const missing = summarize(dataset, { ...group, service: 'Noise' })
  assert.equal(missing.total.total, 0)
  assert.equal(missing.byType.size, 0)
  assert.equal(missing.cells.length, 0)
  assert.equal(pct(0, 0), '—')
  assert.equal(pct(0, 1), '0.0%')
  for (const status of ['open', 'closed', 'other']) {
    const filtered = summarize(dataset, { ...selected, status })
    assert.equal(filtered.total.total, summarize(dataset, selected).total[status])
    assert.equal(filtered.total[status], filtered.total.total)
  }
})

test('calendar offsets and labels survive leap days, daylight savings and year changes', () => {
  assert.equal(iso('2024-03-01', -1), '2024-02-29')
  assert.equal(iso('2025-03-09', 1), '2025-03-10')
  assert.equal(iso('2025-11-02', 1), '2025-11-03')
  assert.equal(rangeLabel('2024-02-28', 0, 2), 'Feb 28 – Mar 1, 2024')
  assert.equal(rangeLabel(dataset.start, 2, 3), 'Dec 31, 2024 – Jan 1, 2025')
})

test('7, 30 and 90 day reports use disjoint full periods across the 180-day release', () => {
  const days = Array.from({ length: 180 }, (_, i) => [0, 0, 0, i + 1, 0, 0])
  const source = { ...dataset, count: 16290, mapped: 16290, days }
  for (const length of [7, 30, 90]) {
    const { current, prior } = report(source, { ...selected, start: 180 - length, end: 179 })
    assert.equal(current.days.length, length)
    assert.equal(prior.days.length, length)
    assert.equal(current.total.total, (length * (361 - length)) / 2)
    assert.equal(current.total.total - prior.total.total, length ** 2)
    assert.equal(prior.days.at(-1).total + 1, current.days[0].total)
  }
})

test('CSV exports filtered city and day totals by service with mapped counts and no coordinates', () => {
  const current = summarize(dataset, { ...selected, service: 'Pothole' })
  const other = summarize(
    { ...dataset, city: 'elpaso' },
    { ...selected, status: 'other', service: 'Noise' },
  )
  const rows = parse(csv([current, other]))
  assert.deepEqual(
    rows.map((r) => r.slice(9)),
    [
      ['Population 2025', 'Requests per 10000 residents'],
      ['693645', (50000 / 693645).toFixed(6)],
      ['693645', (10000 / 693645).toFixed(6)],
      ['683012', (30000 / 683012).toFixed(6)],
    ],
  )
  assert.deepEqual(
    rows.map((r) => r.slice(0, 9)),
    [
      ['City', 'Date', 'Service group', 'Service type', 'Requests', 'Closed', 'Open', 'Other', 'Mapped'],
      ['Washington, DC', '2024-12-31', 'Streets & sidewalks', 'Pothole', '5', '3', '1', '1', '4'],
      ['Washington, DC', '2025-01-01', 'Streets & sidewalks', 'Pothole', '1', '1', '0', '0', '1'],
      ['El Paso', '2025-01-01', 'Noise', 'Noise', '3', '0', '0', '3', '2'],
    ],
  )
  assert.equal(parse(csv([summarize(dataset, { ...selected, group: 'Missing' })])).length, 1)
})

test('CSV quotes embedded punctuation and neutralizes spreadsheet expressions', () => {
  for (const value of ['=1+1', ' -10', '@SUM(A1)', '\t+1']) {
    const d = { ...dataset, types: [[value, 'Group, "named"'], ...dataset.types.slice(1)] }
    const rows = parse(csv([summarize(d, { ...selected, service: value })]))
    assert.deepEqual(rows[1].slice(2, 4), ['Group, "named"', "'" + value])
  }
})

test('the compressed file must match the city, date, total and window in the manifest', async (t) => {
  const manifest = { start: dataset.start, checked: '2025-07-01T17:00:00Z', totals: { dc: 23 } }
  const valid = { ...dataset, days: [...dataset.days, ...Array.from({ length: 176 }, () => [])] }
  let body = valid
  t.mock.method(globalThis, 'fetch', async () => new Response(gzipSync(JSON.stringify(body))))
  assert.deepEqual(await loadCity('dc', manifest), valid)
  for (const patch of [{ city: 'sf' }, { start: '2024-12-28' }, { count: 22 }, { days: dataset.days }]) {
    body = { ...valid, ...patch }
    await assert.rejects(loadCity('dc', manifest))
  }
})

function mockFeed(t, response) {
  // At this instant it is January 1 in DC but still December 31 in the three western cities.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2025-01-01T05:30:00Z') })
  const requests = []
  const signal = new AbortController().signal
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.signal, signal)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.referrerPolicy, 'no-referrer')
    assert.equal(options.cache, 'no-store')
    requests.push(new URL(url))
    return response()
  })
  return { requests, signal }
}

test('live ArcGIS requests use city-local day boundaries and counts only, including zero', async (t) => {
  const { requests, signal } = mockFeed(t, () => Response.json({ count: 0 }))
  for (const [city, day, next] of [
    ['dc', '2025-01-01', '2025-01-02'],
    ['elpaso', '2024-12-31', '2025-01-01'],
  ]) {
    const result = await live(city, signal)
    assert.deepEqual([result.day, result.period, result.value], [day, 'today', 0])
    const params = requests.at(-1).searchParams
    assert.equal(params.get('returnCountOnly'), 'true')
    assert.ok(params.get('where').includes(">= TIMESTAMP '" + day + " 00:00:00'"))
    assert.ok(params.get('where').includes("< TIMESTAMP '" + next + " 00:00:00'"))
    if (city === 'elpaso') assert.match(params.get('where'), /request_category IN/)
  }
})

test('daily feeds show the actual latest published date, including delayed publication', async (t) => {
  let day = '2024-12-30'
  const { requests, signal } = mockFeed(t, () =>
    Response.json([{ day: day + 'T00:00:00.000', total: '32' }]),
  )
  for (const [city, field, label] of [
    ['austin', 'sr_created_date', 'yesterday'],
    ['sf', 'requested_datetime', 'on Dec 28'],
  ]) {
    const result = await live(city, signal)
    assert.deepEqual([result.day, result.period, result.value], [day, label, 32])
    const params = requests.at(-1).searchParams
    assert.ok(params.get('$select').includes(field))
    assert.equal(params.get('$order'), 'day DESC')
    assert.equal(params.get('$limit'), '1')
    day = '2024-12-28'
  }
})

test('city API failures and invalid counts cannot masquerade as zero requests', async (t) => {
  let response
  const { signal } = mockFeed(t, () => response)
  for (const value of [-1, 1.5, null, Number.MAX_SAFE_INTEGER + 1]) {
    response = Response.json({ count: value })
    await assert.rejects(live('elpaso', signal))
  }
  for (const invalid of [
    new Response(null, { status: 503 }),
    Response.json([]),
    Response.json([{ day: '2024-12-30', total: 'invalid' }]),
  ]) {
    response = invalid
    await assert.rejects(live('sf', signal))
  }
})

test('a daily feed must supply a count and a real, recent publication day', async (t) => {
  let record
  const { signal } = mockFeed(t, () => Response.json([record]))
  for (const total of [null, false, '', '  ', '0.5', '-1']) {
    record = { day: '2024-12-30T00:00:00.000', total }
    await assert.rejects(live('austin', signal), 'Rejected missing or invalid count: ' + total)
  }
  for (const day of ['invalid', '2024-12-25', '2025-01-01']) {
    record = { day: day + 'T00:00:00.000', total: '8' }
    await assert.rejects(live('sf', signal), 'Rejected unexpected reporting day: ' + day)
  }
})
