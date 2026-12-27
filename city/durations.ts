import { iso, type Summary } from './data.ts'

// Inclusive upper bounds in hours. The independent offline validator checks every
// boundary against the producer. A code of -1 represents a closure we cannot time.
const limits = [
  0.25,
  0.5,
  ...Array.from({ length: 48 }, (_, i) => i + 1),
  ...Array.from({ length: 58 }, (_, i) => (i + 3) * 24),
  90 * 24,
  180 * 24,
  365 * 24,
  Infinity,
]
const groups: [number, string][] = [
  [24, '≤24 hours'],
  [72, '1–3 days'],
  [168, '3–7 days'],
  [336, '7–14 days'],
  [720, '14–30 days'],
  [Infinity, 'Over 30 days'],
]

function label(index: number) {
  const high = limits[index],
    low = limits[index - 1]
  if (index === 0) return '≤15 min'
  if (!Number.isFinite(high)) return 'Over 365 days'
  const [factor, units] =
    high <= 1
      ? ([60, 'min'] as const)
      : low >= 48
        ? ([1 / 24, 'days'] as const)
        : ([1, 'hours'] as const)
  return Math.round(low * factor) + '–' + Math.round(high * factor) + ' ' + units
}

/** Daily request cohorts are grouped by creation date, even if closed much later.
 * Quantiles show the interval containing the nearest rank, with no interpolation. */
export function durations(s: Summary) {
  const { d, f } = s
  if (!d.durations || d.area || f.status === 'open' || f.status === 'other') return null
  const allowed = d.types.map(
    ([name, group]) => (!f.service || f.service === name) && (!f.group || f.group === group),
  )
  const counts = limits.map(() => 0)
  const start = f.start - (s.prior ? s.days.length : 0)
  for (let j = start; j < start + s.days.length; j++) {
    const row: number[] = d.durations[j]
    if (!row) return null
    for (let i = 0; i < row.length; i += 3) {
      const code = row[i + 1]
      if (code >= 0 && allowed[row[i]]) counts[code] += row[i + 2]
    }
  }
  const closed = s.total.closed,
    measured = counts.reduce((sum, n) => sum + n, 0)
  if (measured > closed) return null
  const quantile = (fraction: number) => {
    if (!measured) return null
    let rank = Math.ceil(measured * fraction)
    for (let i = 0; i < counts.length; i++) {
      rank -= counts[i]
      if (rank <= 0) return label(i)
    }
    return null
  }
  let i = 0
  const bands = groups.map(([bound, label]) => {
    let count = 0
    while (i < limits.length && limits[i] <= bound) count += counts[i++]
    return { label, count }
  })
  return {
    measured,
    closed,
    missing: closed - measured,
    median: quantile(0.5),
    p90: quantile(0.9),
    over30: bands[bands.length - 1].count,
    within24: bands[0].count,
    bands,
  }
}

/** Age of requests currently marked open, using the last published intake day.
 * The status observation may follow that date. Creation age does not identify
 * continuous time spent open, initial response, or completion. */
export function openAges(s: Summary) {
  const { d, f, days } = s
  const last = d.days.length - 1
  const start = f.start - (s.prior ? days.length : 0)
  const asOf = iso(d.start, last)
  const open = s.total.open
  let over30 = 0,
    oldest: number | null = null
  const ageAt = (rank: number) => {
    for (let i = 0; i < days.length; i++) {
      rank -= days[i].open
      if (rank <= 0) return last - start - i
    }
    return 0
  }
  for (let i = 0; i < days.length; i++) {
    if (!days[i].open) continue
    const age = last - start - i
    if (oldest === null) oldest = age
    if (age > 30) over30 += days[i].open
  }
  const median = open ? (ageAt(Math.ceil(open / 2)) + ageAt(Math.floor(open / 2) + 1)) / 2 : null
  return { open, over30, median, oldest, asOf }
}
