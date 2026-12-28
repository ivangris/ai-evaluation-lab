import { cities, iso, type Summary } from './data.ts'
import { spotID } from './recurrence.ts'

export type Stop = { id: string; lat: number; lon: number; open: number }
export type Area = { cells: Stop[]; open: number }
const fieldService =
  /\b(potholes?|overgrown|weeds|graffiti|streetlights?|street light|street (condition|defect|sweeping)|illegal dump(ing|site)|trash dumping|sidewalk (cleaning|repair|obstruction|and curb)|tree (pruning|trim|maintenance|removal)|traffic (signals?|signs?)|roadway repair|park maintenance|pavement failure|street name sign|scheduled yard waste|bulk collection|missed (heavy trash|garbage|recycling) pickup|arr - (bulk|brush|garbage|recycling)|litter receptacle maintenance|debris (on|in) street)\b/i
export function canPlan(s: Summary) {
  return (
    !s.prior &&
    ['open', 'total'].includes(s.f.status) &&
    fieldService.test(s.f.service) &&
    s.cells.some((c) => c.open > 0)
  )
}

// Rank field services by the same mapped open records that can become visit stops.
// Keep the reporting dates and group, allowing a switch from the current service.
export function fieldOptions(s: Summary) {
  if (s.prior || !['open', 'total'].includes(s.f.status)) return []
  const { d, f } = s
  const options = d.types.map(([name, group]) =>
    fieldService.test(name) && (!f.group || f.group === group) ? { name, open: 0, mapped: 0 } : null,
  )
  for (let i = f.start; i <= f.end; i++) {
    const rows = d.days[i] || []
    for (let k = 0; k < rows.length; k += 6) {
      const item = options[rows[k]]
      if (!item) continue
      item.open += rows[k + 4]
      if (rows[k + 1] >= 0) item.mapped += rows[k + 4]
    }
  }
  return options
    .filter((item) => item !== null)
    .filter((item) => item.mapped > 0)
    .sort((a, b) => b.mapped - a.mapped || a.name.localeCompare(b.name))
}

function miles(a: Stop, b: Stop) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lon - b.lon) * rad) / 2) ** 2
  return 2 * 3958.8 * Math.asin(Math.sqrt(h))
}

// Begin with the busiest remaining square. Visit nearby squares first, assigning
// each to only one group. A 1 mile search spans at most 4 cells per axis here.
export function groupAreas(s: Summary, max = 5) {
  if (!Number.isInteger(max) || max < 1 || max > 8) throw Error('Choose from one to eight stops')
  if (!canPlan(s)) return []
  const stops = s.cells
    .filter((c) => c.open > 0)
    .map(({ lat, lon, open }) => ({ lat, lon, open, id: spotID(s.d, { lat, lon }) }))
  const order = (a: Stop, b: Stop) => b.open - a.open || a.lat - b.lat || a.lon - b.lon
  const available = new Map(stops.map((c) => [c.id, c]))
  const areas: Area[] = []
  for (const first of stops.sort(order)) {
    if (!available.delete(first.id)) continue
    const [x, y] = first.id.split('-').map(Number)
    const options: { cell: Stop; distance: number }[] = []
    for (let i = x - 4; i <= x + 4; i++)
      for (let j = y - 4; j <= y + 4; j++) {
        const cell = available.get(i + '-' + j)
        if (!cell) continue
        const distance = miles(first, cell)
        if (distance <= 1) options.push({ cell, distance })
      }
    options.sort((a, b) => a.distance - b.distance || order(a.cell, b.cell))
    const cells = [first, ...options.slice(0, max - 1).map((o) => o.cell)]
    for (const cell of cells) available.delete(cell.id)
    areas.push({ cells, open: cells.reduce((sum, c) => sum + c.open, 0) })
  }
  return areas.sort((a, b) => b.open - a.open || b.cells.length - a.cells.length)
}

// Shortest open path through the selected centers, optionally starting at a
// specified cell. No assumptions about depots, streets, travel time or return.
export function visitOrder(cells: Stop[], start?: string) {
  const n = cells.length
  if (!n || n > 8) throw Error('Expected one to eight cells')
  const distances = cells.map((a) => cells.map((b) => miles(a, b)))
  const paths = new Map<number, { length: number; next: number }>()
  function best(i: number, remaining: number): { length: number; next: number } {
    const key = remaining * 8 + i
    const saved = paths.get(key)
    if (saved) return saved
    let length = remaining ? Infinity : 0,
      next = -1
    for (let j = 0; j < n; j++)
      if (remaining & (1 << j)) {
        const score = distances[i][j] + best(j, remaining ^ (1 << j)).length
        if (score < length) {
          length = score
          next = j
        }
      }
    const result = { length, next }
    paths.set(key, result)
    return result
  }
  let mask = (1 << n) - 1
  const indices = cells.map((_, i) => i).filter((i) => !start || cells[i].id === start)
  if (!indices.length) throw Error('Start outside the work area')
  const cost = (i: number) => best(i, mask ^ (1 << i)).length
  let i = indices.reduce((a, b) => (cost(b) < cost(a) ? b : a))
  const total = cost(i)
  const stops = []
  let previous = -1
  while (i >= 0) {
    stops.push({ ...cells[i], leg: previous < 0 ? 0 : distances[previous][i] })
    mask ^= 1 << i
    previous = i
    i = best(i, mask).next
  }
  return { stops, total }
}
export function visitCsv(s: Summary, route: ReturnType<typeof visitOrder>) {
  const quote = (v: string | number) =>
    typeof v === 'number' ? v : '"' + (/^\s*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
  const rows = route.stops.map((c, i) =>
    [
      cities[s.d.city].name,
      s.d.area || 'Citywide',
      s.f.service,
      iso(s.d.start, s.f.start),
      iso(s.d.start, s.f.end),
      i + 1,
      'Cell ' + c.id,
      Number(c.lat.toFixed(5)),
      Number(c.lon.toFixed(5)),
      c.open,
      Number(c.leg.toFixed(3)),
    ]
      .map(quote)
      .join(','),
  )
  return [
    'City,Area,Service,Created from,Created through,Visit order,500 m grid,Approximate center latitude,Approximate center longitude,Reports marked open,Straight-line miles since previous cell',
    ...rows,
    '',
  ].join('\r\n')
}
