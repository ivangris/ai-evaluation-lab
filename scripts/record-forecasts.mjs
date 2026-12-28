// Usage after a successful refresh: node --experimental-strip-types scripts/record-forecasts.mjs
// --bootstrap permits initialization or a one-issue seed on the very first deployment.
// --sync also checks the published ledger when running outside GitHub Actions.
// --check validates an existing snapshot offline, without issuing any predictions.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { ids, iso } from '../city/data.ts'
import { joinHistory, offset } from '../city/findings.ts'
import { localDate, nextWeek } from '../city/projections.ts'

const root = new URL('../city/public/', import.meta.url)
const file = new URL('context/predictions.json', root)
const published = 'https://ivangris.github.io/ai-evaluation-lab/context/predictions.json'
export const version = 'weekday-8w-v1'
const maximumAge = 36 * 3600000
const bytesLimit = 64 * 1024 * 1024
const count = (n) => Number.isSafeInteger(n) && n >= 0 && n < 1e9
const keys = (v, names) => assert.deepEqual(Object.keys(v).sort(), [...names].sort())
const day = (d) => assert.ok(typeof d === 'string' && iso(d, 0) === d, 'Invalid calendar date')
const stamp = (s) => {
  const value = Date.parse(s)
  assert.ok(typeof s === 'string' && new Date(value).toISOString() === s, 'Invalid UTC timestamp')
  return value
}
const validService = (v) =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= 200 &&
  v.trim() === v &&
  !/[<>@\p{C}]|https?:\/\/|\d{6}|^[=+\-]/iu.test(v)

export function validateHistory(history, now = Date.now()) {
  keys(history, ['schema', 'cities'])
  assert.equal(history.schema, 1, 'Unrecognized history schema')
  keys(history.cities, ids)
  for (const city of ids) {
    const data = history.cities[city]
    keys(data, ['services', 'issues', 'outcomes'])
    const { services, issues, outcomes } = data
    assert.ok(Array.isArray(services) && services[0] === '' && services.slice(1).every(validService))
    assert.equal(new Set(services).size, services.length, 'Duplicate service')
    assert.ok(Array.isArray(issues) && issues.length && Array.isArray(outcomes))
    const targets = new Map()
    let prior = ''
    let through = ''
    let lastChecked = 0
    for (const entry of issues) {
      keys(entry, ['day', 'through', 'issued', 'checked', 'version', 'eighths'])
      assert.equal(entry.version, version, 'Unexpected projection method')
      const issued = stamp(entry.issued),
        checked = stamp(entry.checked)
      assert.ok(
        lastChecked <= checked && checked <= issued && issued <= now && issued - checked <= maximumAge,
      )
      assert.equal(entry.day, localDate(city, issued), 'Wrong local issuance date')
      day(entry.through)
      assert.ok(entry.day > prior && entry.through >= through, 'Issue history moved backwards')
      assert.ok(entry.through < localDate(city, checked) && offset(entry.through, entry.day) <= 7)
      assert.ok(Array.isArray(entry.eighths) && entry.eighths[0][0] === 0)
      let id = -1
      for (const row of entry.eighths) {
        assert.ok(Array.isArray(row) && row.length === 8 && row.every(count))
        assert.ok(row[0] > id && row[0] < services.length, 'Duplicate or unknown service index')
        id = row[0]
      }
      for (let lead = 1; lead <= 7; lead++) {
        const target = iso(entry.day, lead)
        targets.set(target, Math.max(id, targets.get(target) ?? 0))
      }
      prior = entry.day
      through = entry.through
      lastChecked = checked
    }
    const orderedDates = [...targets.keys()]
    let asOf = 0
    for (const [i, outcome] of outcomes.entries()) {
      keys(outcome, ['date', 'verified', 'counts'])
      const { date, verified, counts } = outcome
      const checked = stamp(verified)
      assert.ok(orderedDates[i] === date && checked >= asOf && checked <= now)
      assert.ok(date < localDate(city, checked), 'Premature verification')
      assert.ok(Array.isArray(counts) && counts.length <= services.length && counts.every(count))
      assert.ok(counts.length > targets.get(date), 'Missing predicted service outcome')
      assert.ok(counts[0] > 0 && counts[0] === counts.slice(1).reduce((a, b) => a + b, 0))
      asOf = checked
    }
    assert.ok(
      !orderedDates[outcomes.length] || orderedDates[outcomes.length] > through,
      'Missing verification for a previously published day',
    )
  }
  return history
}

// Never reconcile divergent issue records by choosing the last writer. Both
// copies must agree on every previously observed row, including timestamps.
export function mergeHistory(local, remote, now = Date.now()) {
  if (!local) return validateHistory(remote, now)
  validateHistory(local, now)
  validateHistory(remote, now)
  const cities = {}
  for (const city of ids) {
    const a = local.cities[city],
      b = remote.cities[city]
    const data = {}
    for (const key of ['services', 'issues', 'outcomes']) {
      const [shorter, longer] = [a[key], b[key]].sort((x, y) => x.length - y.length)
      assert.deepEqual(shorter, longer.slice(0, shorter.length), city + ' conflicting ' + key)
      data[key] = longer
    }
    cities[city] = data
  }
  return validateHistory({ schema: 1, cities }, now)
}

