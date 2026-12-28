import { useMemo, useEffect, useState, type ComponentType } from 'react'
import { dateLabel, iso, rangeLabel, num, summarize, type Summary, type Dataset } from './data'
import type { Stop } from './fieldPlan'
import type { Tours } from './tour'
import { spotID } from './recurrence'
import { useFuel } from './FuelSavings'

const miles = (m: number) =>
  (m / 1609.344).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) + ' mi'
const duration = (seconds: number) => {
  const m = Math.round(seconds / 60)
  if (m === 0 && seconds) return '<1 min'
  return (m >= 60 ? num(Math.floor(m / 60)) + ' hr ' : '') + (m % 60) + ' min'
}
const pageSize = 8
type MapView = ComponentType<{
  d: Dataset
  stops: Stop[]
  first: (id: string) => void
  driving: boolean
  shape?: { lat: number; lon: number }[]
  numbers?: number[]
  status: string
}>

export function AllStops({ s, history, MapView }: { s: Summary; history?: Dataset; MapView: MapView }) {
  const [all, scope] = useState(false)
  const [grid, forceGrid] = useState(false)
  const selected = useMemo(
    () =>
      all && history
        ? summarize(history, { ...s.f, start: 0, end: history.days.length - 1, status: 'open' })
        : s,
    [all, history, s],
  )
  const { d, f } = selected
  const stops = useMemo(
    () =>
      selected.cells
        .filter((c) => c.open)
        .map(({ lat, lon, open }) => ({ id: spotID(d, { lat, lon }), lat, lon, open })),
    [selected],
  )
  const [result, setResult] = useState<{ stops: Stop[]; grid: boolean; data?: Tours }>()
  useEffect(() => {
    const url =
      !grid && d.city === 'elpaso' ? new URL('streets/elpaso-roads.bin', document.baseURI).href : ''
    const worker = new Worker(new URL('./tour.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      setResult({ stops, grid, data: e.data })
      worker.terminate()
    }
    worker.onerror = () => {
      setResult({ stops, grid })
      worker.terminate()
    }
    worker.postMessage({ stops, url })
    return () => worker.terminate()
  }, [stops, grid, d.city])
  const ready = result?.stops === stops && result.grid === grid
  const data = ready && result.data
  const mapped = stops.reduce((n, c) => n + c.open, 0)
  const csvName = '311-' + d.city + '-' + iso(d.start, f.end) + '-all-stops.csv'
  return (
    <div className="visit-plan all-plan">
      <div className="all-head">
        <label>
          Created
          {history && history.days.length > s.days.length ? (
            <select
              aria-label="Open request dates"
              value={all ? 'all' : 'selected'}
              onChange={(e) => scope(e.target.value === 'all')}
            >
              <option value="selected">{rangeLabel(s.d.start, s.f.start, s.f.end)}</option>
              <option value="all">
                Full history · {rangeLabel(history.start, 0, history.days.length - 1)}
              </option>
            </select>
          ) : (
            rangeLabel(d.start, f.start, f.end)
          )}
        </label>
        <span>
          {num(mapped)} of {num(selected.total.open)} open reports mapped
        </span>
        {d.city === 'elpaso' && (
          <label>
            Network
            <select
              aria-label="Route network"
              value={grid ? 'grid' : 'roads'}
              onChange={(e) => forceGrid(e.target.value === 'grid')}
            >
              <option value="roads">Local roads</option>
              <option value="grid">All grid centers</option>
            </select>
          </label>
        )}
      </div>
      {!ready ? (
        <p role="status" className="all-status">
          Planning the full route for {num(stops.length)} stops…
        </p>
      ) : !data ? (
        <p role="alert">Unable to build this route. Try nearby stops.</p>
      ) : (
        <Itinerary
          key={Number(grid) + '-' + Number(all)}
          s={selected}
          MapView={MapView}
          data={data}
          csvName={csvName}
          unexpectedGrid={!grid && d.city === 'elpaso'}
          onGrid={() => forceGrid(true)}
        />
      )}
    </div>
  )
}

function Itinerary({
  s,
  data,
  MapView,
  csvName,
  unexpectedGrid,
  onGrid,
}: {
  s: Summary
  data: Tours
  MapView: MapView
  csvName: string
  unexpectedGrid: boolean
  onGrid: () => void
}) {
  const [original, show] = useState(false)
  const [section, focus] = useState(-1)
  const { priority, planned, excluded, roadDate } = data
  const active = original ? priority : planned
  const { visits, path } = active
  const end = visits.length - 1
  const pages = Math.ceil(visits.length / pageSize)
  const first = section < 0 ? 0 : section * pageSize
  const segment = visits.slice(first, first + pageSize)
  const { markers, numbers, line } = useMemo(() => {
    const indices =
      section < 0
        ? Array.from(new Set(Array.from({ length: 6 }, (_, i) => Math.round((i * end) / 5))))
        : Array.from({ length: Math.min(pageSize, visits.length - first) }, (_, i) => first + i)
    const line =
      section < 0 ? path : path.slice(first ? visits[first - 1].end : 0, visits[indices.at(-1)!].end + 1)
    return { markers: indices.map((i) => visits[i]), numbers: indices.map((i) => i + 1), line }
  }, [active, section])
  const diff = priority.meters - planned.meters
  const displayedDelta =
    (Math.round(priority.meters / 16.09344) - Math.round(planned.meters / 16.09344)) * 16.09344
  const time = priority.seconds - planned.seconds
  const fuel = useFuel(s, roadDate ? diff : undefined)
  const included = visits.reduce((n, v) => n + v.open, 0)
  const omitted = excluded.reduce((n, v) => n + v.open, 0)
  function download() {
    const quote = (s: string) => '"' + s.replace(/^\s*[=+@-]/, "'$&").replaceAll('"', '""') + '"'
    const road = roadDate ? 'OSM ' + roadDate : 'Grid'
    const rows = [
      'City,Service,Area,From,Through,Network,Order,Stop,Cell,Approximate latitude,Approximate longitude,Open reports,Road offset m,Leg miles,Leg drive seconds,Total miles,Total drive seconds',
    ]
    const prefix = [
      s.d.city,
      quote(s.f.service),
      quote(s.d.area || 'Citywide'),
      iso(s.d.start, s.f.start),
      iso(s.d.start, s.f.end),
      road,
    ]
    const missing = s.total.open - included - omitted
    if (missing > 0)
      rows.push([...prefix, 'Unmapped', '', '', '', '', missing, '', '', '', '', ''].join(','))
    excluded.forEach((v) =>
      rows.push(
        [...prefix, 'Needs review', '', v.id, v.lat, v.lon, v.open, '', '', '', '', ''].join(','),
      ),
    )
    for (const [name, route] of [
      ['Most reports first', priority],
      ['Planned', planned],
    ] as const) {
      route.visits.forEach((v, i) =>
        rows.push(
          [
            ...prefix,
            name,
            i + 1,
            v.id,
            v.lat.toFixed(6),
            v.lon.toFixed(6),
            v.open,
            v.offset ?? '',
            (v.meters / 1609.344).toFixed(5),
            roadDate ? v.seconds.toFixed(1) : '',
            i === end ? (route.meters / 1609.344).toFixed(5) : '',
            i === end && roadDate ? route.seconds.toFixed(1) : '',
          ].join(','),
        ),
      )
    }
    const csv = fuel.exportCsv(rows.join('\r\n') + '\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }))
    link.download = csvName
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1500)
  }
  const switchOrder = (v: boolean) => {
    show(v)
    focus(-1)
  }
  return (
    <>
      <div className="all-nav">
        <strong>
          {num(included)} reports · {num(visits.length)} stops ·{' '}
          {roadDate ? 'Driving estimates' : 'Straight-line distances'}
        </strong>
        <button onClick={download}>Export all stops CSV</button>
      </div>
      {s.total.open > included + omitted && (
        <p>
          {num(s.total.open - included - omitted)} without a location · Included in the CSV for review.
        </p>
      )}
      {omitted > 0 && (
        <p role="status">
          {num(omitted)} {omitted === 1 ? 'report' : 'reports'} in {num(excluded.length)}{' '}
          {excluded.length === 1 ? 'cell' : 'cells'} {omitted === 1 ? 'needs' : 'need'} review. No
          connected road point within 350 m.{' '}
          <button className="link" onClick={onGrid}>
            Include all on grid
          </button>
        </p>
      )}
      {!roadDate && unexpectedGrid && (
        <p role="status">Local roads unavailable. Showing grid distances only.</p>
      )}
      <div className="drive-metrics">
        <button aria-pressed={original} onClick={() => switchOrder(true)}>
          <b>Most reports first</b>
          <span>{miles(priority.meters)}</span>
          {roadDate && <span>{duration(priority.seconds)}</span>}
        </button>
        <button aria-pressed={!original} onClick={() => switchOrder(false)}>
          <b>Planned order</b>
          <span>{miles(planned.meters)}</span>
          {roadDate && <span>{duration(planned.seconds)}</span>}
        </button>
        <div>
          <b>Estimated difference</b>
          <span className="less">
            {displayedDelta < 1 ? 'Same distance' : miles(displayedDelta) + ' saved'}
          </span>
          {roadDate && (
            <span className={time < 0 ? 'more' : 'less'}>
              {Math.abs(time) < 1
                ? 'Same time'
                : duration(Math.abs(time)) + (time > 0 ? ' saved' : ' more')}
            </span>
          )}
        </div>
      </div>
      {fuel.card}
      <div className="visit-content">
        <MapView
          d={s.d}
          stops={markers}
          numbers={numbers}
          first={(id) => focus(Math.floor(visits.findIndex((x) => x.id === id) / pageSize))}
          driving={!!roadDate}
          shape={line}
          status=""
        />
        <div className="visit-list">
          <div className="visit-total">
            <strong>
              {section < 0
                ? 'Entire route'
                : 'Stops ' + num(first + 1) + '–' + num(first + segment.length)}
            </strong>
            <span>
              {num(first + 1)}–{num(first + segment.length)} of {num(visits.length)}
            </span>
          </div>
          {segment.map((v, i) => (
            <button key={v.id} onClick={() => focus(Math.floor(first / pageSize))}>
              <b>{num(first + i + 1)}</b>
              <span>Cell {v.id}</span>
              <span>{first + i === 0 ? 'Start' : '+' + miles(v.meters)}</span>
              <strong>{num(v.open)} open</strong>
            </button>
          ))}
          <div className="all-nav">
            <button disabled={section <= 0} onClick={() => focus(section - 1)}>
              Previous
            </button>
            <button onClick={() => focus(section === -1 ? 0 : -1)}>
              {section === -1 ? 'First stops' : 'Full map'}
            </button>
            <button
              disabled={Math.max(0, section) + 1 >= pages}
              onClick={() => focus(Math.max(0, section) + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>
      <p>
        Each stop represents a 500 m cell. Both orders start at the busiest cell. The first prioritizes
        open reports and breaks ties by proximity. The second groups nearby stops and keeps the shorter
        route. Totals include travel between stops only.
      </p>
      {roadDate ? (
        <p>
          Roads as of {dateLabel(roadDate, true)} · Estimated speeds exclude traffic, signals and turn
          restrictions. Verify access and actual work sites.{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>{' '}
          ·{' '}
          <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">
            ODbL 1.0
          </a>
        </p>
      ) : (
        <p>Grid distances do not account for roads. Choose Nearby stops to check a local drive.</p>
      )}
    </>
  )
}
