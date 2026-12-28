import type { Stop } from './fieldPlan.ts'
import type { DriveMatrix, DriveRoute } from './drivePlan.ts'

const server = 'https://routing.openstreetmap.de/routed-car'
type Location = { lat: number; lon: number }
type Waypoint = { location: [number, number]; name: string; distance: number }
export type RoadData = {
  matrix: DriveMatrix
  waypoints: Record<string, Location & { name: string; offset: number }>
  checked: string
}
const maxOffset = 350
const coordinates = (stops: Stop[]) =>
  stops.map((s) => s.lon.toFixed(5) + ',' + s.lat.toFixed(5)).join(';')
const radiuses = (n: number) => Array(n).fill(maxOffset).join(';')
const key = (stops: Stop[]) => coordinates(stops)
export function tableUrl(stops: Stop[]) {
  return (
    server +
    '/table/v1/driving/' +
    key(stops) +
    '?annotations=duration,distance&radiuses=' +
    radiuses(stops.length)
  )
}
function lineUrl(stops: Stop[]) {
  return (
    server +
    '/route/v1/driving/' +
    key(stops) +
    '?continue_straight=false&overview=full&geometries=geojson&radiuses=' +
    radiuses(stops.length)
  )
}

// All calls are user-initiated. Serialize and space calls across tabs where supported.
// Only these rounded, publicly displayed cell centers leave the dashboard.
let queue = Promise.resolve()
let next = 0
const cache = new Map<string, { at: number; value: unknown }>()
const wait = (n: number) => new Promise<void>((ok) => setTimeout(ok, n))
export const unavailable = 'Driving routes are unavailable. The grid plan is still available.'
async function request(url: string, signal: AbortSignal): Promise<any> {
  const read = async () => {
    signal.throwIfAborted()
    const entry = cache.get(url)
    if (entry && Date.now() - entry.at < 3600000) return entry.value
    try {
      next = Math.max(
        next,
        Math.min(Date.now() + 1200, Number(localStorage.getItem('cityscope-next-route')) || 0),
      )
    } catch {}
    if (next > Date.now()) await wait(next - Date.now())
    signal.throwIfAborted()
    next = Date.now() + 1150
    try {
      localStorage.setItem('cityscope-next-route', String(next))
    } catch {}
    const controller = new AbortController()
    const cancel = () => controller.abort()
    signal.addEventListener('abort', cancel, { once: true })
    const timer = setTimeout(cancel, 18000)
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'origin',
      })
      if (response.status === 429)
        throw Error('The free routing service is busy. Please wait before retrying.')
      if (response.status === 400)
        throw Error('No driveable route near one or more grid centers. Try a different work area.')
      if (!response.ok) throw Error(unavailable)
      const data = await response.json()
      if (data?.code !== 'Ok') throw Error(unavailable)
      if (cache.size >= 40) cache.delete(cache.keys().next().value!)
      cache.set(url, { at: Date.now(), value: data })
      return data
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
    }
  }
  const pending = queue.then(() =>
    navigator.locks ? navigator.locks.request('cityscope-osrm', { signal }, read) : read(),
  )
  queue = pending.then(
    () => undefined,
    () => undefined,
  )
  return pending
}

function validPosition(position: unknown): position is [number, number] {
  return (
    Array.isArray(position) &&
    position.length === 2 &&
    Number.isFinite(position[0]) &&
    Number.isFinite(position[1])
  )
}

