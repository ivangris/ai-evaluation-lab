import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import { Expand, LocateFixed, Minus, Plus, X, ChevronDown, Layers3, MapPin } from 'lucide-react'
import { binary, cities, num, type Summary, type City } from './data'
import { spotID } from './recurrence'
import type { Boundaries } from './areas'

export type Tile = [number, number, string[], [string, string, number, number, number, number][]]
type Point = { x: number; y: number; value: number; rows: number[] }
const atlas = new Map<City, Promise<Tile[]>>()
const paths = new WeakMap<Tile, Path2D[]>()
export function getTiles(city: City) {
  if (!atlas.has(city))
    atlas.set(
      city,
      binary<Tile[]>('./streets/' + city + '.bin').catch((e) => {
        atlas.delete(city)
        throw e
      }),
    )
  return atlas.get(city)!
}
// The road hierarchy, labels and data layers share a palette across all
// Leaflet canvases. Keep the underlying tile geometry cached on theme changes.
const daylight = {
  land: '#edf0f3',
  park: '#cfe6d7',
  water: '#a5d2f3',
  rail: '#c5cbd5',
  street: '#fff',
  avenueEdge: '#d3d9e1',
  avenue: '#fff',
  highwayEdge: '#c5cdd8',
  highway: '#fff',
  boundary: '#9997ad',
  labelHalo: 'rgba(255,255,255,.94)',
  city: '#27324a',
  town: '#495469',
  district: '#687383',
  clusterHalo: 'rgba(98,64,232,.16)',
  cluster: '#6643e4',
  clusterEdge: '#fff',
  count: '#fff',
  area: '#6641ea',
  areaEdge: '#5b4ec6',
  selection: '#3216a5',
  path: '#5133ce',
  pathEdge: '#fff',
  spots: ['#6556d5a1', '#7346e2da', '#d33d9ee0', '#f6573cea'],
  spotEdge: '#ffffffaa',
  spotBorder: '#352181',
  spotHalo: '#35156235',
  spotRing: '#251559',
  spotCenter: '#fff',
  active: '#ff6a2e',
  inactive: '#a9afbc',
  heat: [
    [82, 76, 243],
    [87, 59, 234],
    [127, 54, 240],
    [204, 55, 203],
    [248, 78, 122],
    [255, 118, 63],
    [255, 182, 54],
    [255, 226, 78],
  ],
}
const night: typeof daylight = {
  land: '#101a2c',
  park: '#153636',
  water: '#194767',
  rail: '#405167',
  street: '#263750',
  avenueEdge: '#112035',
  avenue: '#384e6a',
  highwayEdge: '#122039',
  highway: '#516483',
  boundary: '#68758e',
  labelHalo: 'rgba(9,16,31,.96)',
  city: '#f5f7ff',
  town: '#d3dff1',
  district: '#a5b7ce',
  clusterHalo: '#a790ff36',
  cluster: '#ae9dff',
  clusterEdge: '#171c3e',
  count: '#151335',
  area: '#9680ff',
  areaEdge: '#a49be4',
  selection: '#ffffff',
  path: '#b89fff',
  pathEdge: '#10132d',
  spots: ['#7c83eacb', '#ad83fff2', '#ff72baf2', '#ff7955f7'],
  spotEdge: '#131c3bbf',
  spotBorder: '#e2d9ff',
  spotHalo: '#c8b7ff54',
  spotRing: '#fff',
  spotCenter: '#170f39',
  active: '#ff934d',
  inactive: '#8393ad',
  heat: [
    [99, 100, 239],
    [117, 88, 246],
    [134, 87, 251],
    [189, 87, 241],
    [255, 85, 160],
    [255, 132, 76],
    [255, 188, 71],
    [255, 230, 107],
  ],
}
export const mapPalette = () => (document.documentElement.dataset.theme === 'dark' ? night : daylight)
export function watchMapPalette(repaint: () => void) {
  window.addEventListener('cityscope-theme', repaint)
  return () => window.removeEventListener('cityscope-theme', repaint)
}
function paintHeat(c: CanvasRenderingContext2D, pts: Point[], w: number, h: number, radius: number) {
  const ramp = mapPalette().heat
  const a = document.createElement('canvas')
  a.width = Math.ceil(w)
  a.height = Math.ceil(h)
  const ctx = a.getContext('2d', { willReadFrequently: true })!
  const dot = document.createElement('canvas')
  const r = Math.round(radius)
  dot.width = dot.height = r * 2
  const d = dot.getContext('2d')!,
    g = d.createRadialGradient(r, r, 0, r, r, r)
  for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, 'rgba(0,0,0,' + Math.exp((-i * i) / 20) + ')')
  d.fillStyle = g
  d.fillRect(0, 0, 2 * r, 2 * r)
  const scale = Math.max(
    1,
    pts.reduce((n, p) => Math.max(p.value, n), 0),
  )
  for (const p of pts) {
    ctx.globalAlpha = Math.min(0.92, 0.62 * Math.pow(p.value / scale, 0.64))
    ctx.drawImage(dot, Math.round(p.x) - r, Math.round(p.y) - r)
  }
  const pixels = ctx.getImageData(0, 0, w, h),
    data = pixels.data,
    hist = new Uint32Array(256)
  let area = 0
  for (let i = 3; i < data.length; i += 4)
    if (data[i] > 3) {
      hist[data[i]]++
      area++
    }
  let top = 255,
    amount = 0
  while (top > 4 && amount < area * 0.008) {
    amount += hist[top]
    top--
  }
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    const t = Math.min(1, data[i + 3] / Math.max(15, top)),
      p = t * 6.99,
      ix = Math.floor(p),
      f = p - ix
    for (let j = 0; j < 3; j++) data[i + j] = ramp[ix][j] * (1 - f) + ramp[ix + 1][j] * f
    data[i + 3] = 224 * Math.min(1, t * 2.6) ** 0.86
  }
  ctx.putImageData(pixels, 0, 0)
  c.drawImage(a, 0, 0)
}
export function draw(
  map: L.Map,
  canvas: HTMLCanvasElement,
  tiles: Tile[],
  summary: Pick<Summary, 'd' | 'cells'>,
  heat: boolean,
) {
  const { x: w, y: h } = map.getSize()
  if (!w || !h) return []
  L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]))
  const ratio = Math.min(2, devicePixelRatio || 1)
  canvas.width = w * ratio
  canvas.height = h * ratio
  canvas.style.width = w + 'px'
  canvas.style.height = h + 'px'
  const c = canvas.getContext('2d')!
  c.scale(ratio, ratio)
  const ink = mapPalette()
  c.fillStyle = ink.land
  c.fillRect(0, 0, w, h)
  const size = map.getZoomScale(map.getZoom(), 12) * 256
  const origin = map.getPixelOrigin().add(map.containerPointToLayerPoint([0, 0]))
  const labels: [number, number, string, number][] = []
  for (const tile of tiles) {
    const [x, y, geo, names] = tile,
      left = x * size - origin.x,
      top = y * size - origin.y
    if (left > w || top > h || left + size < 0 || top + size < 0) continue
    if (!paths.has(tile))
      paths.set(
        tile,
        geo.map((g) => new Path2D(g)),
      )
    const layers = paths.get(tile)!
    c.save()
    c.translate(left, top)
    const unit = size / 1024
    c.scale(unit, unit)
    c.beginPath()
    c.rect(-0.5, -0.5, 1025, 1025)
    c.clip()
    c.fillStyle = ink.park
    c.fill(layers[0])
    c.fillStyle = ink.water
    c.fill(layers[1])
    const stroke = (i: number, width: number, color: string) => {
      c.strokeStyle = color
      c.lineWidth = width / unit
      c.stroke(layers[i])
    }
    const k = Math.min(2.2, Math.max(0.82, Math.sqrt(size / 160)))
    stroke(2, 1.1, ink.water)
    stroke(7, 0.55, ink.rail)
    stroke(4, 0.84 * k, ink.street)
    stroke(5, 2.4 * k, ink.avenueEdge)
    stroke(5, 1.5 * k, ink.avenue)
    stroke(6, 3.6 * k, ink.highwayEdge)
    stroke(6, 2.35 * k, ink.highway)
    c.setLineDash([4 / unit, 3 / unit])
    stroke(3, 1.1, ink.boundary)
    c.restore()
    for (const [name, kind, pop, , mx, my] of names) {
      if (name.length > 26) continue
      const main = summary.d.city === 'dc' ? 'Washington' : cities[summary.d.city].name
      const weight =
        name === main ? 30 : kind === 'locality' ? Math.min(14, pop + 4) : kind === 'macrohood' ? 4 : 1
      labels.push([left + (unit * mx) / 4, top + (unit * my) / 4, name, weight])
    }
  }
  const points: Point[] = []
  const pixels =
    map.project([cities[summary.d.city].lat, 0]).y -
    map.project([cities[summary.d.city].lat + 0.00449, 0]).y
  const grid = new Map<string, Point>()
  summary.cells.forEach((p, i) => {
    const pt = map.project([p.lat, p.lon]).subtract(origin)
    if (pt.x < -45 || pt.x > w + 45 || pt.y < -45 || pt.y > h + 45) return
    if (heat) {
      points.push({ x: pt.x, y: pt.y, value: p.total, rows: [i] })
      return
    }
    const key = Math.floor(pt.x / 48) + ',' + Math.floor(pt.y / 48)
    if (!grid.has(key)) grid.set(key, { x: 0, y: 0, value: 0, rows: [] })
    const obj = grid.get(key)!
    obj.x += pt.x * p.total
    obj.y += pt.y * p.total
    obj.value += p.total
    obj.rows.push(i)
  })
  if (heat) paintHeat(c, points, w, h, Math.max(13, Math.min(36, pixels * 1.65)))
  const taken: number[][] = []
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  for (const [x, y, name, weight] of labels.sort((a, b) => b[3] - a[3])) {
    const large = weight >= 15,
      local = weight >= 6
    const text = local ? name : name.toUpperCase()
    c.font =
      (large ? '750 17px' : local ? '650 12px' : '550 9.5px') + ' Inter Variable, Arial, sans-serif'
    const half = c.measureText(text).width / 2
    if (x - half < 3 || x + half > w - 3 || y < 10 || y > h - 10) continue
    if (
      taken.some(
        ([a, b, r]) =>
          Math.abs(a - x) < half + r + (local ? 20 : 36) && Math.abs(b - y) < (local ? 32 : 42),
      )
    )
      continue
    taken.push([x, y, half])
    c.lineWidth = large ? 3.5 : 2.8
    c.lineJoin = 'round'
    c.strokeStyle = ink.labelHalo
    c.strokeText(text, x, y)
    c.fillStyle = large ? ink.city : local ? ink.town : ink.district
    c.fillText(text, x, y)
  }
  if (!heat)
    for (const obj of grid.values()) {
      obj.x /= obj.value
      obj.y /= obj.value
      points.push(obj)
      const radius = Math.min(21, 8 + Math.log10(obj.value) * 3.6)
      c.fillStyle = ink.clusterHalo
      c.beginPath()
      c.arc(obj.x, obj.y, radius + 4, 0, Math.PI * 2)
      c.fill()
      c.beginPath()
      c.arc(obj.x, obj.y, radius, 0, Math.PI * 2)
      c.fillStyle = ink.cluster
      c.fill()
      c.strokeStyle = ink.clusterEdge
      c.lineWidth = 1.4
      c.stroke()
      c.fillStyle = ink.count
      c.font = 'bold 11px Inter Variable, sans-serif'
      c.fillText(String(obj.value), obj.x, obj.y)
    }
  return points
}
export function RequestMap({
  summary,
  large = false,
  onExpand,
  hotspot = false,
  allowDistricts = true,
  areas,
  mode,
  setMode,
}: {
  summary: Summary
  large?: boolean
  onExpand?: () => void
  hotspot?: boolean
  allowDistricts?: boolean
  areas?: { boundaries: Boundaries; selected: number; counts: number[]; choose: (id: number) => void }
  mode: string
  setMode: (s: string) => void
}) {
  const host = useRef<HTMLDivElement>(null),
    instance = useRef<L.Map | null>(null)
  const [loading, setLoading] = useState('Loading streets…')
  const [selected, pick] = useState<Point | null>(null)
  const [hover, hint] = useState<Point | null>(null)
  const city = summary.d.city,
    heat = mode === 'Heatmap'
  const active = useRef({ summary, heat })
  const focusTop = useRef(() => {})
  const reset = () => {
    const m = instance.current,
      city = cities[summary.d.city]
    if (!m) return
    if (areas) {
      const bounds = L.latLngBounds([31.6224, -106.636], [32.0015, -106.199])
      const zoom = m.getBoundsZoom(bounds, false, L.point(38, 34))
      m.setMinZoom(zoom - 0.38)
      m.setView(bounds.getCenter(), zoom, { animate: false })
      return
    }
    const zoom = Math.log2(
      (((40075 * Math.cos((city.lat * Math.PI) / 180)) / city.height) *
        Math.min(m.getSize().y, m.getSize().x * 1.13)) /
        256,
    )
    m.setMinZoom(zoom - 0.38)
    m.setView([city.lat, city.lon], zoom, { animate: false })
  }
  useEffect(() => {
    const el = host.current!,
      p = cities[city]
    const map = L.map(el, {
      zoomControl: false,
      attributionControl: false,
      zoomSnap: 0,
      zoomDelta: 0.65,
      zoomAnimation: false,
      fadeAnimation: false,
      scrollWheelZoom: large,
      maxZoom: 14.9,
      keyboard: true,
      maxBoundsViscosity: 1,
    })
    instance.current = map
    const k = (p.height * 0.83) / 111
    map.setMaxBounds([
      [p.lat - k, p.lon - k * 1.85],
      [p.lat + k, p.lon + k * 1.85],
    ])
    const canvas = document.createElement('canvas')
    canvas.className = 'leaflet-layer'
    canvas.style.pointerEvents = 'none'
    map.getPanes().overlayPane.appendChild(canvas)
    let current = true,
      tiles: Tile[] = [],
      pts: Point[] = []
    const repaint = () => {
      pts = draw(
        map,
        canvas,
        tiles,
        areas ? { ...active.current.summary, cells: [] } : active.current.summary,
        active.current.heat,
      )
    }
    const stopWatching = watchMapPalette(repaint)
    const paint = () => {
      pick(null)
      hint(null)
      repaint()
    }
    const nearest = (pt: L.Point) => {
      let min = active.current.heat ? 22 : 23,
        result: Point | null = null
      for (const p of pts) {
        const dist = Math.hypot(p.x - pt.x, p.y - pt.y)
        if (dist < min) {
          min = dist
          result = p
        }
      }
      return result
    }
    map.on('moveend redraw', paint)
    focusTop.current = () => {
      const cell = active.current.summary.cells[0]
      if (!cell) return
      map.setView([cell.lat, cell.lon], 14.6, { animate: false })
      paint()
      const hit = pts.find((p) => p.rows.includes(0))
      if (hit) pick(hit)
    }
    map.on('click', (e) => {
      pick(nearest(e.containerPoint))
      hint(null)
    })
    map.on('mousemove', (e) => {
      const p = nearest(e.containerPoint)
      el.style.cursor = p ? 'pointer' : ''
      hint(p)
    })
    map.on('mouseout movestart', () => {
      hint(null)
    })
    reset()
    setLoading('Loading streets…')
    getTiles(city)
      .then((data) => {
        if (current) {
          tiles = data
          paint()
          setLoading('')
        }
      })
      .catch(() => {
        if (current) setLoading('Street layer unavailable')
      })
    let size = el.clientWidth
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false })
      if (size !== el.clientWidth) {
        reset()
        size = el.clientWidth
      }
      paint()
    })
    observer.observe(el)
    return () => {
      current = false
      stopWatching()
      observer.disconnect()
      map.remove()
      instance.current = null
    }
  }, [city, large, !!areas])
  useEffect(() => {
    const map = instance.current
    if (!areas || !map) return
    const group = L.layerGroup().addTo(map)
    const polygons: { poly: L.Polygon; selected: boolean }[] = []
    function colors(selected: boolean) {
      const ink = mapPalette()
      return { color: selected ? ink.selection : ink.areaEdge, fillColor: ink.area }
    }
    const max = Math.max(1, ...areas.counts.slice(1))
    for (const feature of areas.boundaries.features) {
      const { district: id, label } = feature.properties
      const selected = areas.selected === id
      const opacity = 0.13 + (0.48 * areas.counts[id]) / max
      const poly = L.polygon(
        feature.geometry.coordinates.map((ring) => ring.map(([lng, lat]) => L.latLng(lat, lng))),
        {
          weight: selected ? 3 : 1.6,
          ...colors(selected),
          fillOpacity: opacity,
          className: 'area-boundary d' + id,
          smoothFactor: 0.45,
        },
      ).addTo(group)
      polygons.push({ poly, selected })
      const title = 'District ' + id + ' · ' + num(areas.counts[id]) + ' requests'
      const select = () => areas.choose(id)
      poly
        .bindTooltip(title, { sticky: true })
        .on('click', select)
        .on('mouseover', () => poly.setStyle({ fillOpacity: Math.min(0.85, opacity + 0.17) }))
        .on('mouseout', () => poly.setStyle({ fillOpacity: opacity }))
      L.marker(label, {
        title,
        alt: title,
        keyboard: true,
        icon: L.divIcon({
          html: String(id),
          iconSize: [29, 29],
          className: 'district-number' + (selected ? ' active' : ''),
        }),
      })
        .addTo(group)
        .on('click', select)
      if (selected) poly.bringToFront()
    }
    const stopWatching = watchMapPalette(() => {
      for (const { poly, selected } of polygons) poly.setStyle(colors(selected))
    })
    return () => {
      stopWatching()
      map.removeLayer(group)
    }
  }, [areas, large])
  useEffect(() => {
    active.current = { summary, heat }
    instance.current?.fire('redraw')
  }, [heat, summary])
  const byType = new Map<number, number>()
  if (selected)
    for (const row of selected.rows)
      for (const [i, n] of summary.cells[row]?.types || []) byType.set(i, (byType.get(i) || 0) + n)
  return (
    <section className={'panel map-card ' + (large ? 'large-map' : '')}>
      <div className="panel-head">
        <h2>{areas ? 'Council districts' : 'Request map'}</h2>
        <div className="actions">
          {areas ? (
            <span className="area-key">
              Fewer <i /> More
            </span>
          ) : (
            <label className="small select">
              <Layers3 size={15} />
              {mode}
              <ChevronDown size={14} />
              <select aria-label="Map layer" value={mode} onChange={(e) => setMode(e.target.value)}>
                <option>Heatmap</option>
                <option>Clusters</option>
                {allowDistricts && <option value="Hotspots">Recurring hotspots</option>}
                {allowDistricts && city === 'elpaso' && !summary.d.area && (
                  <option value="Districts">Council districts</option>
                )}
              </select>
            </label>
          )}
          {onExpand && (
            <button
              className="square"
              aria-label={large ? 'Collapse map' : 'Expand map'}
              onClick={onExpand}
            >
              <Expand size={16} />
            </button>
          )}
        </div>
      </div>
      <div className="map-frame">
        <div
          className="atlas"
          role="region"
          aria-label={cities[city].name + ' request map'}
          ref={host}
        />
        <div className="map-tools">
          <div>
            <button aria-label="Zoom in" onClick={() => instance.current?.zoomIn()}>
              <Plus size={17} />
            </button>
            <button aria-label="Zoom out" onClick={() => instance.current?.zoomOut()}>
              <Minus size={17} />
            </button>
          </div>
          <button aria-label="Recenter map" onClick={reset}>
            <LocateFixed size={17} />
          </button>
        </div>
        {!areas && (
          <div className="heat-key">
            {heat ? (
              <>
                Low <span /> High
              </>
            ) : (
              <>
                <MapPin size={13} />
                Requests per cluster
              </>
            )}
          </div>
        )}
        {loading && <span className="map-note">{loading}</span>}
        {!areas && !summary.mapped && !loading && <span className="map-note">No mapped requests</span>}
        {hover && !selected && (
          <div
            className="map-hover"
            style={{
              top: Math.max(4, hover.y - 44),
              left: Math.max(75, Math.min((host.current?.clientWidth || 400) - 75, hover.x)),
            }}
          >
            {num(hover.value)} {hover.value === 1 ? 'request' : 'requests'}
          </div>
        )}
        {selected && <span className="selected-spot" style={{ left: selected.x, top: selected.y }} />}
        {selected && (
          <div className="map-detail">
            <button aria-label="Close location" onClick={() => pick(null)}>
              <X size={15} />
            </button>
            <small>{heat ? '500 m cell' : num(selected.rows.length) + ' map cells'}</small>
            <strong>
              {num(selected.value)} {selected.value === 1 ? 'request' : 'requests'}
            </strong>
            {[...byType]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 5)
              .map(([i, n]) => (
                <div key={i}>
                  <span>{summary.d.types[i]?.[0]}</span>
                  <b>{num(n)}</b>
                </div>
              ))}
            {selected.rows.length === 1 && summary.cells[selected.rows[0]] && (
              <a
                className="cell-story"
                href={
                  '?' +
                  new URLSearchParams({
                    city,
                    cell: spotID(summary.d, summary.cells[selected.rows[0]]),
                    ...(summary.f.service ? { service: summary.f.service } : {}),
                    ...(summary.f.group ? { group: summary.f.group } : {}),
                    ...(summary.f.status !== 'total' ? { status: summary.f.status } : {}),
                    ...(summary.d.area && summary.f.district
                      ? { zone: String(summary.f.district) }
                      : {}),
                  }) +
                  '#hotspots'
                }
              >
                View cell history <Expand size={13} />
              </a>
            )}
          </div>
        )}
        <div className="credit">
          <a href="https://protomaps.com" target="_blank" rel="noreferrer">
            Protomaps
          </a>{' '}
          ·{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap
          </a>
        </div>
      </div>
      {hotspot && summary.mapped > 0 && (
        <button type="button" className="hotspot" onClick={() => focusTop.current()}>
          <MapPin size={15} />
          Busiest 500 m cell{' '}
          <b>
            {num(summary.cells[0].total)} {summary.cells[0].total === 1 ? 'request' : 'requests'}
          </b>
        </button>
      )}
    </section>
  )
}
