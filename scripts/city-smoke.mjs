// Exercise the deployed bundle at a project subpath. Nothing leaves the browser.
import { respondRoads, testRoads } from './road-smoke.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { parse } from 'csv-parse/sync'

const site = 'https://pages.example/ai-evaluation-lab/'
const root = 'output/city/'
const manifest = JSON.parse(readFileSync(root + 'data/manifest.json'))
const failures = []
const feeds = new Set()
const hosts = {
  'maps2.dcgis.dc.gov': 'dc',
  'gis.elpasotexas.gov': 'elpaso',
  'data.austintexas.gov': 'austin',
  'data.sf.gov': 'sf',
}
const dates = (offset) =>
  new Date(Date.parse(manifest.end) + offset * 86400000).toISOString().slice(0, 10)
// Keep the mocked API current even when exercising a week-old release snapshot.
const browserDay = dates(8)
const latestFeedDay = dates(7)
let dailyFeedAvailable = true
const button = (target, name) => target.getByRole('button', { name, exact: typeof name === 'string' })
const control = (target, name) => target.getByRole('combobox', { name, exact: true })

async function respond(route) {
  const request = route.request()
  const url = new URL(request.url())
  if (request.method() === 'GET' && url.href.startsWith(site)) {
    const path = url.pathname.slice(new URL(site).pathname.length) || 'index.html'
    if (/^[\w./-]+$/.test(path) && !path.includes('..')) return route.fulfill({ path: root + path })
  }
  if (url.href.startsWith('https://routing.openstreetmap.de/routed-car/')) return respondRoads(route)
  const city = hosts[url.hostname]
  if (city && request.method() === 'GET' && url.protocol === 'https:') {
    feeds.add(city)
    const arc = city === 'dc' || city === 'elpaso'
    const latest = [{ day: latestFeedDay + 'T00:00:00.000', total: '246' }]
    const json = arc ? { count: 157 } : dailyFeedAvailable ? latest : []
    return route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } })
  }
  failures.push('Unexpected request: ' + url.origin + url.pathname)
  return route.abort()
}

// Tally the published daily records directly, independent of the UI selectors.
function tally(city, days) {
  const source = JSON.parse(gunzipSync(readFileSync(root + 'data/' + city + '.bin')))
  let total = 0
  let mapped = 0
  const closed = new Map()
  for (const rows of source.days.slice(-days)) {
    for (let k = 0; k < rows.length; k += 6) {
      const n = rows[k + 3] + rows[k + 4] + rows[k + 5]
      total += n
      if (rows[k + 1] !== -1) mapped += n
      const type = source.types[rows[k]]
      closed.set(type, (closed.get(type) || 0) + rows[k + 3])
    }
  }
  const [[service, group], volume] = [...closed].sort((a, b) => b[1] - a[1])[0]
  return { total, mapped, service, group, volume }
}

async function navigate(page, name) {
  const tab = page.getByRole('navigation').getByRole('link', { name, exact: true })
  await tab.click()
  await page.getByRole('navigation').locator('[aria-current="page"]').filter({ hasText: name }).waitFor()
  await page.locator('footer').waitFor()
  await page.locator('.map-note').first().waitFor({ state: 'hidden' })
}

