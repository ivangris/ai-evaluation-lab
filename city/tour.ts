import type { Stop } from './fieldPlan.ts'
import { roadNetwork, type Graph, type Point } from './network.ts'
export type Visit = Stop & {
  node?: number
  offset?: number
  meters: number
  seconds: number
  end: number
}
export type Tour = { visits: Visit[]; path: Point[]; meters: number; seconds: number }
export type Tours = { priority: Tour; planned: Tour; excluded: Stop[]; roadDate?: string }
type Location = Stop & { node?: number; offset?: number }

function separation(a: Point, b: Point) {
  const x = (a.lon - b.lon) * Math.cos(((a.lat + b.lat) * Math.PI) / 360),
    y = a.lat - b.lat
  return Math.sqrt(x * x + y * y) * 111195
}
function sequence(points: Location[], priority: boolean) {
  const n = points.length
  const used = new Uint8Array(n)
  const out = [points[0]]
  used[0] = 1
  for (let m = 1; m < n; m++) {
    const current = out[m - 1]
    let best = -1,
      min = Infinity
    for (let j = 1; j < n; j++) {
      if (used[j] || (priority && best >= 0 && points[j].open < points[best].open)) continue
      const d = separation(current, points[j])
      if (d < min || (priority && best >= 0 && points[j].open > points[best].open)) {
        best = j
        min = d
      }
    }
    used[best] = 1
    out.push(points[best])
  }
  return out
}
// Nearest first plus short 2-opt passes. Retain the same starting point for both alternatives.
function improve(route: Location[]) {
  for (let pass = 0; pass < 5; pass++) {
    let changed = false
    for (let i = 1; i < route.length - 1; i++) {
      const a = route[i - 1]
      for (let j = i + 1; j < Math.min(route.length, i + 100); j++) {
        const b = route[i],
          c = route[j],
          d = route[j + 1]
        if (
          separation(a, c) + (d ? separation(b, d) : 0) + 0.1 <
          separation(a, b) + (d ? separation(c, d) : 0)
        ) {
          for (let l = i, r = j; l < r; l++, r--) {
            const t = route[l]
            route[l] = route[r]
            route[r] = t
          }
          changed = true
        }
      }
    }
    if (!changed) break
  }
  return route
}

export function tours(raw: Stop[], graph?: Graph, start?: string): Tours {
  const network = graph && roadNetwork(graph)
  const excluded: Stop[] = [],
    points: Location[] = []
  for (const stop of raw) {
    const match = network ? network.snap(stop) : stop
    if (match) points.push(match)
    else excluded.push(stop)
  }
  if (!points.length) throw Error('No connected stops')
  points.sort(
    (a, b) =>
      Number(b.id === start) - Number(a.id === start) || b.open - a.open || a.id.localeCompare(b.id),
  )
  function measure(order: Location[]): Tour {
    const path: Point[] = [{ lat: order[0].lat, lon: order[0].lon }]
    let meters = 0,
      seconds = 0
    const visits = order.map((p, i) => {
      if (!i) return { ...p, meters: 0, seconds: 0, end: 0 }
      const from = order[i - 1]
      const leg = network
        ? network.journey(from.node!, p.node!)
        : { meters: separation(from, p), seconds: 0, path: [from, p] }
      meters += leg.meters
      seconds += leg.seconds
      for (let j = 1; j < leg.path.length; j++) path.push(leg.path[j])
      return { ...p, meters: leg.meters, seconds: leg.seconds, end: path.length - 1 }
    })
    return { path, visits, meters, seconds }
  }
  const priority = measure(sequence(points, true))
  const candidate = measure(improve(sequence(points, false)))
  return {
    priority,
    planned: candidate.meters < priority.meters ? candidate : priority,
    excluded,
    roadDate: graph?.date,
  }
}
