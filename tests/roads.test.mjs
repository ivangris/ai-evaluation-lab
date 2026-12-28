import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drivePlan } from '../city/drivePlan.ts'
import { readLine, readTable, reorder, tableUrl, unavailable } from '../city/roads.ts'

// Local fixtures only. Column i and row i describe the same snapped waypoint.
// The fastest sequence differs from input order and includes two directed legs.
const stops = [
  { id: '41-12', lat: 31.810001, lon: -106.450001, open: 7 },
  { id: '43-12', lat: 31.810001, lon: -106.44, open: 4 },
  { id: '42-12', lat: 31.810001, lon: -106.445, open: 9 },
]
function table() {
  const sources = stops.map(({ lat, lon }, i) => ({
    location: [lon, lat + 0.0001],
    name: 'Street ' + (i + 1),
    distance: 11.14,
  }))
  return {
    sources,
    destinations: structuredClone(sources),
    durations: [
      [0, 120, 60],
      [null, 0, 80],
      [67, 65, 0],
    ],
    distances: [
      [0, 1200, 550],
      [null, 0, 780],
      [620, 590, 0],
    ],
  }
}
function lineFixture() {
  const data = table(),
    roads = readTable(data, stops)
  const route = drivePlan(stops, roads.matrix).optimized
  const waypoints = route.order.map((i) => data.sources[i])
  const coordinates = [
    waypoints[0].location,
    [-106.447, 31.811],
    waypoints[1].location,
    waypoints[2].location,
  ]
  const response = {
    waypoints,
    routes: [
      {
        geometry: { type: 'LineString', coordinates: structuredClone(coordinates) },
        duration: 125,
        distance: 1140,
      },
    ],
  }
  return { route, points: roads.waypoints, response }
}
const rejects = (fn) => assert.throws(fn, { message: unavailable })