async function overview(page) {
  await page.goto(site)
  const rootElement = page.locator('html')
  assert.equal(await rootElement.getAttribute('data-theme'), 'dark')
  const today = button(page, 'Today · 157 citywide')
  await today.waitFor()
  await button(page, 'Switch to light mode').click()
  assert.equal(await rootElement.getAttribute('data-theme'), 'light')
  await page.reload()
  await today.waitFor()
  assert.equal(await rootElement.getAttribute('data-theme'), 'light')
  await button(page, 'Switch to dark mode').click()
  assert.equal(await rootElement.getAttribute('data-theme'), 'dark')
  const activity = page.getByRole('dialog', { name: 'Citywide reports' })
  await today.click()
  await activity.getByText('157 reports so far').waitFor()
  const formatDate = (day) =>
    new Date(day).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    })
  assert.ok((await activity.locator('.feed-count').innerText()).includes(formatDate(browserDay)))
  assert.ok((await activity.locator('.feed-dates').innerText()).includes(formatDate(manifest.end)))
  await activity.getByText(/Today’s count is separate/).waitFor()
  assert.equal(
    await activity.locator('.feed-dates b').innerText(),
    (await page.locator('.toolbar > div:first-child > p').innerText()).split('·').at(-1).trim(),
  )
  assert.equal(await page.getByRole('dialog', { name: 'Data sources' }).count(), 0)
  await button(activity, 'Close').click()
  await button(page, 'City, El Paso').click()
  await button(page, /^Washington, DC/).click()
  await page.getByRole('region', { name: 'Washington, DC request map' }).waitFor()
  await button(page, 'Today · 157 citywide').waitFor()
  await button(page, 'City, Washington, DC').click()
  await button(page, /^El Paso/).click()
  await button(page, 'City, El Paso').waitFor()
  const requests = page.locator('.kpi strong').first()
  assert.equal(await requests.innerText(), tally('elpaso', 30).total.toLocaleString('en-US'))
  const volume = page.getByRole('slider', { name: 'Request volume by date' })
  await control(page, 'Time interval').selectOption('Weekly')
  assert.equal(await volume.getAttribute('aria-valuemax'), '4')
  await control(page, 'Time interval').selectOption('Daily')
  await volume.press('Escape')
  await volume.press('ArrowRight')
  await volume.press('ArrowRight')
  assert.equal(await volume.getAttribute('aria-valuenow'), '1')
  await volume.press('Escape')
  await button(page, 'Last 30 days').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('From').fill(manifest.end)
  assert.ok(await button(dialog, 'Apply dates').isDisabled())
  await button(dialog, '14 days').click()
  assert.equal(await dialog.getByLabel('From').inputValue(), dates(-13))
  assert.equal(await dialog.getByLabel('Through').inputValue(), manifest.end)
  await button(dialog, 'Apply dates').click()
  await button(page, 'Last 14 days').waitFor()
  const expected = tally('elpaso', 14)
  assert.equal(await requests.innerText(), expected.total.toLocaleString('en-US'))
  await button(page, 'Filters').click()
  await control(dialog, 'Service group').selectOption(expected.group)
  await control(dialog, 'Service type').selectOption(expected.service)
  await control(dialog, 'Status').selectOption('closed')
  await button(dialog, 'Apply filters').click()
  await button(page, 'Filters (3)').waitFor()
  await page.getByText('Daily average', { exact: true }).waitFor()
  assert.equal(await page.getByText('Closure rate', { exact: true }).count(), 0)
  const query = new URL(page.url()).searchParams
  assert.equal(query.get('city'), 'elpaso')
  assert.equal(query.get('service'), expected.service)
  assert.equal(query.get('status'), 'closed')
  await page.reload()
  await button(page, 'City, El Paso').waitFor()
  await button(page, 'Filters (3)').waitFor()
  assert.equal(await requests.innerText(), expected.volume.toLocaleString('en-US'))
  await button(page, 'Clear all').click()
  assert.equal(await requests.innerText(), expected.total.toLocaleString('en-US'))
  await button(page, 'Data sources').click()
  await dialog.getByRole('link', { name: 'El Paso' }).waitFor()
  await dialog.getByText('Shared 180-day snapshot').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
}

async function inspectMap(page) {
  await navigate(page, 'Map explorer')
  const canvas = page.getByRole('region', { name: 'El Paso request map' }).locator('canvas')
  await canvas.waitFor()
  const layer = control(page, 'Map layer')
  assert.equal(await layer.inputValue(), 'Heatmap')
  const before = await canvas.evaluate((el) => el.toDataURL())
  await layer.selectOption('Clusters')
  await page.getByText('Requests per cluster').waitFor()
  await page.waitForFunction(
    (initial) => document.querySelector('.atlas canvas').toDataURL() !== initial,
    before,
  )
  await button(page, 'Zoom in').click()
  await button(page, 'Recenter map').click()
  await layer.selectOption('Heatmap')
  await page.getByPlaceholder('Search services').fill('nonexistent-smoke-service')
  await page.getByText('No matching services').waitFor()
  await button(page, 'Clear search').click()
  await page.locator('button.service').first().waitFor()
}

async function compare(page) {
  await navigate(page, 'Compare cities')
  await button(page, 'Comparison city, Washington, DC').click()
  await button(page, /^Austin/).click()
  await button(page, 'Comparison city, Austin').waitFor()
  await button(page, 'Swap cities').click()
  await button(page, 'City, Austin').waitFor()
  await button(page, 'Comparison city, El Paso').waitFor()
  await control(page, 'Chart scale').selectOption('Share')
  assert.match(await page.getByRole('slider').getAttribute('aria-valuetext'), /%/)
  const pending = page.waitForEvent('download')
  await button(page, 'Export CSV').click()
  const download = await pending
  assert.equal(
    download.suggestedFilename(),
    '311-austin-elpaso-' + dates(-13) + '-' + manifest.end + '.csv',
  )
  const rows = parse(readFileSync(await download.path()), { columns: true, bom: true })
  assert.deepEqual(new Set(rows.map((row) => row.City)), new Set(['Austin', 'El Paso']))
  for (const [id, city] of [
    ['austin', 'Austin'],
    ['elpaso', 'El Paso'],
  ]) {
    const source = tally(id, 14)
    const data = rows.filter((row) => row.City === city)
    assert.equal(new Set(data.map((row) => row.Date)).size, 14)
    assert.equal(
      data.reduce((n, row) => n + Number(row.Requests), 0),
      source.total,
    )
    assert.equal(
      data.reduce((n, row) => n + Number(row.Mapped), 0),
      source.mapped,
    )
    assert.equal(
      await page.locator('.city-stat').filter({ hasText: city }).locator('strong').first().innerText(),
      source.total.toLocaleString('en-US'),
    )
  }
  await navigate(page, 'Overview')
  await button(page, 'Yesterday · 246 citywide').waitFor()
  await button(page, 'City, Austin').click()
  await button(page, /^San Francisco/).click()
  await page.getByRole('region', { name: 'San Francisco request map' }).waitFor()
  await button(page, 'Yesterday · 246 citywide').waitFor()
}

