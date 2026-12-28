import assert from 'node:assert/strict'
import test from 'node:test'
import { parse } from 'csv-parse/sync'
import { activeQuote, fuelCsv, fuelEstimate } from '../city/fuel.ts'
import { roadNetwork } from '../city/network.ts'
import { tours } from '../city/tour.ts'

// Four street nodes in a row, 0.001 degrees apart, and a fifth node on an island.
// Each edge specifies its source, destination, road meters and estimated seconds.
const nodes = [
  -106450000, 31800000, -106449000, 31800000, -106448000, 31800000, -106447000, 31800000, -106450000,
  31815000,
]
const graph = {
  source: 'Fixture',
  date: '2026-01-01',
  nodes,
  edges: [
    0,
    1,
    100,
    20,
    1,
    2,
    110,
    15,
    2,
    3,
    105,
    20,
    3,
    2,
    130,
    17,
    2,
    1,
    145,
    13,
    1,
    0,
    120,
    20,
    0,
    3,
    800,
    4, // a faster but longer alternative
  ],
}
const point = (i) => ({ lon: nodes[2 * i] / 1e6, lat: nodes[2 * i + 1] / 1e6 })
const stop = (i, open, id = String(i)) => ({ id, open, ...point(i) })
const ids = (route) => route.visits.map((s) => s.id)

test('directed road legs minimize distance and sum time along the same streets', () => {
  const streets = roadNetwork(graph)
  assert.deepEqual(streets.journey(0, 3), { meters: 315, seconds: 55, path: [0, 1, 2, 3].map(point) })
  assert.deepEqual(streets.journey(3, 0), { meters: 395, seconds: 50, path: [3, 2, 1, 0].map(point) })
  assert.deepEqual(streets.journey(2, 2), { meters: 0, seconds: 0, path: [point(2)] })
  const oneWay = roadNetwork({ ...graph, edges: [0, 1, 100, 20] })
  assert.throws(() => oneWay.journey(1, 0), /disconnected/i)
  assert.equal(oneWay.journey(0, 1).meters, 100)
})

test('snapping examines adjacent spatial bins, preserves stop data and limits offsets', () => {
  const streets = roadNetwork(graph)
  const near = { ...stop(0, 6), lon: -106.4536 }
  assert.deepEqual(streets.snap(near), { ...stop(0, 6), node: 0, offset: 340 })
  assert.equal(streets.snap({ ...near, lon: -106.45371 }), null)
  assert.equal(streets.snap({ ...near, lat: 31.9 }), null)
})

test('successive road lookups agree with an independent all-pairs distance calculation', () => {
  const fixture = { ...graph, edges: [...graph.edges, 0, 2, 205, 51, 3, 1, 234, 14] }
  const streets = roadNetwork(fixture)
  const distances = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => (i === j ? 0 : Infinity)),
  )
  for (let k = 0; k < fixture.edges.length; k += 4) {
    const [source, destination, meters] = fixture.edges.slice(k, k + 3)
    distances[source][destination] = meters
  }
  for (let k = 0; k < 4; k++)
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++)
        distances[i][j] = Math.min(distances[i][j], distances[i][k] + distances[k][j])
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const leg = streets.journey(i, j)
      assert.equal(leg.meters, distances[i][j])
      assert.deepEqual(leg.path[0], point(i))
      assert.deepEqual(leg.path.at(-1), point(j))
    }
})

test('priority starts at the busiest stop, then uses higher counts and nearer ties', () => {
  const raw = [stop(3, 7, 'A'), stop(2, 1, 'B'), stop(1, 7, 'Z'), stop(0, 9, 'S')]
  const original = structuredClone(raw)
  const routes = tours(raw, graph)
  assert.deepEqual(ids(routes.priority), ['S', 'Z', 'A', 'B'])
  // A forced start changes both plans. Equal counts break by distance from the latest stop.
  const custom = tours(raw, graph, 'B')
  assert.deepEqual(ids(custom.priority), ['B', 'S', 'Z', 'A'])
  assert.equal(custom.planned.visits[0].id, 'B')
  assert.deepEqual(raw, original)
})

test('both alternatives use road distances and preserve each stop even when passed en route', () => {
  const routes = tours([stop(0, 12), stop(3, 9), stop(1, 8), stop(2, 3)], graph)
  assert.equal(routes.roadDate, graph.date)
  assert.deepEqual(ids(routes.priority), ['0', '3', '1', '2'])
  assert.deepEqual(ids(routes.planned), ['0', '1', '2', '3'])
  assert.deepEqual(routes.priority.path, [0, 1, 2, 3, 2, 1, 2].map(point))
  assert.deepEqual(
    routes.priority.visits.map((s) => s.end),
    [0, 3, 5, 6],
  )
  assert.deepEqual(
    routes.priority.visits.map((s) => s.meters),
    [0, 315, 275, 110],
  )
  assert.equal(routes.priority.meters, 700)
  assert.equal(routes.priority.seconds, 100)
  assert.equal(routes.planned.meters, 315)
  assert.equal(routes.planned.seconds, 55)
  assert.deepEqual(routes.planned.path, [0, 1, 2, 3].map(point))
})

test('a shorter geometric order is discarded when the directed road legs would cost more', () => {
  const ring = { ...graph, edges: [0, 3, 300, 20, 3, 1, 210, 15, 1, 0, 120, 9] }
  const routes = tours([stop(0, 8), stop(1, 5), stop(3, 7)], ring)
  assert.deepEqual(ids(routes.priority), ['0', '3', '1'])
  assert.equal(routes.priority.meters, 510)
  assert.deepEqual(routes.planned, routes.priority)
})