export async function readPublished(local, bootstrap = false, request = fetch, now = Date.now()) {
  const response = await request(published + '?asof=' + now, {
    headers: { 'Cache-Control': 'no-cache', Accept: 'application/json' },
    signal: AbortSignal.timeout(25000),
    redirect: 'error',
  })
  if (response.status === 404 && bootstrap && local) {
    validateHistory(local, now)
    for (const city of ids) {
      assert.equal(local.cities[city].issues.length, 1, 'Cannot bootstrap an established ledger')
      assert.equal(local.cities[city].outcomes.length, 0)
      assert.ok(now - stamp(local.cities[city].issues[0].issued) <= maximumAge, 'Expired bootstrap seed')
    }
    return local
  }
  assert.equal(response.status, 200, 'Unable to recover published predictions, keeping current release')
  assert.ok(Number(response.headers.get('content-length')) <= bytesLimit)
  const bytes = await response.text()
  assert.ok(Buffer.byteLength(bytes) <= bytesLimit)
  return mergeHistory(local, JSON.parse(bytes), now)
}

function totals(row, indexes, length) {
  const counts = Array(length).fill(0)
  for (let j = 0; j < row.length; j += 6) {
    const n = row[j + 3] + row[j + 4] + row[j + 5]
    counts[0] += n
    counts[indexes[row[j]]] += n
  }
  return counts
}

export function recordCity(data, prior, manifest, now) {
  const city = data.city
  const today = localDate(city, now)
  const checked = Date.parse(manifest.checked)
  assert.ok(checked <= now && now - checked <= maximumAge, 'Refresh city data before recording')
  day(manifest.end)
  assert.equal(iso(data.start, data.days.length - 1), manifest.end, 'Inconsistent snapshot dates')
  assert.ok(manifest.end < localDate(city, checked), 'Data includes an unfinished local day')
  const previous = prior?.issues.at(-1)
  assert.ok(!previous || previous.through <= manifest.end, 'Data coverage regressed')
  assert.ok(!previous || previous.day <= today, 'Issued day moved backwards')
  const services = prior?.services.slice() ?? ['']
  const issues = prior?.issues.slice() ?? []
  const outcomes = prior?.outcomes.slice() ?? []
  const indexes = data.types.map(([name]) => {
    assert.ok(validService(name))
    const index = services.indexOf(name)
    return index < 0 ? services.push(name) - 1 : index
  })
  const timestamp = new Date(checked).toISOString()

  // One shared outcome per local target date across all leads. Use the first
  // complete published count. Later revisions never rewrite a measured score.
  for (const issue of issues) {
    for (let lead = 1; lead <= 7; lead++) {
      const date = iso(issue.day, lead)
      if (date > manifest.end || date <= (outcomes.at(-1)?.date || '')) continue
      const i = offset(data.start, date)
      assert.ok(i >= 0, 'Missing data for an outstanding forecast')
      const counts = totals(data.days[i], indexes, services.length)
      outcomes.push({ date, verified: timestamp, counts })
    }
  }
  // Start at the actual local tomorrow. Do not manufacture issues for days
  // missed while the workflow or a source was unavailable.
  if (previous?.day !== today) {
    const days = data.days.slice(-180).map((row, i, rows) => ({
      date: iso(manifest.end, i - rows.length + 1),
      counts: totals(row, indexes, services.length),
    }))
    const eighths = []
    for (let id = 0; id < services.length; id++) {
      const sample = days.map(({ date, counts }) => ({ date, n: counts[id] }))
      const plan = nextWeek(sample, iso(today, 1))
      if (plan) eighths.push([id, ...plan.projection.map(({ n }) => n * 8)])
    }
    assert.equal(eighths[0]?.[0], 0, 'Too little recent history to issue forecasts')
    issues.push({
      version,
      issued: new Date(now).toISOString(),
      checked: timestamp,
      day: today,
      through: manifest.end,
      eighths,
    })
  }
  return { services, issues, outcomes }
}

const bundle = (dir, city) =>
  JSON.parse(gunzipSync(readFileSync(new URL(dir + '/' + city + '.bin', root))))

async function main() {
  const args = process.argv.slice(2)
  assert.ok(args.every((s) => ['--check', '--bootstrap', '--sync'].includes(s)))
  let previous = existsSync(file) ? validateHistory(JSON.parse(readFileSync(file))) : undefined
  const bootstrap = args.includes('--bootstrap')
  if (args.includes('--check')) {
    assert.ok(previous, 'Missing published forecasts')
  } else {
    if (process.env.GITHUB_ACTIONS === 'true' || args.includes('--sync')) {
      previous = await readPublished(previous, bootstrap)
    }
    assert.ok(previous || bootstrap, 'Missing ledger. Use --bootstrap only for the first local issue')
    const manifest = JSON.parse(readFileSync(new URL('data/manifest.json', root)))
    const now = Date.now()
    const cities = {}
    for (const city of ids) {
      const current = bundle('data', city)
      assert.equal(current.city, city)
      assert.equal(current.start, manifest.start)
      assert.equal(current.count, manifest.totals[city])
      const data = joinHistory(current, bundle('context', city))
      cities[city] = recordCity(data, previous?.cities[city], manifest, now)
    }
    previous = validateHistory({ schema: 1, cities })
    const temp = new URL('context/predictions.json.tmp', root)
    writeFileSync(temp, JSON.stringify(previous) + '\n')
    renameSync(temp, file)
  }
  for (const [city, ledger] of Object.entries(previous.cities)) {
    const latest = ledger.issues.at(-1)
    console.log(
      city,
      latest.day,
      latest.eighths.length,
      'series,',
      ledger.issues.length,
      'issues,',
      ledger.outcomes.length,
      'verified days',
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