async function directLink(page) {
  await page.goto(site + '?city=sf&against=elpaso&days=7&ago=3#compare')
  await button(page, 'City, San Francisco').waitFor()
  await button(page, 'Comparison city, El Paso').waitFor()
  await button(page, 'Custom dates').click()
  const dialog = page.getByRole('dialog')
  assert.equal(await dialog.getByLabel('From').inputValue(), dates(-9))
  assert.equal(await dialog.getByLabel('Through').inputValue(), dates(-3))
  await button(dialog, 'Cancel').click()
  dailyFeedAvailable = false
  await navigate(page, 'Overview')
  await button(page, 'Feed unavailable').click()
  await page.getByText('Citywide count temporarily unavailable.').waitFor()
  dailyFeedAvailable = true
  await button(page, 'Refresh count').click()
  await page.getByText('246 reports', { exact: true }).first().waitFor()
  await page.keyboard.press('Escape')
  await button(page, 'Yesterday · 246 citywide').waitFor()
  await page.locator('footer').waitFor()
}

// Read each file's own service index. Compute map coverage and comparison counts
// independently so that the suite follows the rolling window across releases.
function history() {
  const days = []
  for (const dir of ['context', 'data']) {
    const file = JSON.parse(gunzipSync(readFileSync(root + dir + '/elpaso.bin')))
    for (const [i, rows] of file.days.entries()) {
      const date = new Date(Date.parse(file.start) + i * 86400000).toISOString().slice(0, 10)
      const reports = []
      for (let j = 0; j < rows.length; j += 6) {
        reports.push([file.types[rows[j]][0], rows[j + 1] >= 0, rows[j + 3] + rows[j + 4] + rows[j + 5]])
      }
      days.push({ date, reports })
    }
  }
  return days
}

function totals(days, service = '') {
  const byType = new Map()
  let n = 0,
    mapped = 0
  for (const { reports } of days)
    for (const [name, located, volume] of reports) {
      if (service && name !== service) continue
      n += volume
      if (located) mapped += volume
      byType.set(name, (byType.get(name) || 0) + volume)
    }
  return { n, mapped, byType }
}

