// Deterministic browser-only OSRM fixture. No live routing service is contacted.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'csv-parse/sync'

let centers = []
const pointKey = (xy) => xy.join(',')
const mile = 1609.344
// The fastest path visits the tail backwards. Forward order has fewer miles.
function cost(i, j) {
  if (i === j) return { duration: 0, distance: 0 }
  const n = centers.length
  return {
    duration: j === (i + n - 1) % n ? 60 : 180,
    distance: (j === (i + 1) % n ? 1 : 2) * mile,
  }
}

export async function respondRoads(route) {
  const url = new URL(route.request().url())
  const match = url.pathname.match(/^\/routed-car\/(table|route)\/v1\/driving\/([^/]+)$/)
  assert.ok(match)
  const xy = match[2].split(';').map((pair) => pair.split(',').map(Number))
  assert.ok(xy.length >= 2 && xy.length <= 8)
  assert.ok(xy.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat)))
  assert.equal(url.searchParams.get('radiuses'), xy.map(() => '350').join(';'))
  if (match[1] === 'table') centers = xy.map(pointKey)
  const order = xy.map((p) => centers.indexOf(pointKey(p)))
  assert.ok(!order.includes(-1) && new Set(order).size === centers.length)
  const points = xy.map((location, i) => ({
    location,
    distance: 0,
    name: 'Fixture Road ' + (order[i] + 1),
  }))
  const reply = (data) =>
    route.fulfill({ json: { code: 'Ok', ...data }, headers: { 'Access-Control-Allow-Origin': '*' } })
  if (match[1] === 'table') {
    const matrix = (field) => order.map((i) => order.map((j) => cost(i, j)[field]))
    return reply({
      sources: points,
      destinations: points,
      durations: matrix('duration'),
      distances: matrix('distance'),
    })
  }
  assert.equal(url.searchParams.get('geometries'), 'geojson')
  const legs = order.slice(1).map((j, k) => cost(order[k], j))
  const coordinates = [xy[0]]
  for (const [i, [lon, lat]] of xy.slice(1).entries()) {
    coordinates.push([(xy[i][0] + lon) / 2 + 0.0004, (xy[i][1] + lat) / 2], [lon, lat])
  }
  return reply({
    waypoints: points,
    routes: [
      {
        distance: legs.reduce((n, x) => n + x.distance, 0),
        duration: legs.reduce((n, x) => n + x.duration, 0),
        geometry: { type: 'LineString', coordinates },
        legs,
      },
    ],
  })
}

export async function testRoads(page) {
  const viewport = page.viewportSize()
  const panel = page.locator('.visit-plan')
  const markers = panel.locator('.visit-map button')
  const ids = () =>
    markers.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label').split('cell ')[1]))
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const line = panel.locator('polyline.drive-path')
  await markers.first().waitFor()
  // The largest backlog can be a single square after a data refresh.
  // A comparison needs at least two possible orders after the fixed start.
  if ((await markers.count()) < 3) {
    const areas = panel.getByLabel('Work area')
    const options = await areas.locator('option').count()
    for (let i = 1; i < options && (await markers.count()) < 3; i++) {
      await areas.selectOption(String(i))
      await markers.first().waitFor()
    }
  }
  const grid = await ids()
  const n = grid.length
  assert.ok(n >= 3, 'The selected work area needs at least three stops')
  const reverse = [grid[0], ...grid.slice(1).reverse()]
  const metrics = panel.locator('.drive-metrics button')
  async function checkMap(expected) {
    await line.waitFor()
    assert.equal((await line.getAttribute('points')).split(' ').length, 2 * n - 1)
    assert.deepEqual(await ids(), expected)
    assert.equal(await panel.locator('.drive-state').count(), 0)
  }
  try {
    await button('Compare driving routes').click()
    await checkMap(reverse)
    assert.equal(await metrics.last().getAttribute('aria-pressed'), 'true')
    assert.match(await metrics.first().innerText(), new RegExp((n - 1) * 3 + ' min'))
    assert.match(await metrics.last().innerText(), new RegExp(n - 1 + ' min'))
    assert.equal(await panel.locator('.visit-list > button').count(), n)
    await metrics.first().click()
    await checkMap(grid)
    await panel.getByLabel('Compare with').selectOption('volume')
    await panel.getByLabel('Optimize for').selectOption('distance')
    await checkMap(grid)
    assert.equal(await metrics.last().getAttribute('aria-pressed'), 'true')
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 850 })
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      await checkMap(grid)
      const actual = await page.evaluate(() => document.documentElement.scrollWidth)
      assert.ok(actual <= width, 'Road planner width ' + actual + ' exceeds ' + width)
    }
    const download = page.waitForEvent('download')
    await button('Export driving CSV').click()
    const csv = await download
    assert.match(csv.suggestedFilename(), /-driving\.csv$/)
    const rows = parse(readFileSync(await csv.path()), { columns: true, bom: true })
    assert.equal(rows.length, 2 * n)
    assert.ok(
      rows.every(
        (r) =>
          r['Benchmark order'].startsWith('Most open reports first') &&
          r['Optimization objective'].startsWith('Least distance') &&
          r['Network source and date'].includes('OSRM'),
      ),
    )
    const baseline = rows.slice(0, n)
    const optimized = rows.slice(n)
    assert.ok(baseline.every((r) => r.Plan === 'baseline'))
    assert.ok(optimized.every((r) => r.Plan === 'optimized'))
    assert.equal(baseline[0]['500 m grid'], optimized[0]['500 m grid'])
    assert.deepEqual(
      optimized.map((r) => r['500 m grid']),
      grid.map((id) => 'Cell ' + id),
    )
    const counts = baseline.slice(1).map((r) => Number(r['Reports marked open']))
    assert.deepEqual(
      counts,
      [...counts].sort((a, b) => b - a),
    )
    assert.equal(Number(optimized.at(-1)['Estimated route miles']), n - 1)
    assert.equal(Number(optimized.at(-1)['Estimated route seconds']), 180 * (n - 1))
    assert.equal(
      Number(optimized.at(-1)['Estimated miles saved vs benchmark']),
      Number(baseline.at(-1)['Estimated route miles']) - (n - 1),
    )
    await button('Back to grid').click()
    await button('Export visits CSV').waitFor()
    assert.equal(await line.count(), 0)
  } finally {
    await page.setViewportSize(viewport)
  }
}
