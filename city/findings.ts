import {
  iso,
  dateLabel,
  num,
  summarize,
  type Dataset,
  type Report,
  type Selection,
  type Summary,
  type City,
} from './data.ts'

export type Station = {
  station: string
  name: string
  source: string
  url: string
  checked: string
  cached: boolean
  normals?: number[]
  normalsUrl?: string
  observations: Record<string, number | null | 'T'>
}
export type EventRecord = {
  city: City
  start: string
  end: string
  kind: 'closure' | 'weather' | 'policy' | 'news'
  services: string[]
  source: string
  url: string
  title: string
  detail: string
}
export type Notice = { published: string; title: string; source: string; url: string; topic: string }
export type Focus = { start: string; end: string }
export const offset = (first: string, day: string) =>
  Math.round((Date.parse(day) - Date.parse(first)) / 86400000)
export const span = (start: string, n: number): Focus => ({ start, end: iso(start, n - 1) })
export const fullDate = (day: string) =>
  new Date(day).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
export function spanLabel(s: Focus) {
  return s.start === s.end
    ? dateLabel(s.start, true)
    : dateLabel(s.start, s.start.slice(0, 4) !== s.end.slice(0, 4)) + ' – ' + dateLabel(s.end, true)
}
export const change = (v: number, base: number) =>
  base
    ? (v - base > 0 ? '+' : '') + (((v - base) * 100) / base).toFixed(1) + '%'
    : v
      ? 'No prior reports'
      : '—'
