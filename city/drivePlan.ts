import { cities, iso, type Summary } from './data.ts'
import type { Stop } from './fieldPlan.ts'

type Matrix = readonly (readonly (number | null)[])[]
/** Directed costs indexed [from][to] in visitOrder(...).stops order.
 * Values are seconds and meters. A null cost makes that direction unavailable. */
export type DriveMatrix = { durations: Matrix; distances: Matrix }
export type DriveOptions = {
  baseline?: 'straight' | 'volume'
  objective?: 'time' | 'distance'
}
type Cost = { seconds: number; meters: number }
export type DriveLeg = Cost & { from: number; to: number }
export type DriveRoute = Cost & { order: number[]; stops: Stop[]; legs: DriveLeg[] }
export type DrivePlan = {
  comparison: 'straight' | 'volume'
  objective: 'time' | 'distance'
  baseline: DriveRoute | null
  optimized: DriveRoute | null
  /** Baseline minus optimized. Negative means an increase. */
  savings: Cost | null
}

// Different orders of addition can introduce a few ulps of roundoff.
function difference(a: number, b: number) {
  const delta = a - b
  return Math.abs(delta) <= 16 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)) ? 0 : delta
}

function validate(matrix: Matrix, n: number) {
  if (!Array.isArray(matrix) || matrix.length !== n) throw Error('Expected one matrix row per stop')
  for (const row of matrix) {
    if (!Array.isArray(row) || row.length !== n) throw Error('Expected square driving matrices')
    for (const cost of row)
      if (cost !== null && (!Number.isFinite(cost) || cost < 0 || cost > Number.MAX_SAFE_INTEGER))
        throw Error('Expected nonnegative road costs or null for unavailable legs')
  }
}

/** Each order starts at the first supplied stop and ends at its last visit.
 * Both use the same road legs, including for the straight-line order benchmark.
 * No return journey, depot travel, waiting or service time is assumed. */
export function drivePlan(
  stops: readonly Stop[],
  matrix: DriveMatrix,
  options: DriveOptions = {},
): DrivePlan {
  const { baseline: comparison = 'straight', objective = 'time' } = options
  if (!['straight', 'volume'].includes(comparison) || !['time', 'distance'].includes(objective))
    throw Error('Unknown road comparison or objective')
  const n = stops.length
  if (n < 1 || n > 8 || new Set(stops.map((s) => s.id)).size !== n)
    throw Error('Expected one to eight distinct stops')
  const cells = stops.map(({ id, lat, lon, open }) => {
    if (
      !id ||
      !Number.isFinite(lat) ||
      Math.abs(lat) > 90 ||
      !Number.isFinite(lon) ||
      Math.abs(lon) > 180 ||
      !Number.isSafeInteger(open) ||
      open < 0
    )
      throw Error('Invalid stop')
    // Drop any preexisting straight-line leg values when changing order.
    return { id, lat, lon, open }
  })
  validate(matrix.durations, n)
  validate(matrix.distances, n)
  const edges = cells.map((_, from) =>
    cells.map((_, to) => {
      const seconds = matrix.durations[from][to],
        meters = matrix.distances[from][to]
      return seconds === null || meters === null ? null : { from, to, seconds, meters }
    }),
  )
  const tail = cells.map((_, i) => i).slice(1)
  if (comparison === 'volume') tail.sort((a, b) => cells[b].open - cells[a].open || a - b)
  function route(order: number[]): DriveRoute | null {
    const legs: DriveLeg[] = []
    let seconds = 0,
      meters = 0
    for (let i = 1; i < order.length; i++) {
      const leg = edges[order[i - 1]][order[i]]
      if (!leg) return null
      legs.push(leg)
      seconds += leg.seconds
      meters += leg.meters
    }
    return { order, legs, stops: order.map((i) => cells[i]), seconds, meters }
  }
  // Held–Karp for an open path with a fixed start. Equal primary costs favor
  // the other metric. Equal costs on both retain the benchmark's visit order.
  const primary = objective === 'time' ? 'seconds' : 'meters'
  const secondary = objective === 'time' ? 'meters' : 'seconds'
  type Path = Cost & { order: number[] }
  const memo = new Map<number, Path | null>()
  function solve(from: number, remaining: number): Path | null {
    const key = remaining * n + from
    const saved = memo.get(key)
    if (saved !== undefined) return saved
    if (!remaining) return { order: [from], seconds: 0, meters: 0 }
    let best: Path | null = null
    for (const to of tail) {
      const bit = 1 << to
      const leg = edges[from][to]
      if (!(remaining & bit) || !leg) continue
      const rest = solve(to, remaining ^ bit)
      if (!rest) continue
      const cost = { seconds: leg.seconds + rest.seconds, meters: leg.meters + rest.meters }
      if (
        !best ||
        (difference(cost[primary], best[primary]) || difference(cost[secondary], best[secondary])) < 0
      )
        best = { ...cost, order: [from, ...rest.order] }
    }
    memo.set(key, best)
    return best
  }
  const baseline = route([0, ...tail])
  const path = solve(0, (1 << n) - 2)
  const optimized = path ? route(path.order) : null
  const savings =
    baseline && optimized
      ? {
          seconds: difference(baseline.seconds, optimized.seconds),
          meters: difference(baseline.meters, optimized.meters),
        }
      : null
  return { comparison, objective, baseline, optimized, savings }
}

const quote = (value: number | string) =>
  typeof value === 'number'
    ? value
    : '"' + (/^\s*[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
const miles = (meters: number) => Number((meters / 1609.344).toFixed(5))
export function driveCsv(s: Summary, plan: DrivePlan, source = '') {
  const rows = [
    'City,Area,Service,Created from,Created through,Network source and date,Benchmark order,Optimization objective,Plan,Visit order,500 m grid,Approximate center latitude,Approximate center longitude,Reports marked open,Estimated driving seconds from previous cell,Estimated driving miles from previous cell,Estimated route seconds,Estimated route miles,Estimated seconds saved vs benchmark,Estimated miles saved vs benchmark',
  ]
  for (const kind of ['baseline', 'optimized'] as const) {
    const route = plan[kind]
    if (!route) continue
    route.stops.forEach((c, i) => {
      const leg = route.legs[i - 1]
      // Write each total and signed difference once, on the final visit.
      const last = i === route.stops.length - 1
      const delta = last && kind === 'optimized' ? plan.savings : null
      rows.push(
        [
          cities[s.d.city].name,
          s.d.area || 'Citywide',
          s.f.service,
          iso(s.d.start, s.f.start),
          iso(s.d.start, s.f.end),
          source,
          plan.comparison === 'straight'
            ? 'Straight-line order'
            : 'Most open reports first after fixed start',
          plan.objective === 'time' ? 'Least driving time' : 'Least distance on available road legs',
          kind,
          i + 1,
          'Cell ' + c.id,
          Number(c.lat.toFixed(5)),
          Number(c.lon.toFixed(5)),
          c.open,
          leg?.seconds ?? 0,
          miles(leg?.meters ?? 0),
          last ? Number(route.seconds.toFixed(6)) : '',
          last ? miles(route.meters) : '',
          delta ? Number(delta.seconds.toFixed(6)) : '',
          delta ? miles(delta.meters) : '',
        ]
          .map(quote)
          .join(','),
      )
    })
  }
  return rows.join('\r\n') + '\r\n'
}
