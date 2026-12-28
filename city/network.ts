import type { Stop } from './fieldPlan.ts'

export type Graph = { source: string; date: string; nodes: number[]; edges: number[] }
export type Point = { lon: number; lat: number }
export type Leg = { meters: number; seconds: number; path: Point[] }
export function roadNetwork(graph: Graph) {
  const { nodes, edges } = graph
  const n = nodes.length / 2
  const head = new Int32Array(n).fill(-1),
    next = new Int32Array(edges.length / 4)
  for (let i = 0; i < edges.length; i += 4) {
    next[i / 4] = head[edges[i]]
    head[edges[i]] = i
  }
  const point = (i: number) => ({ lon: nodes[2 * i] / 1e6, lat: nodes[2 * i + 1] / 1e6 })
  // Index roughly 500 m squares. Check neighbors before deciding whether a road is close enough.
  const grid = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    const key = Math.floor(nodes[2 * i] / 5000) * 100000 + Math.floor(nodes[2 * i + 1] / 5000)
    let b = grid.get(key)
    if (!b) {
      b = []
      grid.set(key, b)
    }
    b.push(i)
  }
  const snap = (s: Stop) => {
    const x = Math.floor(s.lon * 200),
      y = Math.floor(s.lat * 200)
    let id = -1,
      offset = Infinity
    for (let a = x - 1; a <= x + 1; a++)
      for (let b = y - 1; b <= y + 1; b++)
        for (const j of grid.get(a * 100000 + b) || []) {
          const m = Math.hypot(
            (nodes[j * 2] - s.lon * 1e6) * 0.0945,
            (nodes[j * 2 + 1] - s.lat * 1e6) * 0.1112,
          )
          if (m < offset) {
            offset = m
            id = j
          }
        }
    return id < 0 || offset > 350 ? null : { ...s, ...point(id), node: id, offset: Math.round(offset) }
  }
  // A* over directed streets. Reuse scratch buffers for every leg in the itinerary.
  const prev = new Int32Array(n),
    cost = new Float64Array(n),
    seen = new Uint32Array(n)
  const heap: number[] = [],
    scores: number[] = []
  let pass = 0
  function journey(source: number, target: number): Leg {
    pass++
    heap.length = scores.length = 0
    const tx = nodes[target * 2],
      ty = nodes[target * 2 + 1]
    function enqueue(i: number, meters: number, via: number) {
      cost[i] = meters
      seen[i] = pass
      prev[i] = via
      // Conservative distance bound, in meters, within the El Paso extract.
      const x = (nodes[i * 2] - tx) * 0.091,
        y = (nodes[i * 2 + 1] - ty) * 0.108
      const score = meters + Math.sqrt(x * x + y * y)
      let pos = heap.length
      while (pos > 0) {
        const parent = (pos - 1) >> 1
        if (scores[parent] <= score) break
        heap[pos] = heap[parent]
        scores[pos] = scores[parent]
        pos = parent
      }
      heap[pos] = i
      scores[pos] = score
    }
    enqueue(source, 0, -1)
    while (heap.length) {
      const i = heap[0],
        last = heap.pop()!,
        score = scores.pop()!
      if (i === target) {
        const path: Point[] = []
        let seconds = 0
        for (let j = target; ;) {
          path.push(point(j))
          if (j === source) break
          const via = prev[j]
          seconds += edges[via + 3]
          j = edges[via]
        }
        return { meters: cost[i], seconds, path: path.reverse() }
      }
      if (heap.length) {
        let p = 0,
          child = 1
        while (child < heap.length) {
          if (child + 1 < heap.length && scores[child + 1] < scores[child]) child++
          if (scores[child] >= score) break
          scores[p] = scores[child]
          heap[p] = heap[child]
          p = child
          child = 2 * p + 1
        }
        heap[p] = last
        scores[p] = score
      }
      for (let e = head[i]; e >= 0; e = next[e / 4]) {
        const j = edges[e + 1],
          meters = cost[i] + edges[e + 2]
        if (seen[j] !== pass || cost[j] > meters) enqueue(j, meters, e)
      }
    }
    throw Error('Road network disconnected')
  }
  return { snap, journey }
}
