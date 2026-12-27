// Extract only this dashboard's coverage from the open Protomaps planet build.
// Regenerate deliberately, independently of the daily service data.
import { PMTiles } from 'pmtiles'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { gzipSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
const source = process.argv[2] || 'https://build.protomaps.com/20261226.pmtiles'
const planet = new PMTiles(source)
const green = new Set(
  'park forest nature_reserve wood national_park wetland golf_course garden grass recreation_ground cemetery meadow scrub grassland'.split(
    ' ',
  ),
)
const project = (lon, lat) => [
  ((lon + 180) / 360) * 4096,
  (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 2048,
]
const areas = {
  dc: [-77.355, 38.69, -76.69, 39.11],
  elpaso: [-106.89, 31.5, -105.9, 32.18],
  sf: [-122.72, 37.57, -122.19, 37.95],
  austin: [-98.43, 29.88, -97.08, 30.7],
  houston: [-96.04, 29.39, -94.75, 30.29],
}
function read(tile, x, y) {
  const layers = new VectorTile(new PbfReader(new Uint8Array(tile.data))).layers
  const paths = ['', '', '', '', '', '', '', ''],
    places = []
  for (const key of ['landuse', 'water', 'boundaries', 'roads', 'places']) {
    const layer = layers[key]
    if (!layer) continue
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i),
        p = f.properties
      let index = -1
      if (key === 'landuse' && green.has(p.kind)) index = 0
      if (key === 'water') index = f.type === 3 ? 1 : 2
      if (key === 'boundaries' && ['region', 'country'].includes(p.kind)) index = 3
      if (key === 'roads') index = { minor_road: 4, major_road: 5, highway: 6, rail: 7 }[p.kind] ?? -1
      if (key === 'places' && p.name && f.type === 1) {
        const m = f.loadGeometry()[0][0]
        if (m.x >= 0 && m.y >= 0 && m.x < f.extent && m.y < f.extent)
          places.push([
            p['name:en'] || p.name,
            p.kind,
            p.population_rank || 0,
            p.min_zoom || 12,
            m.x,
            m.y,
          ])
      }
      if (index === -1) continue
      for (const part of f.loadGeometry()) {
        let a,
          b,
          line = ''
        for (const pt of part) {
          const x = Math.round(pt.x / 4),
            y = Math.round(pt.y / 4)
          if (a === x && b === y) continue
          line += line ? ' ' + x + ' ' + y : 'M' + x + ' ' + y
          a = x
          b = y
        }
        paths[index] += line
      }
    }
  }
  return [x, y, paths, places]
}
mkdirSync('city/public/streets', { recursive: true })
for (const [id, [w, s, e, n]] of Object.entries(areas)) {
  if (process.argv[3] && process.argv[3] !== id) continue
  const [x0, y0] = project(w, n),
    [x1, y1] = project(e, s),
    queue = [],
    tiles = []
  for (let x = Math.floor(x0); x <= x1; x++)
    for (let y = Math.floor(y0); y <= y1; y++) queue.push([x, y])
  console.log(id, queue.length)
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (queue.length) {
        const [x, y] = queue.shift()
        for (let attempt = 0; ; attempt++) {
          try {
            const t = await planet.getZxy(12, x, y)
            if (t) tiles.push(read(t, x, y))
            break
          } catch (e) {
            if (attempt >= 3) throw e
            await new Promise((r) => setTimeout(r, 1500))
          }
        }
      }
    }),
  )
  tiles.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out = gzipSync(JSON.stringify(tiles), { level: 9 })
  writeFileSync('city/public/streets/' + id + '.bin', out)
  console.log('Saved', id, tiles.length, out.length)
}
