import { population, populationYear, per10k } from './population.ts'
export const cities = {
  houston: {
    name: 'Houston',
    state: 'Texas',
    lat: 29.795,
    lon: -95.385,
    height: 70,
    tz: 'America/Chicago',
    link: 'https://my311.houstontx.gov/servicerequestdata.html',
    agency: 'Houston 311',
    info: 'Citywide daily export. Repeated case IDs count once. Resolved is closed, active is open and cancelled or conflicting states are other.',
  },
  dc: {
    name: 'Washington, DC',
    state: 'District of Columbia',
    lat: 38.9,
    lon: -77.01,
    height: 21.5,
    tz: 'America/New_York',
    link: 'https://catalog.data.gov/dataset/311-city-service-requests-in-2026',
    agency: 'Office of Unified Communications',
    info: 'Annual 311 layers. Closed includes transfers and duplicates marked closed. Includes sample and test records.',
  },
  elpaso: {
    name: 'El Paso',
    state: 'Texas',
    lat: 31.818,
    lon: -106.394,
    height: 38,
    tz: 'America/Denver',
    link: 'https://gis.elpasotexas.gov/accela/rest/services/311/Requests/FeatureServer/0',
    agency: 'City of El Paso GIS Division',
    info: 'EP311 records in 11 recognized service categories. Completed is closed. Cancelled and duplicate requests are listed as other.',
  },
  austin: {
    name: 'Austin',
    state: 'Texas',
    lat: 30.306,
    lon: -97.742,
    height: 47,
    tz: 'America/Chicago',
    link: 'https://data.austintexas.gov/Utilities-and-City-Services/Austin-311-Public-Data/xwdj-i9he',
    agency: 'Austin 311',
    info: 'Includes incomplete closures and duplicates with their published status. Austin publishes a daily update.',
  },
  sf: {
    name: 'San Francisco',
    state: 'California',
    lat: 37.756,
    lon: -122.438,
    height: 14.5,
    tz: 'America/Los_Angeles',
    link: 'https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6',
    agency: 'DataSF',
    info: '311 cases by requested date. Counts use the published status description. DataSF updates daily.',
  },
}
export type City = keyof typeof cities
export const ids = Object.keys(cities) as City[]
export type Counts = { total: number; closed: number; open: number; other: number }
export type Cell = Counts & { lat: number; lon: number; types: Map<number, number> }
export type Dataset = {
  durations?: number[][]
  districts?: number[][]
  area?: string
  city: City
  start: string
  types: [string, string][]
  grid: [number, number, number, number]
  days: number[][]
  count: number
  mapped: number
}
export type Manifest = { start: string; end: string; checked: string; totals: Record<City, number> }
export type Selection = {
  start: number
  end: number
  group: string
  service: string
  status: keyof Counts
  focus?: { start: string; end: string }
  vs?: string
  district?: number
  normalized?: boolean
  plan?: '1' | 'all'
  outlook?: 'week' | 'season' | 'rain'
  hotCell?: string
  hotZone?: number
  hotSpan?: string
  hotMin?: number
  hotMonth?: string
}
export const initial: Selection = { start: 150, end: 179, group: '', service: '', status: 'total' }
export const num = (v: number) => v.toLocaleString('en-US')
export const pct = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(1) + '%' : '—')
export const iso = (date: string, offset: number) =>
  new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10)
export const dateLabel = (d: string, year = false) =>
  new Date(d).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: year ? 'numeric' : undefined,
  })
export const rangeLabel = (d: string, a: number, b: number) =>
  dateLabel(iso(d, a), iso(d, a).slice(0, 4) !== iso(d, b).slice(0, 4)) +
  ' – ' +
  dateLabel(iso(d, b), true)
