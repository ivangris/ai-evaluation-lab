import L from 'leaflet'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Download, Route } from 'lucide-react'
import { cities, iso, num, rangeLabel, type Dataset, type Summary } from './data'
import { draw, getTiles, mapPalette, watchMapPalette, type Tile } from './Map'
import { mapNames } from './SpotMap'
import { nearby, type Place } from './recurrence'
import { canPlan, groupAreas, visitCsv, visitOrder, type Stop } from './fieldPlan'
import { useDriving } from './DriveComparison'
import { driveCsv } from './drivePlan'
import { AllStops } from './AllStops'
import { useFuel } from './FuelSavings'
import './workAreas.css'
import './allStops.css'
import './driving.css'

function VisitMap({
  d,
  stops,
  first,
  driving,
  numbers,
  shape,
  status,
}: {
  shape?: { lat: number; lon: number }[]
  numbers?: number[]
  driving: boolean
  status: string
  d: Dataset
  stops: Stop[]
  first: (id: string) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const [points, project] = useState<L.Point[]>([])
  const [line, setLine] = useState<L.Point[]>([])
  const [ink, setInk] = useState(mapPalette)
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
    const path = shape?.map((p) => L.latLng(p.lat, p.lon)) || []
    let tiles: Tile[] = [],
      active = true
    function repaint() {
      draw(map, canvas, tiles, { d, cells: [] }, false)
      setInk(mapPalette())
    }
    function layout() {
      map.invalidateSize({ animate: false })
      map.fitBounds(L.latLngBounds(positions.concat(path)), {
        padding: [42, 42],
        maxZoom: 15,
        animate: false,
      })
      repaint()
      setLine(path.map((p) => map.latLngToContainerPoint(p)))
      project(positions.map((p) => map.latLngToContainerPoint(p)))
    }
    layout()
    const stopWatching = watchMapPalette(repaint)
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
      stopWatching()
      observer.disconnect()
      map.remove()
    }
  }, [d, stops, shape])
  return (
    <div className="visit-map">
      <div className="atlas" ref={host} aria-hidden />
      {points.length === stops.length && (
        <>
          <svg aria-hidden width="100%" height="100%">
            {driving && !!line.length && shape && (
              <polyline
                points={line.map((p) => p.x + ',' + p.y).join(' ')}
                fill="none"
                stroke={ink.pathEdge}
                strokeWidth="8"
                strokeLinejoin="round"
              />
            )}
            {(!driving || !!shape) && (
              <polyline
                className={driving ? 'drive-path' : ''}
                points={(shape ? line : points).map((p) => p.x + ',' + p.y).join(' ')}
                fill="none"
                stroke={ink.path}
                strokeWidth={driving ? 4 : 3}
                strokeDasharray={driving ? undefined : '5 5'}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
          </svg>
          {status && (
            <div className="drive-state" role="status">
              {status}
            </div>
          )}
          {points.map((p, i) => (
            <button
              key={stops[i].id}
              style={{ left: p.x, top: p.y }}
              title={'Cell ' + stops[i].id + ' · ' + num(stops[i].open) + ' open'}
              aria-label={
                (numbers ? 'View stop ' : 'Start at stop ') +
                (numbers?.[i] ?? i + 1) +
                ', cell ' +
                stops[i].id
              }
              aria-pressed={i === 0}
              onClick={() => first(stops[i].id)}
            >
              {numbers?.[i] ?? i + 1}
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

type PlanProps = { s: Summary; history?: Dataset; full?: boolean; onFullChange?: (all: boolean) => void }
function Plans({ s, history, full, onFullChange }: PlanProps) {
  const [local, setLocal] = useState(false)
  const all = full ?? local
  const mode = onFullChange ?? setLocal
  return (
    <>
      <div className="plan-modes">
        <div className="seg">
          <button aria-pressed={!all} onClick={() => mode(false)}>
            Nearby stops
          </button>
          <button aria-pressed={all} onClick={() => mode(true)}>
            All open stops
          </button>
        </div>
        {!all && <span>Up to 8 stops per work area</span>}
      </div>
      {all ? <AllStops s={s} history={history} MapView={VisitMap} /> : <Planner s={s} />}
    </>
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
  const drive = useDriving(route.stops, size + '-' + index)
  const shown = drive.display || route.stops
  const setFirst = (id?: string) => {
    first(id)
    drive.show(false)
  }
  const fuel = useFuel(s, drive.plan?.savings?.meters)
  const roadExport = !!drive.active && !!drive.plan
  function exportVisits() {
    const output =
      drive.active && drive.plan && drive.roads
        ? fuel.exportCsv(
            driveCsv(s, drive.plan, 'OSRM / FOSSGIS / OpenStreetMap · ' + drive.roads.checked),
          )
        : visitCsv(s, route)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob(['\ufeff', output], { type: 'text/csv;charset=utf-8' }))
    link.download = [
      '311',
      s.d.city,
      'area',
      index + 1,
      iso(s.d.start, s.f.end),
      roadExport ? 'driving.csv' : 'visits.csv',
    ].join('-')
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
              drive.reset()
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
              drive.reset()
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
          {roadExport ? 'Export driving CSV' : 'Export visits CSV'}
        </button>
      </div>
      {drive.controls}
      {drive.score}
      {fuel.card}
      <div className={'visit-content' + (drive.active ? ' by-road' : '')}>
        <VisitMap
          d={s.d}
          stops={shown}
          first={setFirst}
          driving={!!drive.active}
          shape={drive.path}
          status={drive.status}
        />
        <div className="visit-list">
          <div className="visit-total" aria-live="polite">
            <strong>
              {num(area.open)} open · {route.stops.length} {route.stops.length === 1 ? 'stop' : 'stops'}
            </strong>
            <span>
              {drive.active
                ? drive.active === drive.plan?.baseline
                  ? 'Starting order'
                  : 'Optimized order'
                : route.total.toFixed(2) + ' mi straight line'}
            </span>
          </div>
          {shown.map(({ id, open }, i) => {
            const road = drive.active && drive.roads?.waypoints[id]
            return (
              <button key={id} onClick={() => setFirst(id)} aria-pressed={i === 0}>
                <b>{i + 1}</b>
                <span>
                  {road?.name || 'Cell ' + id}
                  {road && (
                    <small>
                      {road.name ? 'Cell ' + id + ' · ' : ''}
                      {road.offset} m from center
                    </small>
                  )}
                </span>
                <span>
                  {road ? drive.leg(i) : i ? '+' + route.stops[i].leg.toFixed(2) + ' mi' : 'Start'}
                </span>
                <strong>{num(open)} open</strong>
              </button>
            )
          })}
          {route.stops.length > 1 && (
            <div className="visit-start">
              <span>Choose a stop to start there.</span>
              {custom && <button onClick={() => setFirst(undefined)}>Reset order</button>}
            </div>
          )}
        </div>
      </div>
      {drive.active ? (
        <p className="drive-note">
          Both orders start at the same stop and use the same road network. Estimates cover driving
          between stops only, without live traffic, work time or a return trip. Mileage uses OSRM’s
          suggested roads between cells. Confirm addresses and access before dispatch.{' '}
          <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">
            OSRM · FOSSGIS
          </a>{' '}
          ·{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>{' '}
          ·{' '}
          <a
            href={'https://www.openstreetmap.org/fixthemap#map=16/' + shown[0].lat + '/' + shown[0].lon}
            target="_blank"
            rel="noreferrer"
          >
            Fix the map
          </a>
        </p>
      ) : (
        <p>
          Stops are approximate 500 m cell centers grouped within a mile of the busiest cell. The grid
          order minimizes straight-line distance. Confirm addresses before dispatch.
        </p>
      )}
    </div>
  )
}

export function WorkAreas({
  s,
  embedded = false,
  history,
  full,
  onFullChange,
}: PlanProps & { embedded?: boolean }) {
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
  if (embedded)
    return (
      <section className="panel visit-panel embedded">
        <Plans s={s} history={history} key={key} full={full} onFullChange={onFullChange} />
      </section>
    )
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
      <div id={id}>{expanded && <Plans s={s} key={key} />}</div>
    </section>
  )
}
