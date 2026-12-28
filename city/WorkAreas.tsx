import L from 'leaflet'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Download, Route } from 'lucide-react'
import { cities, iso, num, rangeLabel, type Dataset, type Summary } from './data'
import { draw, getTiles, type Tile } from './Map'
import { mapNames } from './SpotMap'
import { nearby, type Place } from './recurrence'
import { canPlan, groupAreas, visitCsv, visitOrder, type Stop } from './fieldPlan'
import './workAreas.css'

function VisitMap({ d, stops, first }: { d: Dataset; stops: Stop[]; first: (id: string) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [points, project] = useState<L.Point[]>([])
  const [unavailable, fail] = useState(false)
  useEffect(() => {
    const el = host.current!
    const map = L.map(el, {
      zoomControl: false,
      attributionControl: false,
      zoomSnap: 0,
      zoomAnimation: false,
      dragging: false,
      keyboard: false,
      doubleClickZoom: false,
      scrollWheelZoom: false,
      touchZoom: false,
      boxZoom: false,
    })
    const canvas = document.createElement('canvas')
    map.getPanes().overlayPane.appendChild(canvas)
    const positions = stops.map((c) => L.latLng(c.lat, c.lon))
    let tiles: Tile[] = [],
      active = true
    function layout() {
      map.invalidateSize({ animate: false })
      map.fitBounds(L.latLngBounds(positions), { padding: [42, 42], maxZoom: 15, animate: false })
      draw(map, canvas, tiles, { d, cells: [] }, false)
      project(positions.map((p) => map.latLngToContainerPoint(p)))
    }
    layout()
    getTiles(d.city)
      .then((t) => {
        if (active) {
          tiles = t
          fail(false)
          layout()
        }
      })
      .catch(() => {
        if (active) fail(true)
      })
    const observer = new ResizeObserver(layout)
    observer.observe(el)
    return () => {
      active = false
      observer.disconnect()
      map.remove()
    }
  }, [d, stops])
  return (
    <div className="visit-map">
      <div className="atlas" ref={host} aria-hidden />
      {points.length === stops.length && (
        <>
          <svg aria-hidden width="100%" height="100%">
            <polyline
              points={points.map((p) => p.x + ',' + p.y).join(' ')}
              fill="none"
              stroke="#5133b8"
              strokeWidth="3"
              strokeDasharray="5 5"
              strokeLinecap="round"
            />
          </svg>
          {points.map((p, i) => (
            <button
              key={stops[i].id}
              style={{ left: p.x, top: p.y }}
              title={'Cell ' + stops[i].id + ' · ' + num(stops[i].open) + ' open'}
              aria-label={'Start at stop ' + (i + 1) + ', cell ' + stops[i].id}
              aria-pressed={i === 0}
              onClick={() => first(stops[i].id)}
            >
              {i + 1}
            </button>
          ))}
        </>
      )}
      <div className="credit">
        {unavailable ? (
          'Street layer unavailable'
        ) : (
          <>
            <a href="https://protomaps.com" target="_blank" rel="noreferrer">
              Protomaps
            </a>{' '}
            ·{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              © OpenStreetMap
            </a>
          </>
        )}
      </div>
    </div>
  )
}

function Planner({ s }: { s: Summary }) {
  const [size, limit] = useState(5)
  const [index, choose] = useState(0)
  const [start, first] = useState<string>()
  const [places, namePlaces] = useState<Place[]>([])
  useEffect(() => {
    let current = true
    getTiles(s.d.city)
      .then((tiles) => {
        if (current) namePlaces(mapNames(tiles))
      })
      .catch(() => {
        if (current) namePlaces([])
      })
    return () => {
      current = false
    }
  }, [s.d.city])
  const areas = useMemo(() => groupAreas(s, size), [s, size])
  const labels = useMemo(() => areas.map((a) => nearby(a.cells[0], places)), [areas, places])
  const area = areas[index] || areas[0]
  const custom = area.cells.some((c) => c.id === start) ? start : undefined
  const route = useMemo(() => visitOrder(area.cells, custom), [area, custom])
  function exportVisits() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob(['\ufeff', visitCsv(s, route)], { type: 'text/csv;charset=utf-8' }),
    )
    link.download = ['311', s.d.city, 'area', index + 1, iso(s.d.start, s.f.end), 'visits.csv'].join('-')
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 2000)
  }
  return (
    <div className="visit-plan">
      <div className="visit-controls">
        <label>
          Work area
          <select
            value={index}
            title={labels[index]}
            onChange={(e) => {
              choose(Number(e.target.value))
              first(undefined)
            }}
          >
            {areas.map((a, i) => (
              <option key={i} value={i}>
                {i + 1}. {num(a.open)} open · {labels[i]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Max stops
          <select
            value={size}
            onChange={(e) => {
              limit(Number(e.target.value))
              choose(0)
              first(undefined)
            }}
          >
            {[3, 5, 8].map((n) => (
              <option key={n} value={n}>
                {n} stops
              </option>
            ))}
          </select>
        </label>
        <span>
          {s.d.area || cities[s.d.city].name} · Created {rangeLabel(s.d.start, s.f.start, s.f.end)}
        </span>
        <button onClick={exportVisits}>
          <Download size={15} />
          Export visits CSV
        </button>
      </div>
      <div className="visit-content">
        <VisitMap d={s.d} stops={route.stops} first={first} />
        <div className="visit-list">
          <div className="visit-total" aria-live="polite">
            <strong>
              {num(area.open)} open · {route.stops.length} {route.stops.length === 1 ? 'stop' : 'stops'}
            </strong>
            <span>{route.total.toFixed(2)} mi straight line</span>
          </div>
          {route.stops.map(({ id, open, leg }, i) => (
            <button key={id} onClick={() => first(id)} aria-pressed={i === 0}>
              <b>{i + 1}</b>
              <span>Cell {id}</span>
              <span>{i ? '+' + leg.toFixed(2) + ' mi' : 'Start'}</span>
              <strong>{num(open)} open</strong>
            </button>
          ))}
          {route.stops.length > 1 && (
            <div className="visit-start">
              <span>Choose a stop to start there.</span>
              {custom && <button onClick={() => first(undefined)}>Reset order</button>}
            </div>
          )}
        </div>
      </div>
      <p>
        Each group covers cells within a mile of its busiest cell. Place names are nearby map labels. The
        visit order minimizes straight-line distance between approximate 500 m cell centers. Confirm open
        work, addresses and road access before dispatch.
      </p>
    </div>
  )
}

export function WorkAreas({ s }: { s: Summary }) {
  const [expanded, toggle] = useState(false)
  const id = useId()
  if (!canPlan(s)) return null
  const mapped = s.cells.reduce((n, c) => n + c.open, 0)
  const key = [
    s.d.city,
    s.d.start,
    s.d.area,
    s.f.start,
    s.f.end,
    s.f.service,
    s.f.group,
    s.f.status,
  ].join('/')
  return (
    <section className="panel visit-panel">
      <button
        className="visit-toggle"
        aria-label="Plan field visits"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => toggle(!expanded)}
      >
        <Route size={19} />
        <strong>Plan field visits</strong>
        <span>
          {s.f.service} · {num(mapped)} {mapped < s.total.open ? 'of ' + num(s.total.open) + ' ' : ''}
          open reports mapped
        </span>
        <ChevronDown size={17} />
      </button>
      <div id={id}>{expanded && <Planner s={s} key={key} />}</div>
    </section>
  )
}