export const count = (): Counts => ({ total: 0, closed: 0, open: 0, other: 0 })
function add(o: Counts, c: number, p: number, u: number) {
  o.total += c + p + u
  o.closed += c
  o.open += p
  o.other += u
}
export function summarize(d: Dataset, f: Selection, prior = false) {
  const shift = prior ? f.end - f.start + 1 : 0
  const days: Counts[] = [],
    total = count(),
    byType = new Map<number, Counts>(),
    byGroup = new Map<string, Counts>(),
    cells = new Map<number, Cell>()
  const [south, west, dy, dx] = d.grid
  let mapped = 0
  const allowed = d.types.map(([s, g]) => (!f.service || s === f.service) && (!f.group || g === f.group))
  for (let i = f.start - shift; i <= f.end - shift; i++) {
    const day = count(),
      rows = d.days[i] || []
    for (let k = 0; k < rows.length; k += 6) {
      const t = rows[k]
      if (!allowed[t]) continue
      const x = rows[k + 1],
        y = rows[k + 2],
        all = f.status === 'total'
      const c = all || f.status === 'closed' ? rows[k + 3] : 0,
        p = all || f.status === 'open' ? rows[k + 4] : 0,
        u = all || f.status === 'other' ? rows[k + 5] : 0
      const n = c + p + u
      if (!n) continue
      add(day, c, p, u)
      if (!byType.has(t)) byType.set(t, count())
      add(byType.get(t)!, c, p, u)
      const group = d.types[t][1]
      if (!byGroup.has(group)) byGroup.set(group, count())
      add(byGroup.get(group)!, c, p, u)
      if (x < 0 || prior) continue
      mapped += n
      const key = x * 10000 + y
      if (!cells.has(key))
        cells.set(key, { ...count(), lat: south + dy * y, lon: west + dx * x, types: new Map() })
      const cell = cells.get(key)!
      add(cell, c, p, u)
      cell.types.set(t, (cell.types.get(t) || 0) + n)
    }
    add(total, day.closed, day.open, day.other)
    days.push(day)
  }
  return {
    d,
    f,
    days,
    total,
    byType,
    byGroup,
    cells: [...cells.values()].sort((a, b) => b.total - a.total),
    mapped,
    prior,
  }
}
export type Summary = ReturnType<typeof summarize>
export type Report = { current: Summary; prior: Summary }
export function report(d: Dataset, f: Selection): Report {
  return { current: summarize(d, f), prior: summarize(d, f, true) }
}
export async function binary<T>(path: string): Promise<T> {
  const r = await fetch(path)
  if (!r.ok || !r.body) throw new Error('Unable to load ' + path)
  const stream = r.body.pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).json()
}
export async function loadCity(city: City, m: Manifest) {
  const data = await binary<Dataset>('./data/' + city + '.bin?v=' + encodeURIComponent(m.checked))
  if (
    data.city !== city ||
    data.start !== m.start ||
    data.count !== m.totals[city] ||
    data.days.length !== 180
  )
    throw new Error('City data changed')
  return data
}
const quote = (value: string | number) =>
  typeof value === 'string'
    ? '"' + (/^[\s]*[+@=\-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
    : value
export function csv(reports: Summary[]) {
  const areas = reports.some((r) => r.d.area)
  const compare = reports.length === 2 && !areas
  const lines = [
    [
      'City',
      'Date',
      'Service group',
      'Service type',
      'Requests',
      'Closed',
      'Open',
      'Other',
      'Mapped',
      ...(areas ? ['Area'] : []),
      ...(compare ? ['Population ' + populationYear, 'Requests per 10000 residents'] : []),
    ].join(','),
  ]
  for (const { d, f } of reports)
    for (let i = f.start; i <= f.end; i++) {
      const r = summarize(d, { ...f, start: i, end: i })
      const mapped = new Map<number, number>()
      for (const c of r.cells) for (const [id, n] of c.types) mapped.set(id, (mapped.get(id) || 0) + n)
      for (const [id, n] of r.byType)
        lines.push(
          [
            cities[d.city].name,
            iso(d.start, i),
            d.types[id][1],
            d.types[id][0],
            n.total,
            n.closed,
            n.open,
            n.other,
            mapped.get(id) || 0,
            ...(areas ? [d.area || 'Citywide'] : []),
            ...(compare ? [population[d.city], per10k(n.total, d.city).toFixed(6)] : []),
          ]
            .map(quote)
            .join(','),
        )
    }
  return lines.join('\r\n') + '\r\n'
}
export function download(reports: Summary[]) {
  const { d, f } = reports[0]
  const a = document.createElement('a')
  a.download =
    '311-' +
    (d.area
      ? 'elpaso-' + d.area.toLowerCase().replaceAll(' ', '-')
      : reports.map((r) => r.d.city).join('-')) +
    '-' +
    iso(d.start, f.start) +
    '-' +
    iso(d.start, f.end) +
    '.csv'
  a.href = URL.createObjectURL(new Blob(['\ufeff', csv(reports)], { type: 'text/csv;charset=utf-8' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
// The feed date belongs to the reporting city even when the visitor or UTC
// clock is on a different day. Keep it separate from the instant we checked.
function feedDate(city: City, now: number) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: cities[city].tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  return ['year', 'month', 'day'].map((key) => parts.find((p) => p.type === key)!.value).join('-')
}

export function livePeriod(city: City, day: string, now = Date.now()) {
  const today = feedDate(city, now)
  if (day === today) return 'today'
  if (day === iso(today, -1)) return 'yesterday'
  return 'on ' + dateLabel(day, today.slice(0, 4) !== day.slice(0, 4))
}

export function nextLiveCheck(city: City, now = Date.now()) {
  const interval = 5 * 60_000
  const today = feedDate(city, now)
  if (feedDate(city, now + interval) === today) return interval
  // Only a poll near midnight needs the exact boundary. Search in real time
  // so neither the browser's time zone nor a fixed UTC offset is assumed.
  let low = 0,
    high = interval
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2)
    if (feedDate(city, now + mid) === today) low = mid
    else high = mid
  }
  return high
}

export async function live(city: City, signal: AbortSignal) {
  if (city === 'houston') throw Error('Daily export only')
  const now = feedDate(city, Date.now())
  const yesterday = iso(now, -1)
  const endpoints = {
    dc: 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/ServiceRequests/FeatureServer/13/query',
    elpaso: 'https://gis.elpasotexas.gov/accela/rest/services/311/Requests/FeatureServer/0/query',
    austin: 'https://data.austintexas.gov/resource/xwdj-i9he.json',
    sf: 'https://data.sf.gov/resource/vw6y-z8j6.json',
  }
  const path = endpoints[city] + '?'
  async function query(p: Record<string, string>) {
    const r = await fetch(path + new URLSearchParams(p), {
      signal,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (!r.ok) throw new Error('Unavailable')
    return r.json()
  }
  let day = now,
    value: number
  if (city === 'dc' || city === 'elpaso') {
    const field = city === 'dc' ? 'ADDDATE' : 'created_at'
    const approved =
      city === 'dc'
        ? ''
        : "request_category IN ('ADA Accessibility','City Parks and Urban Trails','Code Enforcement','Environmental Services Requests','Graffiti','Illegal Dumping','Other Requests','Property, Zoning and Permit Concerns','Sidewalk Issue','Street and Alley Maintenance','Traffic Light or Sign') AND "
    const where =
      approved +
      field +
      " >= TIMESTAMP '" +
      now +
      " 00:00:00' AND " +
      field +
      " < TIMESTAMP '" +
      iso(now, 1) +
      " 00:00:00'"
    value = (await query({ where, f: 'json', returnCountOnly: 'true' })).count
  } else {
    const field = city === 'sf' ? 'requested_datetime' : 'sr_created_date'
    const [r] = await query({
      $select: 'date_trunc_ymd(' + field + ') as day,count(*) as total',
      $where:
        field +
        " >= '" +
        iso(yesterday, -4) +
        "T00:00:00' AND " +
        field +
        " < '" +
        iso(now, 1) +
        "T00:00:00'",
      $group: 'day',
      $order: 'day DESC',
      $limit: '1',
    })
    if (
      typeof r.day !== 'string' ||
      (typeof r.total !== 'number' && !(typeof r.total === 'string' && /^\d+$/.test(r.total)))
    )
      throw new Error('Unavailable')
    day = r.day.slice(0, 10)
    if (iso(day, 0) !== day || day > now || day < iso(now, -5)) throw new Error('Unavailable')
    value = Number(r.total)
  }
  signal.throwIfAborted()
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Unavailable')
  return {
    value,
    day,
    // Recompute on access in case midnight passed in flight or in a hidden tab.
    get period() {
      return livePeriod(city, day)
    },
    at: new Date(),
  }
}
