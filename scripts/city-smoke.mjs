// Exercise the deployed bundle at a project subpath. Nothing leaves the browser.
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
  await button(page, '157 reported today').waitFor()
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
  await button(page, '246 reported yesterday').waitFor()
  await button(page, 'City, Austin').click()
  await button(page, /^San Francisco/).click()
  await page.getByRole('region', { name: 'San Francisco request map' }).waitFor()
  await button(page, '246 reported yesterday').waitFor()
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
  await button(page, 'Daily snapshot').click()
  dailyFeedAvailable = true
  await button(page, 'Refresh published data').click()
  await button(page, '246 reported yesterday').waitFor()
  await page.locator('footer').waitFor()
}

async function responsive(page) {
  for (const width of [320, 390, 810, 1024, 1366]) {
    await page.setViewportSize({ width, height: 850 })
    for (const name of ['Overview', 'Map explorer', 'Compare cities']) {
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
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1366, height: 900 } })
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
  await responsive(page)
  assert.deepEqual(feeds, new Set(['dc', 'elpaso', 'austin', 'sf']))
  assert.deepEqual(failures, [])
  console.log(
    'City dashboard passed. Verified nested paths, four stubbed feeds, filters, dates, maps, comparison, export and five viewport sizes.',
  )
} finally {
  await browser.close()
}