async function insights(page) {
  const data = history()
  const latest = data.slice(-30),
    previous = data.slice(-60, -30)
  const base = totals(previous).byType
  const selected = totals(latest).byType
  const rising = [...selected].filter(([name, n]) => base.get(name) >= 5 && n - base.get(name) >= 3)
  const number = (n) => n.toLocaleString('en-US')
  const search = () => new URL(page.url()).searchParams
  const checkVolume = async (expected) => {
    const label = number(expected.n) + (expected.n === 1 ? ' report' : ' reports')
    await page.locator('.summary-data').getByText(label, { exact: true }).waitFor()
  }
  const checkMap = async (expected) => {
    const text = number(expected.mapped) + ' of ' + number(expected.n) + ' mapped'
    await page.getByText(text, { exact: true }).waitFor()
    await page.locator('.map-note').filter({ hasText: 'Loading' }).waitFor({ state: 'hidden' })
  }
  await page.goto(site)
  const highlights = page.getByRole('region', { name: 'City highlights' })
  await highlights.waitFor()
  let service = ''
  if (rising.length) {
    const story = button(highlights, /Biggest rise/)
    service = await story.locator('strong').textContent()
    assert.equal(
      selected.get(service) - base.get(service),
      Math.max(...rising.map(([name, n]) => n - base.get(name))),
    )
    await story.click()
    await page.locator('.insight-page').waitFor()
    assert.equal(search().get('service'), service)
    await page.goBack()
    await highlights.waitFor()
    assert.equal(search().has('service'), false)
    await page.goForward()
  } else {
    // A new reporting window may have no qualifying rises.
    await navigate(page, 'Insights')
  }
  await page.locator('.insight-page').waitFor()
  assert.equal(await control(page, 'Insight service').inputValue(), service)
  const now = totals(latest, service),
    prior = totals(previous, service)
  await checkVolume(now)
  await checkMap(now)
  const periods = page.locator('.map-window button')
  await periods.nth(1).click()
  assert.equal(await periods.nth(1).getAttribute('aria-pressed'), 'true')
  await checkMap(prior)
  await periods.first().click()
  await checkMap(now)
  if (now.mapped) {
    await button(page, /Busiest 500 m cell/).click()
    await button(page, 'Close location').click()
    await button(page, 'Recenter map').click()
  }
  const comparison = control(page, 'Compare with')
  await comparison.selectOption('weekdays')
  assert.equal(search().get('vs'), 'weekdays')
  await periods.nth(1).click()
  await checkMap(totals(data.slice(-65, -35), service))
  await page.locator('.bars button').first().waitFor()
  await comparison.selectOption('year')
  assert.equal(search().get('vs'), 'year')
  const before = new Date(latest[0].date)
  before.setUTCFullYear(before.getUTCFullYear() - 1)
  if (before.getUTCMonth() !== new Date(latest[0].date).getUTCMonth()) before.setUTCDate(0)
  const year = data.findIndex(({ date }) => date === before.toISOString().slice(0, 10))
  assert.ok(year >= 0)
  await periods.nth(1).click()
  await checkMap(totals(data.slice(year, year + 30), service))
  await comparison.selectOption('custom')
  const start = page.getByLabel('Comparison start')
  await start.fill(manifest.end)
  assert.ok(await button(page, 'Apply').isDisabled())
  await start.fill(dates(-90))
  await button(page, 'Apply').click()
  assert.equal(search().get('vs'), dates(-90))
  await periods.nth(1).click()
  await checkMap(totals(data.slice(-91, -61), service))

  await button(page, 'Last 30 days').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, '14 days').click()
  await button(dialog, 'Apply dates').click()
  await checkVolume(totals(data.slice(-14), service))
  await control(page, 'Insight service').selectOption('')
  await checkVolume(totals(data.slice(-14)))
  const station = JSON.parse(readFileSync(root + 'context/weather.json')).cities.elpaso
  await page.locator('.evidence > summary').click()
  const stationLink = page.locator('.evidence').getByRole('link', { name: station.name })
  await stationLink.waitFor()
  assert.equal(await stationLink.getAttribute('href'), station.url)
  const table = page.locator('.evidence table')
  const weekends = table.getByRole('row', { name: /Weekend days/ })
  assert.equal(await weekends.getByRole('cell').nth(1).innerText(), '4')
  const obs = data.slice(-14).map(({ date }) => station.observations[date])
  const inches = obs.reduce((total, v) => total + (typeof v === 'number' ? v : 0), 0)
  const rainfall = obs.some((v) => v == null)
    ? 'Incomplete'
    : !inches && obs.includes('T')
      ? 'Trace'
      : inches.toFixed(2) + ' in'
  const rain = table.getByRole('row', { name: /Precipitation/ })
  assert.equal(await rain.getByRole('cell').nth(1).innerText(), rainfall)
  const event = page.locator('.timeline article').first()
  const eventLink = event.getByRole('link')
  await eventLink.waitFor()
  const url = await eventLink.getAttribute('href')
  const item = JSON.parse(readFileSync(root + 'context/events.json')).find(
    (e) => e.city === 'elpaso' && e.url === url,
  )
  assert.ok(item && url.startsWith('https://'))
  await event.getByRole('button').first().click()
  await checkVolume(totals(data.filter(({ date }) => date >= item.start && date <= item.end)))
  await button(page, 'Back to 14 days').click()
  await button(page, 'Precipitation').click()
  await page.locator('.bars.rain').waitFor()
  const first = data[0].date.slice(0, 7)
  const month = data.filter(({ date }) => date.startsWith(first))
  await page.locator('.bars button').first().click()
  await checkVolume(totals(month))
  assert.equal(search().get('on'), month[0].date)
  assert.equal(search().get('until'), month.at(-1).date)
  await checkMap(totals(month))
  await button(page, 'Requests / day').click()
  const peak = data
    .map((day) => ({ date: day.date, ...totals([day]) }))
    .sort((a, b) => b.n - a.n || b.date.localeCompare(a.date))[0]
  await page.locator('.peak-row').first().click()
  await page.getByRole('heading', { name: 'Daily comparison' }).waitFor()
  assert.equal(search().get('on'), peak.date)
  await checkVolume(peak)
  await checkMap(peak)
  await page
    .locator('.weather-day')
    .getByText(/Previous three days/)
    .first()
    .waitFor()
  const pending = page.waitForEvent('download')
  await button(page, 'Export CSV').click()
  const download = await pending
  const records = parse(readFileSync(await download.path()), { columns: true, bom: true })
  assert.deepEqual(new Set(records.map((row) => row.Date)), new Set([peak.date]))
  assert.equal(
    records.reduce((n, row) => n + Number(row.Requests), 0),
    peak.n,
  )
  const link = page.url()
  await page.reload()
  await checkVolume(peak)
  assert.equal(page.url(), link)
  await page.getByRole('heading', { name: 'Daily comparison' }).waitFor()
  await button(page, 'Back to 14 days').click()
  assert.equal(search().has('on'), false)
  await checkVolume(totals(data.slice(-14)))
  // The policy date belongs to the historical series, beyond Overview's recent range.
  await control(page, 'Insight service').selectOption('Noise Complaint')
  const policy = page
    .locator('.timeline article')
    .filter({ hasText: 'Texas changed restaurant sound permits' })
  if (!(await policy.count())) await page.locator('.show-events').click()
  await policy.locator('.policy-shift').click()
  const on = data.findIndex((day) => day.date === '2025-09-01')
  assert.ok(on >= 28)
  await checkVolume(totals(data.slice(on, on + 28), 'Noise Complaint'))
  await periods.nth(1).click()
  await checkMap(totals(data.slice(on - 28, on), 'Noise Complaint'))
  await button(page, 'Custom dates').click()
  const fields = dialog.locator('input[type=date]')
  assert.equal(await fields.first().inputValue(), data[on].date)
  await fields.last().fill(data[on].date)
  await button(dialog, 'Apply dates').click()
  await checkVolume(totals([data[on]], 'Noise Complaint'))
  await control(page, 'Insight service').selectOption('Overgrown Grass/Weeds/Trash')
  await checkVolume(totals([data[on]], 'Overgrown Grass/Weeds/Trash'))
  await page.goto(site)
  await highlights.waitFor()
}

