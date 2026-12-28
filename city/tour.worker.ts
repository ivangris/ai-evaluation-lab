import { tours } from './tour'
import type { Graph } from './network'
import { binary } from './data'
self.onmessage = async ({ data: { url, stops, start } }) => {
  try {
    const graph = url ? await binary<Graph>(url) : undefined
    self.postMessage(tours(stops, graph, start))
  } catch {
    self.postMessage(tours(stops, undefined, start))
  }
}
