import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { LocateFixed, ZoomIn, Plus, Minus } from 'lucide-react'
import { draw, getTiles, type Tile } from './Map'
import { cities, num, type Dataset } from './data'
import { nearby, type Recurring, type Spot, type Place } from './recurrence'

type Props = {
  d: Dataset
  h: Recurring
  selected?: Spot
  month: number
  choose: (s: Spot) => void
  labels: (p: Place[]) => void
  places: Place[]
  zone?: number
}
type Marker = { x: number; y: number; r: number; spot: Spot; value: number }
export function mapNames(tiles: Tile[]): Place[] {
  const out: Place[] = []
  for (const [x, y, , items] of tiles)
    for (const [name, kind, , , mx, my] of items) {
      if (!['neighbourhood', 'macrohood', 'locality'].includes(kind) || name.length > 34) continue
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + my / 4096)) / 4096))) * 180) / Math.PI
      const lon = ((x + mx / 4096) * 360) / 4096 - 180
      out.push({ lat, lon, name })
    }
  return out
}
export function SpotMap(props: Props) {
  const { d, h, month, selected, zone, labels } = props
  const host = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null)
  const first = useRef(true),
    fresh = useRef(props),
    reset = useRef(() => {})
  const [note, setNote] = useState('Loading streets…')
  const [hover, hint] = useState<Marker>()
  useEffect(() => {
    const el = host.current!,
      city = cities[d.city]
    const m = L.map(el, {
      zoomControl: false,
      attributionControl: false,
      zoomSnap: 0,
      zoomDelta: 0.72,
      zoomAnimation: false,
      fadeAnimation: false,
      scrollWheelZoom: false,
      maxZoom: 15,
      keyboard: true,
      maxBoundsViscosity: 1,
    })
    map.current = m
    const base = document.createElement('canvas'),
      dots = document.createElement('canvas')
    for (const c of [base, dots]) {
      c.className = 'leaflet-layer'
      c.style.pointerEvents = 'none'
      m.getPanes().overlayPane.appendChild(c)
    }
    let tiles: Tile[] = [],
      active = true,
      points: Marker[] = []
    const k = city.height / 111
    m.setMaxBounds([
      [city.lat - k, city.lon - k * 1.85],
      [city.lat + k, city.lon + k * 1.85],
    ])
    reset.current = () => {
      const size = m.getSize()
      const zoom = Math.log2(
        (((40075 * Math.cos((city.lat * Math.PI) / 180)) / city.height) *
          Math.min(size.y, size.x * 1.04)) /
          256,
      )
      m.setMinZoom(zoom - 0.6)
      const { h, zone } = fresh.current
      if (zone && h.best.size) {
        const bounds = L.latLngBounds([...h.best.values()].map((s) => L.latLng(s.lat, s.lon)))
        m.fitBounds(bounds, { padding: [26, 26], maxZoom: 13.5, animate: false })
      } else m.setView([city.lat, city.lon], zoom, { animate: false })
    }
    function paint() {
      hint(undefined)
      const { h, month, selected } = fresh.current
      const { x: w, y: height } = m.getSize()
      L.DomUtil.setPosition(dots, m.containerPointToLayerPoint([0, 0]))
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      dots.width = w * ratio
      dots.height = height * ratio
      dots.style.width = w + 'px'
      dots.style.height = height + 'px'
      const ctx = dots.getContext('2d')!
      ctx.scale(ratio, ratio)
      points = []
      const max = month >= 0 ? h.monthScale : h.list.reduce((v, s) => Math.max(v, s.total), 1)
      const project = (s: Spot) => m.latLngToContainerPoint([s.lat, s.lon])
      const get = (s: Spot) => (month < 0 ? s.total : s.counts[month])
      function dot(x: number, y: number, r: number, color: string) {
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fillStyle = color
        ctx.fill()
      }
      const marker = (spot: Spot, chosen: boolean) => {
        const value = get(spot)
        if (!chosen && !value) return
        const { x, y } = project(spot)
        if (x < -20 || x > w + 20 || y < -20 || y > height + 20) return
        const weight = Math.log1p(value) / Math.log1p(max)
        const r = Math.min(14, 1.4 + 8 * weight ** 1.75 + Math.max(0, m.getZoom() - 12) * 0.8)
        if (chosen) {
          const width = Math.abs(m.latLngToContainerPoint([spot.lat, spot.lon + d.grid[3]]).x - x)
          if (width > 19) {
            ctx.strokeStyle = '#352181'
            ctx.lineWidth = 1.8
            ctx.setLineDash([4, 3])
            ctx.strokeRect(x - width / 2, y - width / 2, width, width)
            ctx.setLineDash([])
          }
          dot(x, y, 16, '#35156235')
          dot(x, y, 12, '#251559')
          dot(x, y, 9, 'white')
          dot(x, y, 6, value ? '#ff6a2e' : '#a9afbc')
        } else {
          dot(x, y, r + 0.6, '#ffffffaa')
          dot(
            x,
            y,
            r,
            weight > 0.79
              ? '#f6573cea'
              : weight > 0.59
                ? '#d33d9ee0'
                : weight > 0.38
                  ? '#7346e2da'
                  : '#6556d5a1',
          )
        }
        points.push({ x, y, r, spot, value })
      }
      for (let i = h.list.length - 1; i >= 0; i--) if (h.list[i] !== selected) marker(h.list[i], false)
      if (selected) marker(selected, true)
    }
    function render() {
      draw(m, base, tiles, { d, cells: [] }, false)
      paint()
    }
    function hit(e: L.LeafletMouseEvent) {
      let best: Marker | undefined,
        distance = Infinity
      for (const pt of points) {
        const n = (pt.x - e.containerPoint.x) ** 2 + (pt.y - e.containerPoint.y) ** 2
        if (n <= distance && n <= Math.max(10, pt.r + 3) ** 2) {
          distance = n
          best = pt
        }
      }
      return best
    }
    m.on('moveend', render)
    m.on('repaint', paint)
    m.on('mousemove', (e) => {
      const p = hit(e)
      hint(p)
      el.style.cursor = p ? 'pointer' : ''
    })
    m.on('movestart mouseout', () => hint(undefined))
    m.on('click', (e) => {
      const p = hit(e)
      if (p) fresh.current.choose(p.spot)
    })
    reset.current()
    getTiles(d.city)
      .then((t) => {
        if (active) {
          tiles = t
          labels(mapNames(t))
          setNote('')
          render()
        }
      })
      .catch(() => {
        if (active) setNote('Basemap unavailable')
      })
    const resize = new ResizeObserver(() => {
      m.invalidateSize({ animate: false })
      render()
    })
    resize.observe(el)
    return () => {
      active = false
      resize.disconnect()
      m.remove()
      map.current = null
    }
  }, [d, labels])
  useEffect(() => {
    const prev = fresh.current
    fresh.current = props
    const m = map.current
    if (!m) return
    if (prev.zone !== zone || prev.d !== d) reset.current()
    if (
      selected &&
      (prev.selected !== selected || first.current) &&
      !m.getBounds().pad(-0.06).contains([selected.lat, selected.lon])
    )
      m.panTo([selected.lat, selected.lon], { animate: false })
    first.current = false
    m.fire('repaint')
  }, [d, h, selected, month, props.choose, zone, props.places])
  return (
    <div className="map-frame spot-frame">
      <div
        className="atlas"
        role="region"
        aria-label={cities[d.city].name + ' recurring hotspots'}
        ref={host}
      />
      <div className="map-tools">
        <div>
          <button aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>
            <Plus size={17} />
          </button>
          <button aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>
            <Minus size={17} />
          </button>
        </div>
        <button aria-label="Recenter map" onClick={() => reset.current()}>
          <LocateFixed size={17} />
        </button>
      </div>
      {selected && (
        <button
          className="zoom-cell"
          onClick={() => map.current?.setView([selected.lat, selected.lon], 14.65, { animate: false })}
        >
          <ZoomIn size={15} />
          Zoom to cell
        </button>
      )}
      <div className="heat-key spot-key">
        Fewer <i /> More
      </div>
      {note && <span className="map-note">{note}</span>}
      {hover && (
        <div
          className="spot-hover"
          style={{
            left: Math.max(100, Math.min((host.current?.clientWidth || 400) - 100, hover.x)),
            top: Math.max(6, hover.y - 82),
          }}
        >
          <b>
            {nearby(hover.spot, props.places)} · {num(hover.value)}
          </b>
          {hover.spot.service}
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
  )
}
