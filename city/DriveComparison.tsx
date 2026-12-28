import { useEffect, useState, useMemo } from 'react'
import { Car, ChevronRight, ArrowUpRight } from 'lucide-react'
import type { Stop } from './fieldPlan'
import { drivePlan, type DriveOptions, type DriveRoute } from './drivePlan'
import { getRoads, getLine, reorder, unavailable, type RoadData } from './roads'

type Shape = { route: DriveRoute; path?: { lat: number; lon: number }[]; error?: boolean }
const time = (seconds: number) => {
  const n = Math.round(seconds)
  return (n >= 60 ? Math.floor(n / 60) + ' min ' : '') + (n % 60 || !n ? (n % 60) + ' sec' : '')
}
const miles = (meters: number) => (meters / 1609.344).toFixed(2) + ' mi'
function delta(v: number, unit: 'time' | 'distance') {
  const amount = unit === 'time' ? time(Math.abs(v)) : miles(Math.abs(v))
  const equal = unit === 'time' ? Math.abs(v) < 0.5 : Math.abs(v) < 8.04672
  return (
    <span className={equal ? 'same' : v > 0 ? 'less' : 'more'}>
      {equal ? (unit === 'time' ? 'Same time' : 'Same mileage') : amount + (v > 0 ? ' saved' : ' more')}
    </span>
  )
}
export function useDriving(stops: Stop[], group: string) {
  const [request, ask] = useState<{ group: string; stops: Stop[] }>()
  const [outcome, accept] = useState<{ request: typeof request; roads?: RoadData; error?: string }>()
  const [base, compare] = useState<DriveOptions['baseline']>('straight')
  const [objective, prefer] = useState<DriveOptions['objective']>('time')
  const [original, show] = useState(false)
  const [drawing, draw] = useState<Shape>()
  const selected = request?.group === group ? request : undefined
  useEffect(() => {
    if (!selected) return
    const cancel = new AbortController()
    getRoads(selected.stops, cancel.signal)
      .then((roads) => {
        if (!cancel.signal.aborted) accept({ request: selected, roads })
      })
      .catch((e) => {
        if (!cancel.signal.aborted)
          accept({
            request: selected,
            error:
              e instanceof Error && /^(The free|No driveable)/.test(e.message) ? e.message : unavailable,
          })
      })
    return () => cancel.abort()
  }, [selected])
  const data = selected && outcome?.request === selected ? outcome : undefined
  const roads = data?.roads
  const plan = useMemo(
    () =>
      roads && selected
        ? drivePlan(stops, reorder(roads, selected.stops, stops), { baseline: base, objective })
        : undefined,
    [roads, selected, stops, base, objective],
  )
  const active = (original && plan?.baseline) || plan?.optimized
  useEffect(() => {
    if (!active || !roads) return
    const cancel = new AbortController()
    getLine(active, roads, cancel.signal)
      .then((path) => {
        if (!cancel.signal.aborted) draw({ route: active, path })
      })
      .catch(() => {
        if (!cancel.signal.aborted) draw({ route: active, error: true })
      })
    return () => cancel.abort()
  }, [roads, active])
  const shape = active && active === drawing?.route ? drawing : undefined
  const display = useMemo(
    () =>
      active && roads
        ? active.stops.map((s) => ({
            ...s,
            lat: roads.waypoints[s.id].lat,
            lon: roads.waypoints[s.id].lon,
          }))
        : undefined,
    [active, roads],
  )
  function reset() {
    show(false)
    ask(undefined)
  }
  const error =
    data?.error ||
    (plan && !plan.optimized
      ? 'No driving order connects all of these stops. Try a different group.'
      : '')
  const pending = !!selected && !data
  const controls =
    stops.length < 2 ? null : (
      <div className="drive-controls">
        {!active || !plan ? (
          <>
            <button
              type="button"
              className="drive-submit"
              disabled={pending}
              onClick={() => {
                show(false)
                ask({ group, stops })
              }}
            >
              <Car size={16} />
              {pending ? 'Finding roads…' : error ? 'Retry driving routes' : 'Compare driving routes'}
              <ChevronRight size={14} />
            </button>
            {pending ? (
              <button className="link" onClick={reset}>
                Cancel
              </button>
            ) : null}
            {error ? (
              <span role="status" className="drive-problem">
                {error}
              </span>
            ) : (
              <span>
                Shares only grid centers with{' '}
                <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">
                  OSRM · OpenStreetMap <ArrowUpRight size={12} />
                </a>
              </span>
            )}
          </>
        ) : (
          <>
            <label>
              Compare with
              <select
                value={base}
                onChange={(e) => {
                  compare(e.target.value as DriveOptions['baseline'])
                  show(false)
                }}
              >
                <option value="straight">Original visit order</option>
                <option value="volume">Most reports first</option>
              </select>
            </label>
            <label>
              Optimize for
              <select
                value={objective}
                onChange={(e) => {
                  prefer(e.target.value as DriveOptions['objective'])
                  show(false)
                }}
              >
                <option value="time">Driving time</option>
                <option value="distance">Mileage</option>
              </select>
            </label>
            <button className="link" onClick={reset}>
              Back to grid
            </button>
          </>
        )}
      </div>
    )
  const cost = (r: DriveRoute) => (
    <>
      <span>{time(r.seconds)}</span>
      <span>{miles(r.meters)}</span>
    </>
  )
  const score =
    plan?.optimized && active ? (
      <div className="drive-metrics" aria-live="polite">
        <button
          aria-pressed={active === plan.baseline}
          disabled={!plan.baseline}
          onClick={() => show(true)}
        >
          <b>{base === 'straight' ? 'Original order' : 'Most reports first'}</b>
          {plan.baseline ? cost(plan.baseline) : <span>No route</span>}
        </button>
        <button aria-pressed={active === plan.optimized} onClick={() => show(false)}>
          <b>Optimized order</b>
          {cost(plan.optimized)}
        </button>
        {plan.savings && plan.baseline ? (
          <div>
            <b>Estimated difference</b>
            {delta(Math.round(plan.baseline.seconds) - Math.round(plan.optimized.seconds), 'time')}
            {delta(
              (Math.round(plan.baseline.meters / 16.09344) -
                Math.round(plan.optimized.meters / 16.09344)) *
                16.09344,
              'distance',
            )}
          </div>
        ) : null}
      </div>
    ) : null
  const status = active
    ? shape?.error
      ? 'Route line unavailable. Estimates use road distances.'
      : !shape
        ? 'Drawing route…'
        : ''
    : ''
  return {
    active,
    roads,
    display,
    controls,
    score,
    status,
    plan,
    path: shape?.path,
    reset,
    show,
    leg: (i: number) =>
      active && i
        ? time(active.legs[i - 1].seconds) + ' · ' + miles(active.legs[i - 1].meters)
        : 'Start',
  }
}