async function coverage(page) {
  await page.goto(site + '?city=elpaso&district=8#districts')
  const boundaries = page.locator('.area-boundary')
  await boundaries.first().waitFor()
  assert.equal(await boundaries.count(), 8)
  const marker = page.locator('.district-number').filter({ hasText: /^7$/ })
  await marker.click()
  await page.getByRole('heading', { name: 'District 7', exact: true }).waitFor()
  await button(page, 'Select District 8').click()
  const source = JSON.parse(gunzipSync(readFileSync(root + 'data/elpaso.bin')))
  const nums = Array(9).fill(0)
  for (let i = 150; i < 180; i++) {
    const day = source.days[i]
    for (let j = 0; j < day.length; j += 6)
      nums[source.districts[i][j / 6]] += day[j + 3] + day[j + 4] + day[j + 5]
  }
  assert.equal(
    await page.locator('.area-metrics strong').first().innerText(),
    nums[8].toLocaleString('en-US'),
  )
  assert.equal(
    await page.locator('.area-metrics strong').last().innerText(),
    nums
      .slice(1, 8)
      .reduce((a, b) => a + b, 0)
      .toLocaleString('en-US'),
  )
  await page.locator('button.area-line').first().click()
  assert.ok(new URL(page.url()).searchParams.get('service'))
  await button(page, 'Local requests').click()
  await control(page, 'Map layer').waitFor()
  await button(page, 'Clear all').click()
  await button(page, 'Districts').click()
  await button(page, /^2026( YTD)?$/).click()
  assert.equal(new URL(page.url()).searchParams.get('on'), '2026-01-01')
  const pending = page.waitForEvent('download')
  await button(page, 'Export CSV').click()
  const rows = parse(readFileSync(await (await pending).path()), { columns: true, bom: true })
  assert.deepEqual(new Set(rows.map((r) => r.Area)), new Set(['District 8', 'Other 7 districts']))
  await navigate(page, 'Compare cities')
  await button(page, 'Comparison city, Washington, DC').click()
  await button(page, /^Houston/).click()
  await button(page, 'Per 10,000 residents').click()
  assert.equal(await page.locator('.time-compare').count(), 0)
  await page.getByRole('heading', { name: 'Requests per 10k' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('unit'), 'per10k')
  const last = manifest.end > '2026-12-31' ? '2026-12-31' : manifest.end
  const total = (id) =>
    ['context', 'data'].reduce((acc, dir) => {
      const d = JSON.parse(gunzipSync(readFileSync(root + dir + '/' + id + '.bin')))
      d.days.forEach((row, k) => {
        const stamp = new Date(Date.parse(d.start) + k * 86400000).toISOString().slice(0, 10)
        if (stamp < '2026-01-01' || stamp > last) return
        for (let n = 0; n < row.length; n += 6) acc += row[n + 3] + row[n + 4] + row[n + 5]
      })
      return acc
    }, 0)
  const volumes = page.locator('.city-stat')
  const ep = total('elpaso'),
    hou = total('houston')
  for (const [i, expected] of [(ep * 10000) / 683012, (hou * 10000) / 2397315].entries()) {
    const v = await volumes.nth(i).locator('strong').first().innerText()
    assert.equal(Number(v.replaceAll(',', '')), Number(expected.toFixed(2)))
  }
  await button(page, 'Count').click()
  assert.equal(await volumes.last().locator('strong').first().innerText(), hou.toLocaleString('en-US'))
  await button(page, 'Swap cities').click()
  await navigate(page, 'Insights')
  await page
    .locator('.summary-data')
    .getByText(hou.toLocaleString('en-US') + ' reports', { exact: true })
    .waitFor()
  await page.locator('.evidence > summary').click()
  await page
    .locator('.evidence')
    .getByRole('link', { name: /Hobby Airport/ })
    .waitFor()
  await page.goto(site)
  await page.locator('footer').waitFor()
}

async function deepDive(page) {
  const params = () => new URL(page.url()).searchParams
  const heading = (name) => page.getByRole('heading', { name, exact: true })
  await page.goto(site + '?city=elpaso#map')
  await control(page, 'Map layer').selectOption('Hotspots')
  await control(page, 'Hotspot history').selectOption('2026')
  await control(page, 'Hotspot service').selectOption('Noise Complaint')
  await control(page, 'Hotspot district').selectOption('5')
  await control(page, 'Minimum active months').selectOption('6')
  await control(page, 'Rank locations').selectOption('total')
  await page.locator('button.hot-row').first().click()
  const cell = params().get('cell')
  assert.ok(cell)
  const bars = page.locator('.hot-bars button')
  await bars.nth(5).click()
  assert.equal(params().get('month'), '2026-06')
  await button(page, 'Next month').click()
  assert.equal(params().get('month'), '2026-07')
  await button(page, 'Previous month').click()
  const url = page.url()
  await page.reload()
  await page
    .locator('.spot-meta')
    .filter({ hasText: 'Cell ' + cell + ' ' })
    .waitFor()
  assert.equal(await bars.nth(5).getAttribute('aria-pressed'), 'true')
  assert.equal(page.url(), url)
  await button(page, 'Zoom to cell').click()
  await button(page, 'Recenter map').click()
  const pending = page.waitForEvent('download')
  await button(page, 'Export CSV').click()
  const rows = parse(readFileSync(await (await pending).path()), { columns: true, bom: true })
  const selected = rows.filter((r) => r['Selected cell'] === 'true')
  assert.equal(selected.length, 12)
  const daily = await page
    .locator('.day-counts>div a')
    .evaluateAll((nodes) => nodes.map((n) => Number(n.ariaLabel.split(' · ').pop().split(' ')[0])))
  assert.equal(daily.length, 30)
  assert.equal(
    daily.reduce((a, b) => a + b),
    Number(selected[5]['Monthly reports']),
  )
  assert.equal(selected[5]['Grid cell'], cell)
  assert.equal(selected[5]['District filter'], '5')
  await button(page, 'Play timeline').click()
  await page.waitForFunction(() => location.search.includes('month=2026-07'))
  await button(page, 'Pause timeline').click()
  await bars.nth(5).click()
  await page.locator('.day-counts>div a').nth(14).click()
  await heading('District 5').waitFor()
  assert.equal(params().get('on'), '2026-06-15')
  await button(page, 'Closed share').click()
  assert.equal(await page.locator('.eq-item').count(), 8)
  await button(page, /Show District 2 on map/).click()
  await heading('District 2').waitFor()
  await button(page, 'Per 10,000').click()
  await page.getByRole('link', { name: 'District hotspots' }).click()
  await control(page, 'Hotspot district').waitFor()
  assert.equal(params().get('zone'), '2')
  await page.goto(site + '?city=elpaso&on=2026-01-01&until=2026-12-01#insights')
  await page.locator('.summary-data').waitFor()
  assert.equal(await page.locator('#timing,#weather-lag').count(), 0)
  assert.equal(await page.locator('.pick-service optgroup:first-of-type option').count(), 5)
  const types = control(page, 'Insight service')
  await types.selectOption('Traffic Signal')
  assert.equal(await button(page, 'After rain').count(), 0)
  await types.selectOption('Pothole')
  await button(page.locator('.view-toggle'), 'After rain').click()
  const threshold = control(page, 'Minimum daily precipitation')
  await threshold.selectOption('0.25')
  await threshold.selectOption('0.1')
  const rainDate = page.getByLabel('Rain scenario date')
  await rainDate.fill(dates(28))
  assert.equal(await rainDate.inputValue(), dates(28))
  assert.equal(await page.locator('.lag-date').count(), 4)
  await page.locator('.lag-day[data-lag="2"]').waitFor()
  await page.locator('details.lag-list > summary').click()
  const eventDates = await page
    .locator('.lag-event')
    .evaluateAll((nodes) => nodes.map((n) => n.dataset.date))
  assert.deepEqual(eventDates, [...eventDates].sort())
  await page.locator('details.lag-event').first().locator('summary').click()
  await page.locator('button.lag-map[data-lag="2"]').first().click()
  await heading('Daily comparison').waitFor()
  assert.equal(params().get('service'), 'Pothole')
  assert.match(params().get('vs'), /^\d{4}-\d\d-\d\d$/)
  for (const id of ['austin', 'dc', 'sf', 'houston']) {
    await page.goto(site + '?city=' + id + '#hotspots')
    await page.locator('.spot-detail').waitFor()
    await button(page, 'Play timeline').waitFor()
    await navigate(page, 'Insights')
    await heading('Time to close').waitFor()
    await page.locator('#timing summary').click()
    await page.locator('.time-figures').waitFor()
    assert.equal(await page.locator('#weather-lag').count(), 0)
  }
  await page.goto(site)
  await page.locator('footer').waitFor()
}

// Keep all synthetic outcomes in this browser test. Public accuracy never uses a replay.
async function checkForecastResults(page) {
  const url = site + 'context/predictions.json'
  const fixture = {
    schema: 1,
    cities: {
      elpaso: {
        services: [''],
        issues: [
          {
            version: 'test',
            day: dates(-3),
            issued: dates(-3) + 'T18:00:00Z',
            through: dates(-4),
            eighths: [[0, 80, 32, 104, 16, 8, 24, 72]],
          },
          {
            version: 'test',
            day: dates(-2),
            issued: dates(-2) + 'T18:00:00Z',
            through: dates(-3),
            eighths: [[0, 48, 24, 80, 8, 16, 32, 16]],
          },
        ],
        outcomes: [
          { date: dates(-2), counts: [12], verified: dates(-1) },
          { date: dates(-1), counts: [0], verified: dates(0) },
        ],
      },
    },
  }
  await page.route(url, (r) => r.fulfill({ json: fixture }))
  await page.goto(site + '?city=elpaso&view=week#insights')
  const card = page.locator('.accuracy')
  const stats = card.locator('.score-summary b')
  assert.equal(await stats.first().innerText(), '4')
  assert.equal(await stats.last().innerText(), '2 below')
  await card.getByText('Compare daily results').click()
  assert.equal(await card.locator('tbody tr').count(), 2)
  assert.equal(await card.locator('tbody tr').first().locator('td').nth(2).innerText(), '0')
  const horizon = control(card, 'Forecast horizon')
  await horizon.selectOption('7')
  assert.equal(await card.locator('.score-summary').count(), 0)
  await card.locator('.next-score').waitFor()
  await horizon.selectOption('2')
  assert.equal(await stats.first().innerText(), '4')
  assert.equal(await stats.last().innerText(), '4 below')
  await card.getByText('Compare daily results').click()
  await card.locator('tbody button').first().click()
  await page.getByRole('heading', { name: 'Daily comparison' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('on'), dates(-1))
  await page.unroute(url)
}

async function entireRoute(page) {
  const panel = page.getByRole('region', { name: 'Field visits' })
  const choice = control(panel, 'Field service')
  const totals = page.locator('.all-plan .drive-metrics')
  await button(panel, 'All open stops').click()
  await panel.locator('.fuel-strip').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('plan'), 'all')
  await page.reload()
  await panel.locator('.fuel-strip').waitFor()
  assert.equal(await choice.inputValue(), 'Pothole')
  const mpg = panel.getByLabel('Assumed MPG')
  const price = panel.getByLabel('Price per gallon')
  await mpg.fill('20')
  await price.fill('4')
  const verifyExport = async () => {
    const pending = page.waitForEvent('download')
    await button(panel, 'Export all stops CSV').click()
    const file = await pending
    const rows = parse(readFileSync(await file.path()), { columns: true, bom: true })
    const planned = rows.filter((r) => r.Order === 'Planned'),
      baseline = rows.filter((r) => r.Order === 'Most reports first')
    assert.equal(planned.length, baseline.length)
    assert.equal(planned[0].Cell, baseline[0].Cell)
    assert.equal(new Set(planned.map((r) => r.Cell)).size, planned.length)
    assert.ok(planned.length > 8)
    const miles = +baseline.at(-1)['Total miles'] - +planned.at(-1)['Total miles']
    assert.ok(miles >= 0)
    if (planned[0].Network.startsWith('OSM')) {
      assert.ok(Math.abs(miles / 20 - Number(planned.at(-1)['Estimated US gallons saved'])) < 0.0001)
      assert.ok(Math.abs((miles / 20) * 4 - Number(planned.at(-1)['Estimated fuel USD saved'])) < 0.0002)
    }
    return rows
      .filter((r) => r.Order !== 'Most reports first')
      .reduce((sum, r) => sum + Number(r['Open reports']), 0)
  }
  const source = JSON.parse(gunzipSync(readFileSync(root + 'data/elpaso.bin')))
  const countOpen = (data, window) => {
    const idx = data.types.findIndex(([name]) => name === 'Pothole')
    let count = 0
    for (const row of data.days.slice(-window))
      for (let i = 0; i < row.length; i += 6) if (row[i] === idx) count += row[i + 4]
    return count
  }
  assert.equal(await verifyExport(), countOpen(source, 30))
  await totals.locator('button').first().click()
  await button(panel, 'Next').click()
  await panel.getByText('Stops 9–16').waitFor()
  await button(panel, 'Full map').click()
  await control(panel, 'Open request dates').selectOption('all')
  await panel.locator('.fuel-strip').waitFor()
  const archived = JSON.parse(gunzipSync(readFileSync(root + 'context/elpaso.bin')))
  await price.fill('4')
  assert.equal(await verifyExport(), countOpen(source, 180) + countOpen(archived, archived.days.length))
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 890 })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width)
  }
  await page.setViewportSize({ width: 1366, height: 900 })
  await control(panel, 'Route network').selectOption('grid')
  await panel.getByText(/Straight-line distances/).waitFor()
  assert.equal(await panel.locator('.fuel-strip').count(), 0)
  await choice.selectOption('Traffic Signal')
  assert.equal(new URL(page.url()).searchParams.get('plan'), 'all')
  assert.equal(new URL(page.url()).searchParams.get('service'), 'Traffic Signal')
  await choice.selectOption('Pothole')
  await button(panel, 'Close planner').click()
  assert.equal(new URL(page.url()).searchParams.has('plan'), false)
}