export function joinHistory(d: Dataset, h: Dataset): Dataset {
  if (
    d.city !== h.city ||
    iso(h.start, h.days.length) !== d.start ||
    h.grid.some((x, i) => x !== d.grid[i])
  )
    return d
  const types = d.types.slice()
  const index = h.types.map((pair) => {
    let k = types.findIndex(([s]) => s === pair[0])
    if (k < 0) k = types.push(pair) - 1
    return k
  })
  const days = h.days.map((day) => day.map((v, i) => (i % 6 === 0 ? index[v] : v)))
  return {
    ...d,
    start: h.start,
    count: h.count + d.count,
    mapped: h.mapped + d.mapped,
    types,
    days: days.concat(d.days),
    ...(h.durations && d.durations
      ? {
          durations: h.durations
            .map((day) => day.map((v, i) => (i % 3 === 0 ? index[v] : v)))
            .concat(d.durations),
        }
      : {}),
    ...(h.districts && d.districts ? { districts: h.districts.concat(d.districts) } : {}),
  }
}
export function view(d: Dataset, f: Selection, dates: Focus) {
  const start = offset(d.start, dates.start),
    end = offset(d.start, dates.end)
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end >= d.days.length ||
    end < start ||
    iso(d.start, start) !== dates.start ||
    iso(d.start, end) !== dates.end
  )
    throw Error('Dates outside published range')
  return summarize(d, { ...f, start, end })
}
export function compareStart(current: Focus, vs: string) {
  const n = offset(current.start, current.end) + 1
  if (vs === 'weekdays') return iso(current.start, -Math.ceil(n / 7) * 7)
  if (vs === 'year') {
    const prior = Number(current.start.slice(0, 4)) - 1 + current.start.slice(4)
    return iso(prior, 0) === prior ? prior : iso(prior, -1)
  }
  if (/^\d{4}-\d\d-\d\d$/.test(vs) && Number.isFinite(Date.parse(vs)) && iso(vs, 0) === vs) return vs
  return iso(current.start, -n)
}
export function dateWindow(s: Summary): Focus {
  const shift = s.prior ? s.days.length : 0
  return { start: iso(s.d.start, s.f.start - shift), end: iso(s.d.start, s.f.end - shift) }
}
export function analysis(d: Dataset, s: Summary) {
  const f = s.f,
    x = f.focus,
    root = dateWindow(s)
  const limit = iso(d.start, d.days.length - 1)
  const valid =
    x &&
    x.start >= d.start &&
    x.end <= limit &&
    x.end >= x.start &&
    offset(x.start, x.end) < 366 &&
    Number.isFinite(Date.parse(x.start)) &&
    Number.isFinite(Date.parse(x.end)) &&
    iso(x.start, 0) === x.start &&
    iso(x.end, 0) === x.end
  const dates = valid ? x : root,
    n = offset(dates.start, dates.end) + 1
  const actual = view(d, f, dates)
  const options = ['previous', 'weekdays', 'year']
    .map((id) => ({ id, date: compareStart(dates, id) }))
    .filter((v) => v.date >= d.start && iso(v.date, n) <= dates.start)
  const vs = f.vs || 'previous'
  const wanted = compareStart(dates, vs)
  const start = wanted >= d.start && iso(wanted, n) <= dates.start ? wanted : options[0]?.date
  const id =
    options.find((v) => v.date === start && v.id === vs)?.id ||
    options.find((v) => v.date === start)?.id ||
    'custom'
  const reference = start ? view(d, f, span(start, n)) : null
  return { actual, reference, dates, options, id, n, expired: !!x && !valid }
}
export type Analysis = ReturnType<typeof analysis>
export function daily(d: Dataset, f: Selection) {
  const { service, group, status } = f
  const accept = d.types.map(([t, g]) => (!service || service === t) && (!group || g === group))
  return d.days.map((row, i) => {
    let n = 0
    for (let k = 0; k < row.length; k += 6)
      if (accept[row[k]])
        n +=
          status === 'total'
            ? row[k + 3] + row[k + 4] + row[k + 5]
            : row[k + { closed: 3, open: 4, other: 5 }[status]]
    return { date: iso(d.start, i), n }
  })
}
type Day = { date: string; n: number }
const weekday = (d: string) => new Date(d).getUTCDay()
export function historyStats(days: Day[], station?: Station) {
  const months: Array<
    Focus & {
      n: number
      count: number
      rate: number
      rain: number
      missing: number
      peak: Day
      whole: boolean
    }
  > = []
  for (const day of days) {
    let v = months.at(-1)
    if (!v || day.date.slice(0, 7) !== v.start.slice(0, 7)) {
      v = {
        start: day.date,
        end: day.date,
        count: 0,
        n: 0,
        rate: 0,
        rain: 0,
        missing: 0,
        peak: day,
        whole: false,
      }
      months.push(v)
    }
    v.end = day.date
    v.n += day.n
    v.count++
    v.rate = v.n / v.count
    if (day.n > v.peak.n) v.peak = day
    const rain = station?.observations[day.date]
    if (rain == null) v.missing++
    else if (typeof rain === 'number') v.rain += rain
    v.whole =
      v.start.endsWith('-01') && iso(v.end, 1).endsWith('-01') && offset(v.start, v.end) + 1 === v.count
  }
  const full = months.filter((m) => m.whole)
  const peaks = days.filter((d) => d.n > 0).sort((a, b) => b.n - a.n || b.date.localeCompare(a.date))
  return {
    months,
    peaks,
    highest: full.sort((a, b) => b.rate - a.rate)[0],
    wettest: full.filter((m) => !m.missing).sort((a, b) => b.rain - a.rain)[0],
  }
}
// Observed dates in the standard US federal calendar. Separate from municipal closures.
export function holidays(year: number) {
  const out: Record<string, string> = {}
  function fixed(month: number, day: number, label: string, y = year) {
    const date = new Date(Date.UTC(y, month - 1, day)).toISOString().slice(0, 10),
      w = weekday(date)
    out[iso(date, w === 0 ? 1 : w === 6 ? -1 : 0)] = label + (w === 0 || w === 6 ? ' (observed)' : '')
  }
  function floating(m: number, w: number, n: number, label: string) {
    const first = new Date(Date.UTC(year, m - 1, 1)).toISOString().slice(0, 10)
    out[iso(first, ((7 + w - weekday(first)) % 7) + 7 * (n - 1))] = label
  }
  fixed(1, 1, 'New Year’s Day')
  fixed(1, 1, 'New Year’s Day', year + 1)
  floating(1, 1, 3, 'Martin Luther King Jr. Day')
  floating(2, 1, 3, 'Washington’s Birthday')
  const may31 = year + '-05-31'
  out[iso(may31, -((weekday(may31) + 6) % 7))] = 'Memorial Day'
  fixed(6, 19, 'Juneteenth')
  fixed(7, 4, 'Independence Day')
  floating(9, 1, 1, 'Labor Day')
  floating(10, 1, 2, 'Columbus Day')
  fixed(11, 11, 'Veterans Day')
  floating(11, 4, 4, 'Thanksgiving')
  fixed(12, 25, 'Christmas Day')
  return out
}
export function context(s: Summary, weather?: Station) {
  const dates = dateWindow(s)
  const calendar = {
    ...holidays(Number(dates.start.slice(0, 4))),
    ...holidays(Number(dates.end.slice(0, 4))),
  }
  const days = s.days.map(({ total }, i) => {
    const date = iso(dates.start, i),
      w = weekday(date)
    return {
      date,
      n: total,
      w,
      weekend: w === 0 || w === 6,
      rain: weather?.observations[date] ?? null,
      holiday: calendar[date],
    }
  })
  const wet = days.filter((d) => typeof d.rain === 'number' && d.rain > 0)
  const dry = days.filter((d) => d.rain === 0)
  const mean = (rows: Day[]) => (rows.length ? rows.reduce((a, t) => a + t.n, 0) / rows.length : null)
  const week = Array.from({ length: 7 }, (_, w) => days.filter((d) => d.w === w))
  return {
    dates,
    days,
    weekends: days.filter((d) => d.weekend).length,
    holidays: days.filter((d) => d.holiday),
    wet,
    dry,
    wetAvg: mean(wet),
    dryAvg: mean(dry),
    missing: days.filter((d) => d.rain === null).length,
    traces: days.filter((d) => d.rain === 'T').length,
    rain: wet.reduce((a, d) => a + Number(d.rain), 0),
    wettest: wet.slice().sort((a, b) => Number(b.rain) - Number(a.rain))[0],
    peak: days.slice().sort((a, b) => b.n - a.n)[0],
    counts: week.map((x) => x.length),
    averages: week.map(mean),
  }
}
export function adjustedBase(a: ReturnType<typeof context>, b: ReturnType<typeof context>) {
  if (a.days.length < 14 || b.days.length < 14 || b.averages.some((x) => x === null)) return null
  return a.counts.reduce((n, k, i) => n + k * b.averages[i]!, 0)
}
export function eventComparison(s: Summary, e: EventRecord) {
  if (
    e.kind !== 'policy' ||
    e.city !== s.d.city ||
    e.start !== e.end ||
    !s.f.service ||
    !e.services.includes(s.f.service)
  )
    return null
  const start = offset(s.d.start, e.start)
  if (!Number.isInteger(start) || start < 28 || start + 28 > s.d.days.length) return null
  const after = span(e.start, 28),
    before = span(iso(e.start, -28), 28)
  const a = view(s.d, s.f, after).total.total,
    b = view(s.d, s.f, before).total.total
  return { after, before, a, b }
}
export type Story = {
  tag: 'Biggest rise' | 'Biggest drop' | 'Peak day' | 'Annual peaks' | 'Busiest service' | 'Peak month'
  service: string
  title: string
  detail: string
  focus?: Focus
  vs?: string
}
export function findings(r: Report, h?: Dataset): Story[] {
  const { current: c, prior: p } = r
  const d = c.d
  if (!c.total.total) return []
  const stories: Story[] = []
  const changes = [...c.byType]
    .map(([i, s]) => ({ service: d.types[i][0], base: p.byType.get(i)?.total || 0, n: s.total }))
    .filter((t) => t.base >= 5 && t.n >= 5)
    .sort((a, b) => b.n - b.base - (a.n - a.base) || b.n - a.n)
  for (const [tag, x] of [
    ['Biggest rise', changes[0]],
    ['Biggest drop', changes.at(-1)],
  ] as const) {
    if (!x || (tag === 'Biggest rise' ? x.n - x.base : x.base - x.n) < 3) continue
    stories.push({
      tag,
      service: x.service,
      title: x.service,
      detail: num(x.base) + ' → ' + num(x.n) + '  (' + change(x.n, x.base) + ')',
    })
  }
  if (h && h.days.length > 365 && c.f.status === 'total' && !c.f.group && !c.f.service) {
    const tops = h.types.map(() => [] as Day[])
    const calendar = h.days.map((_, idx) => iso(h.start, idx))
    h.days.forEach((row, j) => {
      const byService = new Map<number, number>()
      for (let i = 0; i < row.length; i += 6)
        byService.set(row[i], (byService.get(row[i]) || 0) + row[i + 3] + row[i + 4] + row[i + 5])
      for (const [i, n] of byService) if (n >= 8) tops[i].push({ date: calendar[j], n })
    })
    const repeated = tops
      .map((days, i) => ({ pair: days.sort((a, b) => b.n - a.n).slice(0, 2), service: h.types[i][0] }))
      .filter(
        ({ pair: [a, b], service }) =>
          a && b && a.date.slice(5) === b.date.slice(5) && d.types.some((t) => t[0] === service),
      )
      .sort((a, b) => b.pair[1].n - a.pair[1].n)[0]
    if (repeated) {
      const { pair, service } = repeated
      const [peak, previous] = pair.sort((x, y) => y.date.localeCompare(x.date))
      stories.push({
        tag: 'Annual peaks',
        service,
        title: service,
        detail: 'Both busiest days fell on ' + dateLabel(peak.date),
        focus: span(peak.date, 1),
        vs: previous.date,
      })
    }
  }
  if (stories.length < 3) {
    const peak = context(c).peak
    stories.push({
      tag: 'Peak day',
      title: fullDate(peak.date),
      service: c.f.service,
      detail: num(peak.n) + ' requests in one day',
      focus: span(peak.date, 1),
    })
  }
  if (stories.length < 3 && c.byType.size > 1) {
    const [i, t] = [...c.byType].sort((a, b) => b[1].total - a[1].total)[0],
      service = d.types[i][0]
    if (!stories.some((x) => x.service === service))
      stories.push({
        tag: 'Busiest service',
        service,
        title: service,
        detail: num(t.total) + ' requests',
      })
  }
  if (stories.length < 3 && c.f.service) {
    const top = historyStats(daily(h || d, c.f)).highest
    if (top?.n)
      stories.push({
        tag: 'Peak month',
        title: new Date(top.start).toLocaleDateString('en-US', {
          timeZone: 'UTC',
          month: 'long',
          year: 'numeric',
        }),
        service: c.f.service,
        detail: top.rate.toFixed(1) + ' requests per day',
        focus: { start: top.start, end: top.end },
      })
  }
  return stories
}
