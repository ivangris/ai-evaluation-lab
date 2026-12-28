import { cities, iso, type City, type Dataset } from './data.ts'
import { holidays, offset } from './findings.ts'

type Day = { date: string; n: number }
export type Forecast = {
  issued: string
  checked: string
  url: string
  cached: boolean
  days: {
    date: string
    precipChance: number | null
    windMph: number | null
    precipIn: { low: number; high: number } | null
  }[]
}
export type Conditions = {
  wind?: { name: string; url: string; speeds: Record<string, number> } | null
  seasons: { start: string; category: string; issued: string; layer: number }[]
}
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const dow = (day: string) => new Date(day).getUTCDay()
export const fmt = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 1 })
export const monthName = (d: string, year = true) =>
  new Date(d).toLocaleDateString('en-US', {
    month: 'short',
    year: year ? 'numeric' : undefined,
    timeZone: 'UTC',
  })
export function localDate(city: City, now = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: cities[city].tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  return ['year', 'month', 'day'].map((k) => parts.find((r) => r.type === k)!.value).join('-')
}
export function latestWeather(entry?: Forecast, now = Date.now()) {
  const age = now - Date.parse(entry?.issued || '')
  return age >= 0 && age <= 36 * 3600000 ? entry : undefined
}
export function popular(d: Dataset, start: number, end: number) {
  const counts = d.types.map(() => 0)
  for (const r of d.days.slice(start, end + 1))
    for (let i = 0; i < r.length; i += 6) counts[r[i]] += r[i + 3] + r[i + 4] + r[i + 5]
  return d.types
    .map(([name], i) => ({ name, n: counts[i] }))
    .filter((v) => v.n)
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
    .slice(0, 5)
}
export function nextWeek(days: Day[], start: string) {
  const gap = offset(days.at(-1)?.date || start, start)
  if (gap < 1 || gap > 8 || days.length < 112 || days.slice(-56).filter((d) => d.n > 0).length < 8)
    return null
  // Freeze each week's estimate before looking at any outcomes in that week.
  function estimate(history: Day[], date: string) {
    const examples = history.filter((d) => dow(d.date) === dow(date))
    const sample = examples.map((d) => d.n)
    return { date, examples, n: avg(sample), min: Math.min(...sample), max: Math.max(...sample) }
  }
  const last = days.slice(-56)
  const projection = Array.from({ length: 7 }, (_, i) => estimate(last, iso(start, i)))
  const errors: number[] = [],
    naive: number[] = []
  for (let i = days.length - 56; i < days.length; i += 7) {
    const stop = i - gap + 1
    if (stop < 56) continue
    const training = days.slice(stop - 56, stop)
    const base = avg(training.map((d) => d.n))
    for (const d of days.slice(i, i + 7)) {
      errors.push(Math.abs(d.n - estimate(training, d.date).n))
      naive.push(Math.abs(d.n - base))
    }
  }
  return {
    projection,
    averageError: avg(errors),
    flatError: avg(naive),
    trials: errors.length,
    total: projection.reduce((n, d) => n + d.n, 0),
    from: last[0].date,
    through: last.at(-1)!.date,
  }
}
export function addMonths(first: string, n: number) {
  const d = new Date(first.slice(0, 7) + '-01')
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 10)
}
export function seasonal(days: Day[], today: string) {
  const past = new Map<string, Day[]>()
  for (const d of days) {
    const key = d.date.slice(0, 7) + '-01'
    const list = past.get(key) || []
    list.push(d)
    past.set(key, list)
  }
  return Array.from({ length: 12 }, (_, i) => {
    const start = addMonths(today, i + 1)
    const length = offset(start, addMonths(start, 1))
    const examples = [...past]
      .filter(
        ([m, rows]) =>
          m.slice(5, 7) === start.slice(5, 7) && m < start && rows.length === offset(m, addMonths(m, 1)),
      )
      .map(([m, rows]) => ({
        start: m,
        end: rows.at(-1)!.date,
        rate: avg(rows.map((d) => d.n)),
        n: rows.reduce((a, b) => a + b.n, 0),
      }))
    return {
      start,
      examples,
      expected: examples.length ? avg(examples.map((e) => e.rate)) * length : null,
    }
  })
}
// Use the date people celebrate here. Observed office holidays remain separate.
export function occasions(y: number) {
  const federal = Object.entries(holidays(y)).filter(
    ([d, label]) =>
      d.startsWith(y + '-') &&
      ['Labor Day', 'Memorial Day', 'Thanksgiving', 'Martin Luther King Jr. Day'].includes(label),
  )
  const fixed = [
    ['01-01', 'New Year’s Day'],
    ['06-19', 'Juneteenth'],
    ['07-04', 'July 4'],
    ['10-31', 'Halloween'],
    ['11-11', 'Veterans Day'],
    ['12-24', 'Christmas Eve'],
    ['12-25', 'Christmas Day'],
    ['12-31', 'New Year’s Eve'],
  ]
  return [...federal, ...fixed.map(([d, name]) => [y + '-' + d, name])]
    .map(([date, name]) => ({ date, name }))
    .sort((a, b) => a.date.localeCompare(b.date))
}
export function specialDays(days: Day[], today: string) {
  const yr = Number(today.slice(0, 4))
  const first = Number((days[0]?.date || today).slice(0, 4))
  const all = Array.from({ length: yr - first + 2 }, (_, i) => first + i)
  const calendar = all.flatMap(occasions)
  const exclude = new Set([
    ...calendar.map((e) => e.date),
    ...all.flatMap((y) => Object.keys(holidays(y))),
  ])
  const lookup = new Map(days.map((d) => [d.date, d.n]))
  const upcoming = calendar.filter((e) => e.date >= today && e.date < addMonths(today, 13))
  return upcoming
    .filter((v, i) => upcoming.findIndex((e) => e.name === v.name) === i)
    .map((e) => {
      const past = calendar
        .filter((p) => p.name === e.name && p.date < today && lookup.has(p.date))
        .flatMap((p) => {
          const dates: string[] = []
          for (let i = 1; i <= 8 && dates.length < 4; i++) {
            const x = iso(p.date, -7 * i)
            if (lookup.has(x) && !exclude.has(x)) dates.push(x)
          }
          if (dates.length !== 4) return []
          const baseline = avg(dates.map((t) => lookup.get(t)!))
          const n = lookup.get(p.date)!
          return [{ date: p.date, n, baseline, dates }]
        })
      return {
        ...e,
        past,
        usual: past.length ? avg(past.map((p) => p.baseline)) : null,
        observed: past.length ? avg(past.map((p) => p.n)) : null,
      }
    })
}
export function largestChanges(
  d: Dataset,
  current: Map<number, { total: number }>,
  previous: Map<number, { total: number }>,
  limit = 3,
) {
  const items = d.types.map(([service], i) => ({
    service,
    n: current.get(i)?.total || 0,
    diff: (current.get(i)?.total || 0) - (previous.get(i)?.total || 0),
  }))
  const delta = items.reduce((n, x) => n + x.diff, 0)
  return items
    .filter((x) => x.diff && (!delta || Math.sign(x.diff) === Math.sign(delta)))
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    .slice(0, limit)
}