async function planning(page) {
  const params = () => new URL(page.url()).searchParams
  await page.clock.setFixedTime(new Date(manifest.checked))
  await page.goto(site + '?city=elpaso#overview')
  await button(page, 'Plan field visits').click()
  await control(page, 'Field service').waitFor()
  await page.goBack()
  await page.getByRole('link', { name: 'Plan ahead', exact: true }).click()
  const bars = page.locator('.week-bars button')
  await bars.first().waitFor()
  assert.equal(await bars.count(), 7)
  assert.equal(params().get('view'), 'week')
  await page.locator('.accuracy summary').last().click()
  assert.equal(await page.locator('.saved-days strong').count(), 7)
  await bars.last().click()
  await page.locator('.week-detail summary').click()
  assert.equal(await page.locator('.week-detail button').count(), 8)
  await button(page, 'Seasons & holidays').click()
  await button(page, 'Explore noise complaints').click()
  assert.equal(params().get('service'), 'Noise Complaint')
  assert.equal(await page.locator('.outlook-bars button').count(), 12)
  await page.reload()
  await control(page, 'Holiday').selectOption('July 4')
  const maps = page.locator('.past-events button:visible')
  assert.ok((await maps.count()) >= 2)
  await maps.first().click()
  await page.locator('.map-window').waitFor()
  assert.match(params().get('on'), /-07-04$/)
  assert.ok(!params().get('view'))
  await page.goto(site + '?city=elpaso&service=Pothole#map')
  await button(page, 'Plan field visits').click()
  const download = page.waitForEvent('download')
  await button(page, 'Export visits CSV').click()
  const csv = readFileSync(await (await download).path())
  assert.ok(parse(csv, { columns: true, bom: true }).length >= 1)
  await testRoads(page)
  await entireRoute(page)
  await page.getByPlaceholder('Search services').fill('traffic signal')
  await page.locator('button.service').filter({ hasText: 'Traffic Signal' }).first().click()
  assert.equal(params().get('service'), 'Traffic Signal')
  await page.goto(site + '?city=elpaso&service=Pothole&view=week#insights')
  for (const width of [320, 390, 810, 1024, 1366]) {
    await page.setViewportSize({ width, height: 850 })
    for (const name of ['Next 7 days', 'Seasons & holidays', 'After rain']) {
      await button(page.locator('.view-toggle'), name).click()
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      const sw = await page.evaluate(() => document.documentElement.scrollWidth)
      if (sw > width) failures.push(name + ' width ' + sw + ' exceeds ' + width)
    }
  }
  await page.goto(site)
  await page.locator('footer').waitFor()
}
async function responsive(page) {
  for (const width of [851, 985, 1000, 1141, 1181, 1281]) {
    await page.setViewportSize({ width, height: 800 })
    const fits = await page
      .locator('header .utilities')
      .evaluate((el) => el.getBoundingClientRect().right <= innerWidth)
    if (!fits) failures.push('Toolbar wider than ' + width)
  }
  for (const width of [320, 390, 810, 1024, 1366]) {
    await page.setViewportSize({ width, height: 850 })
    for (const name of [
      'Overview',
      'Insights',
      'Districts',
      'Hotspots',
      'Map explorer',
      'Compare cities',
    ]) {
      await navigate(page, name)
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      })
      const actual = await page.evaluate(() => document.documentElement.scrollWidth)
      if (actual > width) failures.push(name + ' width ' + actual + ' exceeds ' + width)
    }
  }
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
try {
  const page = await browser.newPage({
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    viewport: { width: 1366, height: 900 },
  })
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => failures.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(message.text())
  })
  await page.clock.setFixedTime(new Date(browserDay + 'T20:00:00Z'))
  await page.route('**/*', respond)
  await overview(page)
  await inspectMap(page)
  await compare(page)
  await directLink(page)
  await insights(page)
  await coverage(page)
  await deepDive(page)
  await checkForecastResults(page)
  await planning(page)
  await responsive(page)
  assert.deepEqual(feeds, new Set(['dc', 'elpaso', 'austin', 'sf']))
  assert.deepEqual(failures, [])
  console.log(
    'City dashboard passed. Verified five cities, assigned districts, population rates, 2026, filters, maps, comparisons, export, highlights, history, context, deep links, hotspot playback, daily links, district rates, rain scenarios, closure intervals, weekly planning, holiday histories, saved forecasts, open-stop road itineraries, fuel and mileage, road comparisons, field visits and six tabs at five viewport sizes.',
  )
} finally {
  await browser.close()
}