test('unmatched stops remain identifiable and disconnected streets never become zero-cost legs', () => {
  const far = { ...stop(1, 30, 'far'), lat: 31.9 }
  const routes = tours([far, stop(0, 6), stop(1, 3)], graph)
  assert.deepEqual(routes.excluded, [far])
  assert.deepEqual(ids(routes.planned), ['0', '1'])
  assert.throws(() => tours([far], graph), /No connected stops/)
  assert.throws(() => tours([stop(0, 5), stop(4, 4)], graph), /disconnected/i)
  assert.throws(() => tours([], graph), /No connected stops/)
})

test('outside the El Paso network, the grid plan returns geometric distances only', () => {
  const houston = [0, 1, 2].map((i) => ({
    id: String(i),
    lat: 29.75 + i * 0.001,
    lon: -95.38,
    open: [7, 3, 5][i],
  }))
  const routes = tours(houston)
  assert.equal(routes.roadDate, undefined)
  assert.deepEqual(routes.excluded, [])
  assert.deepEqual(ids(routes.priority), ['0', '2', '1'])
  assert.deepEqual(ids(routes.planned), ['0', '1', '2'])
  assert.ok(Math.abs(routes.priority.meters - 333.585) < 1e-6)
  assert.ok(Math.abs(routes.planned.meters - 222.39) < 1e-6)
  assert.equal(routes.planned.seconds, 0)
  assert.ok(routes.planned.visits.every((v) => v.node === undefined))
})

const quote = {
  date: '2026-01-05',
  price: 2.887,
  area: 'Texas',
  checked: '2026-01-06T19:30:00Z',
  cached: true,
}
const mile = 1609.344

test('fuel price expiry uses the benchmark date even if the cache was recently checked', () => {
  const start = Date.parse(quote.date)
  assert.equal(activeQuote(quote, start - 1), undefined)
  assert.equal(activeQuote(quote, start + 15 * 86400000 - 1), quote)
  assert.equal(activeQuote(quote, start + 15 * 86400000), undefined)
  // JavaScript otherwise normalizes February 30 to March 2.
  assert.equal(activeQuote({ ...quote, date: '2026-02-30' }, Date.parse('2026-03-03')), undefined)
  for (const q of [
    null,
    undefined,
    { ...quote, date: 'invalid' },
    { ...quote, date: '2026-90-35' },
    { ...quote, area: '' },
    { ...quote, price: NaN },
    { ...quote, price: 0 },
  ]) {
    assert.equal(activeQuote(q, start), undefined)
  }
})

test('fuel calculations keep the sign and precision of US gallons and reject unusable inputs', () => {
  for (const mpg of [0, -1, Number.MIN_VALUE, 0.99, Infinity, NaN, 201])
    assert.equal(fuelEstimate(mile, mpg, 2.8), undefined)
  assert.deepEqual(fuelEstimate(mile, 1, 2.8), { gallons: 1, dollars: 2.8 })
  assert.equal(fuelEstimate(NaN, 12, 2.8), undefined)
  for (const price of [0, -3, Infinity, 101, undefined]) {
    assert.deepEqual(fuelEstimate(mile, 20, price), { gallons: 0.05, dollars: undefined })
  }
  assert.deepEqual(fuelEstimate(0, 15, 3), { gallons: 0, dollars: 0 })
  assert.deepEqual(fuelEstimate(-mile, 20, 4), { gallons: -0.05, dollars: -0.2 })
  assert.deepEqual(fuelEstimate(mile, 200, 100), { gallons: 0.005, dollars: 0.5 })
  const tiny = fuelEstimate(0.25, 15, quote.price)
  assert.ok(Math.abs(tiny.gallons - 0.25 / mile / 15) < 1e-15)
  assert.ok(Math.abs(tiny.dollars - (0.25 / mile / 15) * quote.price) < 1e-15)
})

test('CSV exports a single signed fuel delta and preserves blank prices and existing quoted columns', () => {
  const csv = 'City,Plan\r\n"Washington, DC",priority\r\n"Washington, DC",planned\r\n'
  const input = { type: 'gasoline', mpg: 15, price: quote.price, source: 'EIA Texas 2026-01-05' }
  const read = (s) => parse(s, { columns: true })
  const [first, last] = read(fuelCsv(csv, -mile, input))
  assert.equal(first.City, 'Washington, DC')
  assert.equal(first['Fuel type'], '')
  assert.equal(first['Estimated US gallons saved'], '')
  assert.equal(last['Fuel type'], 'gasoline')
  assert.equal(last['Assumed US MPG'], '15')
  assert.equal(last['USD per gallon'], '2.887')
  assert.equal(last['Fuel price source'], input.source)
  assert.equal(last['Estimated US gallons saved'], '-0.06667')
  assert.equal(last['Estimated fuel USD saved'], '-0.1925')
  const unpriced = read(
    fuelCsv(csv, mile, { ...input, type: 'diesel', price: undefined, source: 'No price' }),
  ).at(-1)
  assert.equal(unpriced['USD per gallon'], '')
  assert.equal(unpriced['Estimated US gallons saved'], '0.06667')
  assert.equal(unpriced['Estimated fuel USD saved'], '')
  assert.equal(fuelCsv(csv, mile, { ...input, mpg: 0 }), csv)
})

test('fuel CSV protects source punctuation and leading spreadsheet operators', () => {
  const sourceField = (source) => {
    const csv = fuelCsv('Route\r\n1\r\n', mile, { type: 'diesel', mpg: 12, price: 3.107, source })
    return parse(csv, { columns: true })[0]['Fuel price source']
  }
  const name = 'EIA "Central Atlantic", Washington, DC'
  assert.equal(sourceField(name), name)
  for (const source of ['=1+1', '+1', '-2', '@SUM(A1)', '   =2+2']) {
    assert.equal(sourceField(source), "'" + source)
  }
})