export function readTable(
  data: { sources: Waypoint[]; destinations: Waypoint[] } & DriveMatrix,
  stops: Stop[],
): RoadData {
  const n = stops.length
  if (
    !Array.isArray(data?.sources) ||
    data.sources.length !== n ||
    !Array.isArray(data.destinations) ||
    data.destinations.length !== n
  )
    throw Error(unavailable)
  for (const matrix of [data.durations, data.distances]) {
    if (
      !Array.isArray(matrix) ||
      matrix.length !== n ||
      matrix.some(
        (r) =>
          !Array.isArray(r) ||
          r.length !== n ||
          r.some((v) => v !== null && (!Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER)),
      )
    )
      throw Error(unavailable)
  }
  const waypoints: RoadData['waypoints'] = {}
  for (const [i, point] of data.sources.entries()) {
    const s = stops[i]
    const dest = data.destinations[i]
    if (!validPosition(point?.location) || !validPosition(dest?.location)) throw Error(unavailable)
    const [lon, lat] = point.location
    if (
      Math.abs(s.lon - lon) > 0.01 ||
      Math.abs(s.lat - lat) > 0.01 ||
      !Number.isFinite(point.distance) ||
      point.distance < 0 ||
      point.distance > maxOffset + 1 ||
      dest.location[0] !== lon ||
      dest.location[1] !== lat
    )
      throw Error(unavailable)
    waypoints[s.id] = {
      lon,
      lat,
      name: typeof point.name === 'string' ? point.name.slice(0, 75) : '',
      offset: Math.round(point.distance),
    }
  }
  return {
    matrix: { durations: data.durations, distances: data.distances },
    waypoints,
    checked: new Date().toISOString(),
  }
}
export async function getRoads(stops: Stop[], signal: AbortSignal) {
  return readTable(await request(tableUrl(stops), signal), stops)
}
export function reorder(data: RoadData, base: Stop[], stops: Stop[]): DriveMatrix {
  const order = stops.map((x) => base.findIndex((y) => y.id === x.id))
  if (order.includes(-1)) throw Error('Work area changed')
  const matrix = (rows: DriveMatrix['durations']) => order.map((i) => order.map((j) => rows[i][j]))
  return { distances: matrix(data.matrix.distances), durations: matrix(data.matrix.durations) }
}
export function readLine(
  response: {
    routes: { geometry: { coordinates: [number, number][] }; distance: number; duration: number }[]
    waypoints: Waypoint[]
  },
  route: DriveRoute,
  points: RoadData['waypoints'],
) {
  const line = response?.routes?.[0],
    path = line?.geometry?.coordinates
  // Do not show a line for different waypoint snaps or a changed routing graph.
  if (
    !line ||
    !Array.isArray(path) ||
    path.length < 2 ||
    !Number.isFinite(line.distance) ||
    line.distance < 0 ||
    !Number.isFinite(line.duration) ||
    line.duration < 0 ||
    Math.abs(line.distance - route.meters) > Math.max(10, 0.015 * route.meters) ||
    Math.abs(line.duration - route.seconds) > Math.max(5, 0.015 * route.seconds) ||
    !Array.isArray(response.waypoints) ||
    response.waypoints.length !== route.stops.length
  )
    throw Error(unavailable)
  for (const [i, stop] of route.stops.entries()) {
    const road = points[stop.id]
    const snap = response.waypoints[i]?.location
    if (
      !road ||
      !validPosition(snap) ||
      Math.abs(road.lon - snap[0]) > 0.0001 ||
      Math.abs(road.lat - snap[1]) > 0.0001
    )
      throw Error(unavailable)
    // Compare the geometry endpoints to the actual snaps, allowing small
    // differences in coordinate rounding between the table and line responses.
    if (i === 0 || i === route.stops.length - 1) {
      const endpoint = path[i === 0 ? 0 : path.length - 1]
      if (
        !validPosition(endpoint) ||
        Math.abs(endpoint[0] - snap[0]) > 0.0001 ||
        Math.abs(endpoint[1] - snap[1]) > 0.0001
      )
        throw Error(unavailable)
    }
  }
  const origin = route.stops[0]
  return path.map((position) => {
    if (!validPosition(position)) throw Error(unavailable)
    const [lon, lat] = position
    if (Math.abs(origin.lat - lat) > 1 || Math.abs(origin.lon - lon) > 1) throw Error(unavailable)
    return { lon, lat }
  })
}
export async function getLine(route: DriveRoute, roads: RoadData, signal: AbortSignal) {
  const response = await request(lineUrl(route.stops), signal)
  return readLine(response, route, roads.waypoints)
}
