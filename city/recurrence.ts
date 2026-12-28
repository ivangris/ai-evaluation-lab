import { iso, type Dataset, type Selection } from './data.ts'

export type Place = { lat: number; lon: number; name: string }
export type Spot = {
  id: string
  x: number
  y: number
  lat: number
  lon: number
  service: string
  counts: number[]
  active: number
  total: number
  districts: number[]
  peak: number
  days: number
  last: string
  first: string
}
export type WindowMonth = { key: string; start: string; end: string; partial: boolean }
export function monthsFor(d: Dataset, period = '12') {
  const last = iso(d.start, d.days.length - 1)
  const end = period === '2026' && last > '2026-12-31' ? '2026-12-31' : last
  const list: WindowMonth[] = []
  for (let i = 0; i < d.days.length; i++) {
    const date = iso(d.start, i)
    if (date > end) break
    const key = date.slice(0, 7)
    const m = list.at(-1)
    if (m && m.key === key) m.end = date
    else list.push({ key, start: date, end: date, partial: false })
  }
  for (const m of list) m.partial = !m.start.endsWith('-01') || !iso(m.end, 1).endsWith('-01')
  return period === 'all'
    ? list
    : period === '2026'
      ? list.filter((m) => m.key.startsWith('2026-'))
      : list.slice(period === '6' ? -6 : -12)
}
export const spotID = (d: Dataset, cell: { lat: number; lon: number }) =>
  Math.round((cell.lon - d.grid[1]) / d.grid[3]) + '-' + Math.round((cell.lat - d.grid[0]) / d.grid[2])
export function recurring(d: Dataset, f: Selection) {
  const months = monthsFor(d, f.hotSpan)
  const threshold = f.hotMin || 3
  const byMonth = new Map(months.map((m, i) => [m.key, i]))
  const matches = d.types.map(([s, g]) => (!f.group || g === f.group) && (!f.service || s === f.service))
  const [south, west, dy, dx] = d.grid
  const zone = d.city === 'elpaso' ? f.hotZone : undefined
  const byPair = new Map<number, Spot>()
  let mapped = 0,
    unmapped = 0
  d.days.forEach((row, i) => {
    const day = iso(d.start, i)
    const index = byMonth.get(day.slice(0, 7))
    if (index === undefined) return
    for (let j = 0; j < row.length; j += 6) {
      const type = row[j]
      if (!matches[type]) continue
      const district = d.districts?.[i][j / 6] || 0
      if (zone && district !== zone) continue
      const n =
        f.status === 'total'
          ? row[j + 3] + row[j + 4] + row[j + 5]
          : row[j + { closed: 3, open: 4, other: 5 }[f.status]]
      if (!n) continue
      const x = row[j + 1],
        y = row[j + 2]
      if (x < 0) {
        unmapped += n
        continue
      }
      mapped += n
      const key = (x * 10000 + y) * d.types.length + type
      let spot = byPair.get(key)
      if (!spot) {
        spot = {
          id: x + '-' + y,
          x,
          y,
          lat: south + dy * y,
          lon: west + dx * x,
          service: d.types[type][0],
          counts: months.map(() => 0),
          active: 0,
          total: 0,
          days: 0,
          last: '',
          first: day,
          districts: [],
          peak: 0,
        }
        byPair.set(key, spot)
      }
      if (!spot.counts[index]) spot.active++
      spot.total += n
      spot.counts[index] += n
      if (spot.counts[index] > spot.counts[spot.peak]) spot.peak = index
      if (spot.last !== day) spot.days++
      spot.last = day
      if (district && !spot.districts.includes(district)) spot.districts.push(district)
    }
  })
  // A map marker is one physical grid square, with one representative service.
  const best = new Map<string, Spot>()
  const order = (a: Spot, b: Spot) =>
    b.active - a.active ||
    b.total - a.total ||
    a.service.localeCompare(b.service) ||
    a.x - b.x ||
    a.y - b.y
  for (const s of byPair.values()) {
    const old = best.get(s.id)
    if (!old || order(s, old) < 0) best.set(s.id, s)
  }
  const list = Array.from(best.values())
    .filter((s) => s.active >= threshold)
    .sort(order)
  const monthScale = Math.max(1, ...list.map((s) => s.counts[s.peak]))
  return { months, list, best, mapped, unmapped, threshold, monthScale }
}
export type Recurring = ReturnType<typeof recurring>
export function nearby(s: Pick<Spot, 'lat' | 'lon' | 'id'>, places: Place[]) {
  let label = '',
    least = 2.5 ** 2
  const lonScale = Math.cos((s.lat * Math.PI) / 180) * 111.32
  for (const p of places) {
    const dy = (p.lat - s.lat) * 111.32
    if (dy * dy > least) continue
    const score = dy * dy + ((p.lon - s.lon) * lonScale) ** 2
    if (score < least) {
      least = score
      label = p.name
    }
  }
  return label ? 'Near ' + label : 'Cell ' + s.id
}
export const hotCsv = (d: Dataset, f: Selection, h: Recurring, selected?: Spot) => {
  const quote = (v: string | number) =>
    typeof v === 'number' ? v : '"' + (/^[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
  const lines = [
    [
      'City',
      'District filter',
      'Status filter',
      'Grid cell',
      'Center latitude',
      'Center longitude',
      'Service',
      'Active months',
      'Reports',
      'Month',
      'From',
      'Through',
      'Partial month',
      'Monthly reports',
      'Selected cell',
      'Qualifies',
    ].join(','),
  ]
  const rows = selected && selected.active < h.threshold ? [selected, ...h.list] : h.list
  for (const s of rows)
    h.months.forEach((m, i) =>
      lines.push(
        [
          d.city,
          f.hotZone || 'Citywide',
          f.status,
          s.id,
          s.lat.toFixed(5),
          s.lon.toFixed(5),
          s.service,
          s.active,
          s.total,
          m.key,
          m.start,
          m.end,
          String(m.partial),
          s.counts[i],
          String(selected?.id === s.id),
          String(s.active >= h.threshold),
        ]
          .map(quote)
          .join(','),
      ),
    )
  return lines.join('\r\n') + '\r\n'
}
export function exportHot(d: Dataset, f: Selection, h: Recurring) {
  const a = document.createElement('a')
  a.download = '311-' + d.city + '-hotspots-' + h.months[0].key + '-' + h.months.at(-1)!.key + '.csv'
  a.href = URL.createObjectURL(
    new Blob(['\ufeff', hotCsv(d, f, h, h.best.get(f.hotCell || '') || h.list[0])], {
      type: 'text/csv;charset=utf-8',
    }),
  )
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
