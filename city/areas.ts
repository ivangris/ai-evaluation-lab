import { iso, type Dataset, type Selection } from './data.ts'
import { span, view, offset, dateWindow, type Analysis } from './findings.ts'

export type Boundaries = {
  url: string
  source: string
  checked: string
  features: {
    properties: { district: number; label: [number, number] }
    geometry: { type: 'Polygon'; coordinates: number[][][] }
  }[]
}
export const numbers = [1, 2, 3, 4, 5, 6, 7, 8]
export function districtCounts(d: Dataset, f: Selection) {
  const totals = Array(9).fill(0) as number[]
  if (!d.districts) throw Error('District assignments unavailable')
  const match = d.types.map(([s, g]) => (!f.service || s === f.service) && (!f.group || g === f.group))
  for (let i = f.start; i <= f.end; i++) {
    const row = d.days[i]
    for (let j = 0; j < row.length; j += 6)
      if (match[row[j]]) {
        const id = d.districts[i][j / 6]
        totals[id] +=
          f.status === 'total'
            ? row[j + 3] + row[j + 4] + row[j + 5]
            : row[j + { closed: 3, open: 4, other: 5 }[f.status]]
      }
  }
  return totals
}
export function districtPair(d: Dataset, id: number) {
  if (!d.districts || !numbers.includes(id)) throw Error('Invalid district')
  const parts = [0, 1].map((side): Dataset => ({
    ...d,
    area: side ? 'Other 7 districts' : 'District ' + id,
    count: 0,
    mapped: 0,
    days: d.days.map(() => []),
    districts: undefined,
  }))
  d.days.forEach((row, i) => {
    for (let j = 0; j < row.length; j += 6) {
      const code = d.districts![i][j / 6]
      if (!code) continue
      const dest = parts[code === id ? 0 : 1]
      const n = row[j + 3] + row[j + 4] + row[j + 5]
      dest.days[i].push(row[j], row[j + 1], row[j + 2], row[j + 3], row[j + 4], row[j + 5])
      dest.count += n
      if (row[j + 1] >= 0) dest.mapped += n
    }
  })
  return parts
}
export function districtStats(info: Analysis, choice?: number) {
  const {
    actual: { d, f },
    dates,
    reference,
    n,
  } = info
  const counts = districtCounts(d, f)
  const selected = numbers.includes(choice || 0)
    ? choice!
    : numbers.slice().sort((a, b) => counts[b] - counts[a])[0]
  const parts = districtPair(d, selected)
  const [local, rest] = parts.map((part) => view(part, f, dates))
  const length = Math.min(30, Math.floor(n / 2))
  const recent = reference ? dates : span(iso(dates.end, 1 - length), length)
  const prior = reference ? dateWindow(reference) : span(iso(recent.start, -length), length)
  const available = !!reference || length >= 7
  const compare = parts.map((part) => {
    const current = available ? view(part, f, recent) : null
    const previous = available ? view(part, f, prior) : null
    const all = view(part, { ...f, service: '', group: '' }, dates).total.total
    return { current, previous, all }
  })
  const services = d.types
    .map(([name], i) => {
      const here = local.byType.get(i)?.total || 0,
        there = rest.byType.get(i)?.total || 0
      const [a, b] = compare.map((s) => ({
        now: s.current?.byType.get(i)?.total || 0,
        was: s.previous?.byType.get(i)?.total || 0,
      }))
      const share = compare[0].all ? here / compare[0].all : 0
      const other = compare[1].all ? there / compare[1].all : 0
      return { name, here, there, a, b, gap: 100 * (share - other) }
    })
    .filter((t) => t.here || t.there || t.a.was)
    .sort((a, b) => b.here - a.here || b.there - a.there)
  const opposed = services
    .filter(
      ({ a, b }) =>
        Math.min(a.was, b.was) >= 5 &&
        Math.abs(a.now - a.was) >= 3 &&
        (a.now - a.was) * (b.now - b.was) < 0,
    )
    .sort((x, y) => Math.abs(y.a.now - y.a.was) - Math.abs(x.a.now - x.a.was))[0]
  const distinctive = services
    .filter((t) => t.here >= 5 && t.gap > 0 && compare[1].all)
    .sort((x, y) => y.gap - x.gap)[0]
  return {
    citywide: info.actual,
    counts,
    selected,
    local,
    rest,
    services,
    compare,
    opposed,
    distinctive,
    available,
    prior,
    recent,
    days: offset(dates.start, dates.end) + 1,
  }
}
export type AreaReport = ReturnType<typeof districtStats>