test('road table request contains only rounded centers and routing parameters', () => {
  const url = new URL(tableUrl(stops))
  assert.ok(
    url.pathname.endsWith('/driving/-106.45000,31.81000;-106.44000,31.81000;-106.44500,31.81000'),
  )
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    annotations: 'duration,distance',
    radiuses: '350;350;350',
  })
  assert.equal(url.protocol, 'https:')
})
test('table reader preserves directed costs and missing legs, formats snap labels and offsets', () => {
  const data = table()
  data.sources[0].name = 'x'.repeat(90)
  data.sources[1].name = null
  const roads = readTable(data, stops)
  assert.deepEqual(roads.matrix, { durations: data.durations, distances: data.distances })
  assert.equal(roads.matrix.durations[1][0], null)
  assert.equal(roads.matrix.durations[0][1], 120)
  assert.equal(new Date(roads.checked).toISOString(), roads.checked)
  assert.deepEqual(roads.waypoints['41-12'], {
    lon: data.sources[0].location[0],
    lat: data.sources[0].location[1],
    offset: 11,
    name: 'x'.repeat(75),
  })
  assert.equal(roads.waypoints['43-12'].name, '')
})
test('table reader rejects wrong dimensions and invalid costs in either matrix', () => {
  const invalid = [
    (t) => t.sources.pop(),
    (t) => t.destinations.push(t.destinations[0]),
    (t) => {
      t.sources = null
    },
    (t) => {
      t.destinations = undefined
    },
  ]
  for (const key of ['durations', 'distances']) {
    invalid.push(
      (t) => {
        t[key] = null
      },
      (t) => t[key].shift(),
      (t) => t[key][0].push(0),
      (t) => {
        t[key][2] = null
      },
    )
    for (const bad of [NaN, Infinity, Number.MAX_VALUE, -0.1, '3', undefined])
      invalid.push((t) => {
        t[key][2][0] = bad
      })
  }
  for (const mutate of invalid) {
    const data = table()
    mutate(data)
    rejects(() => readTable(data, stops))
  }
})
test('table rejects invalid, distant or inconsistent source and destination snaps', () => {
  for (const key of ['sources', 'destinations']) {
    for (const invalid of [null, {}, { location: {} }, { location: null }, { location: [-106.45] }]) {
      const data = table()
      data[key][0] = invalid
      rejects(() => readTable(data, stops))
    }
  }
  for (const mutate of [
    (t) => {
      t.sources[0].distance = -1
    },
    (t) => {
      t.sources[1].distance = 352
    },
    (t) => {
      t.sources[2].distance = NaN
    },
    (t) => {
      t.sources[1].location = []
    },
    (t) => {
      t.destinations[2].location[1] += 0.001
    },
    (t) => {
      t.sources[0].location = t.destinations[0].location = [-106, 31.81]
    },
    (t) => {
      t.sources[0].location = t.destinations[0].location = [-106.45, 31.7]
    },
    (t) => {
      t.sources[1].location = t.destinations[1].location = [-106.44, NaN]
    },
  ]) {
    const data = table()
    mutate(data)
    rejects(() => readTable(data, stops))
  }
})
test('changing the start reindexes both matrix axes and preserves unavailable directions', () => {
  const data = readTable(table(), stops)
  const matrix = reorder(data, stops, [stops[1], stops[2], stops[0]])
  assert.deepEqual(matrix.durations, [
    [0, 80, null],
    [65, 0, 67],
    [120, 60, 0],
  ])
  assert.deepEqual(matrix.distances, [
    [0, 780, null],
    [590, 0, 620],
    [1200, 550, 0],
  ])
  assert.throws(() => reorder(data, stops, [{ ...stops[0], id: 'unrelated' }]), /Work area changed/)
})
test('line reader follows optimized waypoints and accepts small numeric differences', () => {
  const { route, points, response } = lineFixture()
  assert.deepEqual(route.order, [0, 2, 1])
  response.routes[0].distance += 5
  response.routes[0].duration -= 1
  response.waypoints[1].location[0] += 0.00001
  response.routes[0].geometry.coordinates[0][1] -= 0.00001
  response.routes[0].geometry.coordinates.at(-1)[0] += 0.00002
  const path = readLine(response, route, points)
  assert.deepEqual(
    path,
    response.routes[0].geometry.coordinates.map(([lon, lat]) => ({ lon, lat })),
  )
  assert.equal(path.length, 4)
})
test('line reader rejects missing geometry, invalid coordinates and distant vertices', () => {
  for (const mutate of [
    (r) => {
      r.routes = []
    },
    (r) => {
      r.routes[0].geometry = null
    },
    (r) => {
      r.routes[0].geometry.coordinates = null
    },
    (r) => {
      r.routes[0].geometry.coordinates = [[0, 0]]
    },
    (r) => {
      r.routes[0].geometry.coordinates[1] = null
    },
    ...[[Infinity, 31.8], [-106.4, NaN], [-100, 31.81], [-106.45, 33], ['-106.4', 31.8], [-106.4]].map(
      (point) => (r) => {
        r.routes[0].geometry.coordinates[1] = point
      },
    ),
  ]) {
    const { route, points, response } = lineFixture()
    mutate(response)
    rejects(() => readLine(response, route, points))
  }
})
test('line rejects reversed geometry or either endpoint disconnected from its snapped waypoint', () => {
  for (const mutate of [
    (path) => path.reverse(),
    (path) => {
      path[0][0] += 0.002
    },
    (path) => {
      path.at(-1)[1] -= 0.002
    },
    (path) => {
      path[0] = null
    },
    (path) => {
      path.at(-1)[1] = NaN
    },
  ]) {
    const { route, points, response } = lineFixture()
    mutate(response.routes[0].geometry.coordinates)
    rejects(() => readLine(response, route, points))
  }
})
test('line reader rejects absent and malformed waypoints without coercing missing coordinates', () => {
  for (const invalid of [
    null,
    {},
    { location: [] },
    { location: [-106.445, NaN] },
    { location: ['-106.445', 31.8101] },
  ]) {
    const { route, points, response } = lineFixture()
    response.waypoints[1] = invalid
    rejects(() => readLine(response, route, points))
  }
  const { route, points, response } = lineFixture()
  delete points[route.stops[1].id]
  rejects(() => readLine(response, route, points))
})
test('rounding tolerance never admits negative distances or driving times', () => {
  for (const key of ['distance', 'duration']) {
    const { route, points, response } = lineFixture()
    route.meters = route.seconds = 0
    response.routes[0].distance = response.routes[0].duration = 0
    response.routes[0][key] = -0.1
    rejects(() => readLine(response, route, points))
  }
})
test('line reader rejects changed visit order, changed snaps and inconsistent travel estimates', () => {
  for (const mutate of [
    (r) => r.waypoints.reverse(),
    (r) => r.waypoints.pop(),
    (r) => {
      r.waypoints[1].location[1] += 0.001
    },
    (r) => {
      r.waypoints[2].location[0] -= 0.001
    },
    (r) => {
      r.routes[0].distance += 18
    },
    (r) => {
      r.routes[0].duration -= 6
    },
    (r) => {
      r.routes[0].distance = NaN
    },
    (r) => {
      r.routes[0].duration = Infinity
    },
  ]) {
    const { route, points, response } = lineFixture()
    mutate(response)
    rejects(() => readLine(response, route, points))
  }
})
