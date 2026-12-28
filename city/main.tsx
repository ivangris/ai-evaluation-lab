import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  ExternalLink,
  LayoutDashboard,
  Map,
  MapPin,
  RefreshCw,
  SlidersHorizontal,
  X,
  CircleHelp,
  Sparkles,
  Locate,
  LandPlot,
} from 'lucide-react'
import {
  cities,
  ids,
  initial,
  report,
  loadCity,
  rangeLabel,
  iso,
  dateLabel,
  num,
  pct,
  live,
  nextLiveCheck,
  download,
  binary,
  type City,
  type Dataset,
  type Selection,
  type Manifest,
  type Report,
} from './data'
import { RequestMap } from './Map'
import { Highlights, InsightPage } from './Insights'
import {
  analysis,
  joinHistory,
  type Story,
  type Station,
  type EventRecord,
  type Notice,
  spanLabel,
} from './findings'
import { Indicators, Trends, Services, Mix, Comparison, filteredNames, filteredValues } from './Charts'
import '@fontsource-variable/inter'
import '@fontsource-variable/manrope'
import './styles.css'
import './insights.css'
import './areas.css'
import { Hotspots } from './Hotspots'
import { recurring, exportHot } from './recurrence'
import { FieldButton, FieldLauncher, useFieldButtonAtTop } from './FieldLauncher'
import { fieldOptions } from './fieldPlan'
import { isRainService } from './weatherLag.ts'
import type { Forecast, Conditions } from './projections'
import { TimingCompare } from './Timing'
import { Districts } from './Districts'
import { districtStats, type Boundaries } from './areas'
import { population, populationUrl, populationYear, rateLabel, rankFlip } from './population'
import { view } from './findings'
import { ThemeButton } from './ThemeButton'
import './theme.css'

const tabs = [
  ['overview', 'Overview', LayoutDashboard],
  ['insights', 'Insights', Sparkles],
  ['districts', 'Districts', LandPlot],
  ['hotspots', 'Hotspots', Locate],
  ['map', 'Map explorer', Map],
  ['compare', 'Compare cities', ArrowLeftRight],
] as const
type Tab = (typeof tabs)[number][0]
function tab(): Tab {
  if (location.hash.startsWith('#map?')) return 'map'
  if (
    location.hash === '#districts' &&
    new URLSearchParams(location.search).get('city') &&
    new URLSearchParams(location.search).get('city') !== 'elpaso'
  )
    return 'overview'
  return tabs.find(([k]) => k === location.hash.slice(1))?.[0] || 'overview'
}
function fromURL() {
  const query = new URLSearchParams(location.search)
  if (location.hash.startsWith('#map?'))
    new URLSearchParams(location.hash.slice(5)).forEach((value, key) => query.set(key, value))
  const city = ids.find((c) => c === query.get('city')) || 'elpaso'
  const against =
    ids.find((c) => c !== city && c === query.get('against')) || (city === 'elpaso' ? 'dc' : 'elpaso')
  const days = Number(query.get('days')),
    ago = Number(query.get('ago'))
  const valid =
    Number.isInteger(days) && Number.isInteger(ago) && days >= 2 && ago >= 0 && 2 * days + ago <= 180
  const status = query.get('status')
  const plan = query.get('plan')
  const selection: Selection = {
    start: valid ? 180 - ago - days : initial.start,
    end: valid ? 179 - ago : initial.end,
    group: (query.get('group') || '').slice(0, 60),
    service: (query.get('service') || '').slice(0, 200),
    plan: tab() === 'map' && (plan === '1' || plan === 'all') ? plan : undefined,
    status: status === 'open' || status === 'closed' || status === 'other' ? status : 'total',
    focus: query.has('on')
      ? { start: query.get('on')!, end: query.get('until') || query.get('on')! }
      : undefined,
    vs: query.get('vs') || undefined,
    outlook: ['week', 'season', 'rain'].includes(query.get('view') || '')
      ? (query.get('view') as Selection['outlook'])
      : undefined,
    hotCell: /^\d{1,4}-\d{1,4}$/.test(query.get('cell') || '') ? query.get('cell')! : undefined,
    hotSpan: ['all', '6', '12', '2026'].includes(query.get('history') || '')
      ? query.get('history')!
      : undefined,
    hotZone:
      city === 'elpaso' && /^[1-8]$/.test(query.get('zone') || '')
        ? Number(query.get('zone'))
        : undefined,
    hotMin:
      [2, 3, 6, 9, 12].includes(Number(query.get('min'))) &&
      !(Number(query.get('min')) > 6 && query.get('history') === '6')
        ? Number(query.get('min'))
        : undefined,
    hotMonth: /^\d{4}-\d\d$/.test(query.get('month') || '') ? query.get('month')! : undefined,
    normalized: query.get('unit') === 'per10k',
    district: /^[1-8]$/.test(query.get('district') || '') ? Number(query.get('district')) : undefined,
  }
  return { city, against, selection }
}
function urlFor(city: City, second: City, filter: Selection, page: Tab) {
  const query = new URLSearchParams()
  query.set('city', city)
  if (page === 'compare') query.set('against', second)
  if (filter.start !== 150 || filter.end !== 179)
    query.set('days', String(1 + filter.end - filter.start))
  if (filter.end !== 179) query.set('ago', String(179 - filter.end))
  if (filter.status !== 'total') query.set('status', filter.status)
  if (filter.group) query.set('group', filter.group)
  if (filter.service && page !== 'compare') query.set('service', filter.service)
  if (page === 'map' && filter.plan) query.set('plan', filter.plan)
  if (page === 'compare' && filter.normalized) query.set('unit', 'per10k')
  if (page === 'hotspots') {
    if (filter.hotCell) query.set('cell', filter.hotCell)
    if (filter.hotSpan) query.set('history', filter.hotSpan)
    if (filter.hotMin) query.set('min', String(filter.hotMin))
    if (filter.hotZone) query.set('zone', String(filter.hotZone))
    if (filter.hotMonth) query.set('month', filter.hotMonth)
  }
  if (page === 'insights' && filter.outlook) query.set('view', filter.outlook)
  if (page === 'districts' && filter.district) query.set('district', String(filter.district))
  if (page === 'insights' || page === 'districts' || page === 'compare') {
    if (filter.focus) {
      query.set('on', filter.focus.start)
      if (filter.focus.start !== filter.focus.end) query.set('until', filter.focus.end)
    }
    if (filter.vs && page !== 'compare') query.set('vs', filter.vs)
  }
  return location.pathname + (query.size ? '?' + query : '') + '#' + page
}
function CitySelect({
  city,
  choose,
  second = false,
  exclude,
}: {
  city: City
  choose: (c: City) => void
  second?: boolean
  exclude?: City
}) {
  const [open, toggle] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) toggle(false)
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('focusin', outside)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('focusin', outside)
    }
  }, [])
  return (
    <div
      className="city-select"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === 'Escape') toggle(false)
      }}
    >
      <button
        className="city-name"
        aria-expanded={open}
        aria-label={(second ? 'Comparison city' : 'City') + ', ' + cities[city].name}
        onClick={() => toggle(!open)}
      >
        {cities[city].name}
        <ChevronDown size={22} strokeWidth={2.3} />
      </button>
      {open && (
        <div className="city-menu">
          {ids
            .filter((id) => id !== exclude)
            .map((id) => (
              <button
                key={id}
                aria-pressed={id === city}
                onClick={() => {
                  toggle(false)
                  choose(id)
                }}
              >
                <MapPin size={16} />
                <span>
                  {cities[id].name}
                  <small>{cities[id].state}</small>
                </span>
                {id === city && <Check size={16} />}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-body">
        <div className="panel-head">
          <h2>{title}</h2>
          <button className="square" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
type FormProps = { f: Selection; update: (f: Selection) => void; close: () => void }
function Dates({
  f,
  update,
  close,
  m,
  historyStart,
  compare = false,
}: { m: Manifest; historyStart?: string; compare?: boolean } & FormProps) {
  const [a, start] = useState((historyStart && f.focus?.start) || iso(m.start, f.start)),
    [b, end] = useState((historyStart && f.focus?.end) || iso(m.start, f.end))
  const offset = (d: string) => (Date.parse(d) - Date.parse(m.start)) / 86400000
  const n = offset(b) - offset(a) + 1,
    valid =
      !!a &&
      !!b &&
      (historyStart
        ? n >= 1 && n <= 366 && a >= historyStart && b <= m.end
        : n >= 2 && offset(a) >= n && offset(b) <= 179)
  return (
    <Modal title="Reporting period" close={close}>
      <div className="fields">
        <div className="presets">
          {[7, 14, 30, 60, 90].map((v) => (
            <button
              key={v}
              className={v === n && b === m.end ? 'selected' : ''}
              onClick={() => {
                start(iso(m.end, 1 - v))
                end(m.end)
              }}
            >
              {v} days
            </button>
          ))}
        </div>
        {!historyStart && (
          <button
            className="link"
            onClick={() => {
              update({
                ...f,
                focus: { start: '2026-01-01', end: m.end > '2026-12-31' ? '2026-12-31' : m.end },
                vs: undefined,
              })
              location.hash = 'insights'
            }}
          >
            View {m.end < '2026-12-31' ? '2026 year to date' : '2026'} in Insights{' '}
            <ArrowUpRight size={15} />
          </button>
        )}
        <div className="date-pair">
          <label>
            From
            <input
              type="date"
              min={historyStart || iso(m.start, 2)}
              max={historyStart ? m.end : iso(m.end, -1)}
              value={a}
              onChange={(e) => start(e.target.value)}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              min={historyStart || iso(m.start, 3)}
              max={m.end}
              value={b}
              onChange={(e) => end(e.target.value)}
            />
          </label>
        </div>
        <p>
          {valid
            ? compare
              ? n + ' days in both cities'
              : historyStart && iso(a, -n) < historyStart
                ? 'No earlier period covers all selected dates.'
                : 'Compared with ' + rangeLabel(m.start, offset(a) - n, offset(a) - 1)
            : historyStart
              ? 'Choose 1–366 days from ' +
                dateLabel(historyStart, true) +
                ' through ' +
                dateLabel(m.end, true) +
                '.'
              : 'Choose 2–90 days with an equal prior period available since ' +
                dateLabel(m.start, true) +
                '.'}
        </p>
        <div className="form-actions">
          <button onClick={close}>Cancel</button>
          <button
            disabled={!valid}
            className="primary"
            onClick={() =>
              update(
                n < 2 || offset(a) < n
                  ? { ...f, focus: { start: a, end: b }, vs: undefined }
                  : { ...f, start: offset(a), end: offset(b), focus: undefined, vs: undefined },
              )
            }
          >
            Apply dates
          </button>
        </div>
      </div>
    </Modal>
  )
}
function Filters({
  f,
  update,
  close,
  types,
  compare,
}: { types: [string, string][]; compare: boolean } & FormProps) {
  const [value, set] = useState(f)
  const groups = [...new Set(types.map((t) => t[1]))].sort()
  const services = types
    .filter((t) => !value.group || t[1] === value.group)
    .map((t) => t[0])
    .sort()
  return (
    <Modal title="Filters" close={close}>
      <div className="fields">
        <label>
          Service group
          <select
            value={value.group}
            onChange={(e) => set({ ...value, group: e.target.value, service: '' })}
          >
            <option value="">All groups</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        {!compare && (
          <label>
            Service type
            <select value={value.service} onChange={(e) => set({ ...value, service: e.target.value })}>
              <option value="">All services</option>
              {services.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Status
          <select
            value={value.status}
            onChange={(e) => set({ ...value, status: e.target.value as Selection['status'] })}
          >
            <option value="total">All statuses</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
            <option value="other">Other</option>
          </select>
        </label>
        {compare && <p>Both cities use the same filters. Groupings combine local service names.</p>}
        <div className="form-actions">
          <button onClick={() => update({ ...f, service: '', group: '', status: 'total' })}>
            Clear filters
          </button>
          <button className="primary" onClick={() => update(value)}>
            Apply filters
          </button>
        </div>
      </div>
    </Modal>
  )
}
function Sources({ m, close, refresh }: { m: Manifest; close: () => void; refresh: () => void }) {
  return (
    <Modal title="Data sources" close={close}>
      <div className="fields sources">
        <div className="fresh">
          <div>
            <b>Shared 180-day snapshot</b>
            <p>{rangeLabel(m.start, 0, 179)}</p>
            <p>
              Snapshot generated{' '}
              {new Date(m.checked).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
          </div>
          <button
            className="square"
            aria-label="Refresh published data"
            onClick={() => {
              refresh()
              close()
            }}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        <p>
          The dashboard uses your selected dates. The snapshot ends on the latest complete day shared by
          all five cities. Earlier records are available in historical views. The citywide badge shows
          one day from a separate feed, or Houston’s daily export.
        </p>
        {ids.map((c) => (
          <div key={c}>
            <a href={cities[c].link} target="_blank" rel="noreferrer">
              {cities[c].name} <ExternalLink size={14} />
            </a>
            <p>
              {cities[c].agency} · {num(m.totals[c])} records
            </p>
            <p>{cities[c].info}</p>
          </div>
        ))}
        <p>
          DC data © District of Columbia,{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>
          . CityScope groups records by local creation date, service, status and approximate location.
        </p>
        <p>
          Insights use{' '}
          <a
            href="https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/"
            target="_blank"
            rel="noreferrer"
          >
            US federal holidays
          </a>{' '}
          and{' '}
          <a target="_blank" rel="noreferrer" href="https://docs.rcc-acis.org/acisws/">
            ACIS station observations
          </a>
          . History starts in January 2026 and in April 2025 for El Paso. Local events link to their
          sources. El Paso and Sun Metro release indexes are checked daily.
        </p>
        <p>
          Rates use{' '}
          <a href={populationUrl} target="_blank" rel="noreferrer">
            July {populationYear} Census estimates
          </a>{' '}
          for city limits. El Paso uses the{' '}
          <a
            href="https://gis.elpasotexas.gov/accela/rest/services/311/RepresentativeDistricts/MapServer/0"
            target="_blank"
            rel="noreferrer"
          >
            city’s council boundaries
          </a>{' '}
          for all dates.
        </p>
        <p>
          Map data ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap contributors
          </a>{' '}
          via{' '}
          <a href="https://protomaps.com" target="_blank" rel="noreferrer">
            Protomaps
          </a>
          .
        </p>
      </div>
    </Modal>
  )
}
function Guide({ close }: { close: () => void }) {
  return (
    <Modal title="Reading the metrics" close={close}>
      <div className="fields sources">
        <div>
          <b>Requests</b>
          <p>
            Records created in the selected period, using each city’s local dates. Multiple reports can
            refer to one incident. Reporting access and available services differ by city.
          </p>
        </div>
        <div>
          <b>Open and closed</b>
          <p>
            Current status of those requests at the last daily update. Open counts exclude older requests
            outside the date range. Some records have other statuses such as cancelled.
          </p>
        </div>
        <div>
          <b>Closure rate</b>
          <p>
            Closed records divided by all matching requests. Recent requests have had less time to close.
            A closed case can include a transfer or duplicate.
          </p>
        </div>
        <div>
          <b>Change</b>
          <p>
            The default comparison uses the same number of preceding days. Closure rate changes use
            percentage points (pp). An arrow indicates direction. “New” means there were no prior
            requests.
          </p>
        </div>
        <div>
          <b>City highlights</b>
          <p>
            Rises and drops rank by the change in report count. A service needs five reports in each
            period and a change of at least three. Annual peaks match the two busiest dates across the
            available history.
          </p>
        </div>
        <div>
          <b>Request map</b>
          <p>
            Locations are grouped into approximate 500 m cells. Heat shows relative concentration in the
            current view. Cluster numbers add nearby cells. Records without a usable location remain in
            the totals.
          </p>
        </div>
        <div>
          <b>Recurring hotspots</b>
          <p>
            Each 500 m cell is ranked by how many months the same service appears there. A month with
            multiple reports counts once. A marker can represent repeated reports, several incidents or a
            shared reporting location. Playback uses a fixed scale across months.
          </p>
        </div>
        <div>
          <b>Districts</b>
          <p>
            Districts use the same boundaries throughout the record. Locations outside a single district
            stay in citywide totals only. A local service share compares its proportion of all reports
            with the other seven districts. When a full earlier period is unavailable, the change uses
            the final two equal windows of up to 30 days.
          </p>
        </div>
        <div>
          <b>City comparisons</b>
          <p>
            Per 10,000 divides each count by the selected city’s 2025 population and multiplies by
            10,000. Group shares divide each service group’s volume by matching requests in its city.
            Local service definitions, duplicates, reporting channels and population sizes affect
            comparisons.
          </p>
        </div>
      </div>
    </Modal>
  )
}
function Latest({
  city,
  m,
  dashboard,
  dailyTotal,
  refresh,
}: {
  city: City
  m?: Manifest
  dashboard?: string
  dailyTotal?: number
  refresh: () => void
}) {
  const [open, show] = useState(false)
  const [result, set] = useState<Awaited<ReturnType<typeof live>> | null>()
  const [checking, check] = useState(false)
  const [version, retry] = useState(0)
  const daily = city === 'houston'
  useEffect(() => {
    if (daily) return
    let active = true,
      controller: AbortController | undefined,
      timer: number | undefined
    const poll = async () => {
      window.clearTimeout(timer)
      controller?.abort()
      if (document.hidden) return
      const request = new AbortController()
      controller = request
      const timeout = window.setTimeout(() => request.abort(), 12000)
      check(true)
      try {
        const latest = await live(city, request.signal)
        if (active && controller === request) set(latest)
      } catch {
        if (active && controller === request) set(null)
      } finally {
        window.clearTimeout(timeout)
        if (active && controller === request) {
          check(false)
          timer = window.setTimeout(poll, nextLiveCheck(city))
        }
      }
    }
    const visibility = () => {
      if (!document.hidden) void poll()
    }
    void poll()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      active = false
      controller?.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [city, version, daily])
  const day = daily ? m?.end : result?.day
  const at = daily && m ? new Date(m.checked) : result?.at
  const count = daily ? dailyTotal : result?.value
  const scope = result?.period
  const today = scope === 'today'
  const dated = day && count != null
  const label = dated
    ? (today ? 'Today' : scope === 'yesterday' ? 'Yesterday' : dateLabel(day)) +
      ' · ' +
      num(count) +
      ' citywide'
    : result === null
      ? 'Feed unavailable'
      : 'Checking feed…'
  const metadata = cities[city]
  return (
    <>
      <button
        className={'live' + (today ? '' : ' pending')}
        onClick={() => show(true)}
        aria-haspopup="dialog"
        disabled={!dated && result !== null}
        title="About the citywide count"
      >
        <i />
        {label}
        <ChevronRight size={13} />
      </button>
      {open && (
        <Modal title="Citywide reports" close={() => show(false)}>
          <div className="fields feed-info">
            {dated && at ? (
              <div className="feed-count">
                <span>
                  {metadata.name} · {dateLabel(day, true)}
                </span>
                <strong>
                  {num(count)} {count === 1 ? 'report' : 'reports'}
                  {today ? ' so far' : ''}
                </strong>
                <small>
                  {daily ? 'Daily export checked' : 'City feed checked'}{' '}
                  {at.toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                    timeZone: metadata.tz,
                    timeZoneName: 'short',
                  })}
                </small>
              </div>
            ) : (
              <strong>Citywide count temporarily unavailable.</strong>
            )}
            <p>
              {dated
                ? city === 'elpaso'
                  ? 'All 11 tracked EP311 categories, citywide. '
                  : 'All tracked services, citywide. '
                : 'The published dashboard is still available. '}
              {today
                ? 'Checked every five minutes.'
                : daily
                  ? 'Houston publishes a daily export.'
                  : dated
                    ? 'Latest reporting day available.'
                    : ''}
            </p>
            <div className="feed-dates">
              <span>{dashboard ? 'Dashboard dates' : 'Demand planning'}</span>
              {dashboard && <b>{dashboard}</b>}
              {m && (
                <p>
                  {dashboard ? 'Filters apply to these dates only. ' : ''}
                  {today
                    ? 'Today’s count is separate from the published totals.'
                    : 'Published 311 history runs through ' + dateLabel(m.end, true) + '.'}
                </p>
              )}
            </div>
            <div className="feed-actions">
              <a href={metadata.link} target="_blank" rel="noreferrer">
                {metadata.agency} <ExternalLink size={14} />
              </a>
              <button
                className="small"
                disabled={checking}
                onClick={() => (daily ? refresh() : retry((v) => v + 1))}
              >
                <RefreshCw size={14} />
                {checking ? 'Checking…' : 'Refresh count'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
function CitySummary({
  r,
  second,
  choose,
  exclude,
}: {
  r: Report
  second: boolean
  choose: (c: City) => void
  exclude: City
}) {
  const s = r.current,
    v = s.total
  const stats =
    s.f.status === 'total'
      ? [
          ['Requests', num(v.total)],
          ['Closed', num(v.closed)],
          ['Open', num(v.open)],
          ['Closure rate', pct(v.closed, v.total)],
        ]
      : filteredValues(s).map((value, i) => [filteredNames[i], num(Math.round(value * 10) / 10)])
  return (
    <div className={'panel city-stat ' + (second ? 'secondary' : '')}>
      <div className="city-row">
        <i />
        <CitySelect city={s.d.city} choose={choose} second={second} exclude={exclude} />
      </div>
      <div className="city-totals">
        {stats.map(([name, n], i) => {
          const value = s.f.status === 'total' ? [v.total, v.closed, v.open][i] : filteredValues(s)[i]
          return (
            <div key={name}>
              <span>{name}</span>
              <strong>{s.f.normalized && i < 3 ? rateLabel(value, s.d.city) : n}</strong>
              {s.f.normalized && i < 3 && (
                <small>
                  {n} {s.f.status !== 'total' && i === 1 ? 'per day' : 'reports'}
                </small>
              )}
            </div>
          )
        })}
      </div>
      <div className="pop-count">
        {num(population[s.d.city])} residents · {populationYear} estimate{' '}
        {s.f.normalized ? '' : ' · ' + rateLabel(v.total, s.d.city) + ' per 10k'}
      </div>
    </div>
  )
}
function App() {
  const [page, setPage] = useState(tab),
    [city, setCity] = useState<City>(() => fromURL().city),
    [second, change] = useState<City>(() => fromURL().against)
  const [mode, layer] = useState('Heatmap'),
    [filter, setFilter] = useState(() => fromURL().selection)
  const [files, store] = useState<Partial<Record<City, Dataset>>>({}),
    [m, meta] = useState<Manifest>(),
    [error, fail] = useState(false),
    [version, setVersion] = useState(0)
  const [dialog, show] = useState(''),
    close = () => show('')
  const compare = page === 'compare'
  const [archive, setArchive] = useState<Partial<Record<City, Dataset>>>({})
  const [boundaries, setBoundaries] = useState<Boundaries>()
  const district = page === 'districts' && city === 'elpaso'
  const hot = page === 'hotspots'
  const planning = page === 'insights' && !!filter.outlook
  const fieldPlanning = page === 'map' && !!filter.plan
  const buttonAtTop = useFieldButtonAtTop()
  const [weather, setWeather] = useState<Partial<Record<City, Forecast>>>({})
  const [conditions, setConditions] = useState<Partial<Record<City, Conditions>>>({})
  const longer = page === 'insights' || district || compare || hot
  const needsHistory = longer || fieldPlanning
  const [stations, setStations] = useState<Partial<Record<City, Station>>>({})
  const [events, setEvents] = useState<EventRecord[]>([])
  const [notices, setNotices] = useState<Notice[]>([])
  const refresh = () => {
    fail(false)
    setVersion((k) => k + 1)
  }
  const f = useMemo<Selection>(
    () =>
      compare
        ? { ...filter, service: '' }
        : planning
          ? {
              ...filter,
              status: 'total',
              outlook:
                filter.outlook === 'rain' && !isRainService(city, filter.service)
                  ? 'week'
                  : filter.outlook,
            }
          : filter,
    [filter, compare, city, planning],
  )
  const update = (v: Selection) => {
    setFilter(v)
    close()
  }
  const pick = (c: City) => {
    if (district && c !== 'elpaso') setPage('overview')
    if (c === second) change(city)
    setCity(c)
    setFilter((o) => ({
      ...o,
      service: '',
      focus: o.focus && o.focus.start >= '2026-01-01' ? o.focus : undefined,
      vs: undefined,
      district: undefined,
      hotCell: undefined,
      hotZone: undefined,
      hotMonth: undefined,
    }))
  }
  const chooseGroup = (g: string) =>
    setFilter((o) => ({ ...o, group: g === o.group ? '' : g, service: '' }))
  useEffect(() => {
    history.replaceState({ city, second, filter, page }, '', urlFor(city, second, filter, page))
    document.title = (compare ? 'Compare cities' : cities[city].name + ' 311') + ' · CityScope'
  }, [city, second, filter, page])
  useEffect(() => {
    const handle = (e: PopStateEvent) => {
      if (e.state?.page) {
        setCity(e.state.city)
        change(e.state.second)
        setFilter(e.state.filter)
      } else if (location.hash.startsWith('#map?')) {
        const incoming = fromURL()
        setCity(incoming.city)
        change(incoming.against)
        setFilter(incoming.selection)
      } else setFilter((o) => (o.plan ? { ...o, plan: undefined } : o))
      setPage(tab())
      window.scrollTo(0, 0)
      close()
    }
    window.addEventListener('popstate', handle)
    return () => window.removeEventListener('popstate', handle)
  }, [])
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const r = await fetch('./data/manifest.json', { cache: 'no-cache' })
        if (!r.ok) throw new Error()
        const data = (await r.json()) as Manifest
        if (active) {
          meta(data)
          store({})
          setArchive({})
          fail(false)
        }
      } catch {
        if (active) fail(true)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [version])
  useEffect(() => {
    if (!m) return
    let current = true
    const get = async (file: string) => {
      const response = await fetch('./context/' + file + '.json?v=' + encodeURIComponent(m.checked))
      if (!response.ok) throw Error(file)
      return response.json()
    }
    get('forecast')
      .then((v) => {
        if (current) setWeather(v.cities)
      })
      .catch(() => {
        if (current) setWeather({})
      })
    get('conditions')
      .then((v) => {
        if (current) setConditions(v)
      })
      .catch(() => {
        if (current) setConditions({})
      })
    get('weather')
      .then((v) => {
        if (current) setStations(v.cities)
      })
      .catch(() => {
        if (current) setStations({})
      })
    get('events')
      .then((v) => {
        if (current) setEvents(v)
      })
      .catch(() => {
        if (current) setEvents([])
      })
    get('notices')
      .then((v) => {
        if (current) setNotices(v)
      })
      .catch(() => {
        if (current) setNotices([])
      })
    get('districts')
      .then((v) => {
        if (current) setBoundaries(v)
      })
      .catch(() => {
        if (current) fail(true)
      })
    return () => {
      current = false
    }
  }, [m])
  useEffect(() => {
    if (!m) return
    let active = true
    const need = (compare ? [city, second] : [city]).filter((id) => !files[id])
    if (need.length) {
      fail(false)
      Promise.all(need.map((c) => loadCity(c, m)))
        .then((list) => {
          if (active)
            store((prev) => ({ ...prev, ...Object.fromEntries(list.map((item) => [item.city, item])) }))
        })
        .catch(() => {
          if (active) fail(true)
        })
    }
    return () => {
      active = false
    }
  }, [m, city, second, compare])
  useEffect(() => {
    if (!m) return
    let active = true
    const need = (compare ? [city, second] : [city]).filter(
      (id) => !archive[id] && (id === 'elpaso' || needsHistory),
    )
    Promise.all(
      need.map((id) =>
        binary<Dataset>('./context/' + id + '.bin?v=' + encodeURIComponent(m.checked)).then((d) => {
          if (d.city !== id || iso(d.start, d.days.length) !== m.start) throw Error('History changed')
          return d
        }),
      ),
    )
      .then((list) => {
        if (active && list.length)
          setArchive((o) => ({ ...o, ...Object.fromEntries(list.map((d) => [d.city, d])) }))
      })
      .catch(() => {
        if (active && needsHistory) fail(true)
      })
    return () => {
      active = false
    }
  }, [m, city, second, needsHistory, compare])
  const current = useMemo(() => files[city] && report(files[city]!, f), [files[city], f])
  const visits = useMemo(
    () => (current && (page === 'overview' || page === 'map') ? fieldOptions(current.current) : []),
    [current, page],
  )
  const firstService = visits.find((o) => o.name === f.service)?.name || visits[0]?.name
  useEffect(() => {
    if (fieldPlanning && !f.service && firstService) setFilter((o) => ({ ...o, service: firstService }))
  }, [fieldPlanning, f.service, firstService])
  function launchVisits() {
    const next: Selection = { ...f, plan: '1', service: firstService || f.service }
    history.pushState({ city, second, filter: next, page: 'map' }, '', urlFor(city, second, next, 'map'))
    update(next)
    setPage('map')
    window.scrollTo(0, 0)
  }
  const fieldAction =
    !fieldPlanning && (page === 'overview' || page === 'map') ? (
      <FieldButton launch={launchVisits} service={firstService} />
    ) : undefined
  const mapServices = useMemo(
    () =>
      page === 'map' && files[city] && f.service ? report(files[city]!, { ...f, service: '' }) : current,
    [current, page, files, city, f],
  )
  const extended = useMemo(
    () => (files[city] && archive[city] ? joinHistory(files[city]!, archive[city]!) : files[city]),
    [files[city], archive[city], city],
  )
  const against = useMemo(
    () =>
      compare && files[second] && archive[second]
        ? joinHistory(files[second]!, archive[second]!)
        : files[second],
    [compare, files[second], archive[second], second],
  )
  const inspection = useMemo(
    () =>
      current && extended && longer && !hot && (!compare || (!!f.focus && f.focus.start >= '2026-01-01'))
        ? analysis(extended, current.current)
        : null,
    [extended, current, longer, compare, hot],
  )
  const hotspots = useMemo(
    () => (hot && extended && archive[city] ? recurring(extended, f) : undefined),
    [hot, extended, archive[city], f.hotZone, f.hotMin, f.hotSpan, f.service, f.group, f.status],
  )
  const areaData = useMemo(
    () =>
      district && inspection && inspection.actual.d.districts
        ? districtStats(inspection, f.district)
        : undefined,
    [district, inspection, f.district],
  )
  useEffect(() => {
    if (areaData && !f.district && archive[city])
      setFilter((o) => ({ ...o, district: areaData.selected }))
  }, [areaData, f.district, archive, city])
  const a = compare && inspection && current ? { ...current, current: inspection.actual } : current
  const inspect = (story: Story) => {
    const next: Selection = {
      ...f,
      service: story.service,
      outlook: undefined,
      focus: story.focus,
      vs: story.vs || (story.focus && story.focus.start === story.focus.end ? 'weekdays' : undefined),
    }
    history.pushState(
      { city, second, filter: next, page: 'insights' },
      '',
      urlFor(city, second, next, 'insights'),
    )
    setFilter(next)
    setPage('insights')
    window.scrollTo(0, 0)
  }
  const b = useMemo(() => {
    if (!compare || !files[second]) return
    const r = report(files[second]!, f)
    if (inspection && against && inspection.dates.start >= against.start)
      r.current = view(against, f, inspection.dates)
    return r
  }, [files[second], compare, f, inspection, against])
  const groups = [
    ...new Set([...(a?.current.d.types || []), ...(b?.current.d.types || [])].map((t) => t[1])),
  ]
  const n = f.end - f.start + 1,
    activeFilters = [f.group, f.service, f.status === 'total' ? '' : f.status].filter(Boolean)
  const visibleFilters =
    fieldPlanning && visits.some((option) => option.name === f.service)
      ? activeFilters.filter((name) => name !== f.service)
      : activeFilters
  const dashboard = planning
    ? undefined
    : hotspots
      ? spanLabel({ start: hotspots.months[0].start, end: hotspots.months.at(-1)!.end })
      : inspection
        ? spanLabel(inspection.dates)
        : m && rangeLabel(m.start, f.start, f.end)
  const ready =
    a &&
    m &&
    (!compare || b) &&
    (!needsHistory || (!!archive[city] && (!compare || !!archive[second]))) &&
    (!district || (!!areaData && !!boundaries))
  const flip =
    compare && a && b
      ? rankFlip(a.current.d.city, a.current.total.total, b.current.d.city, b.current.total.total)
      : null
  const mapProps = {
    mode,
    setMode: (next: string) => {
      if (next === 'Hotspots') {
        update({
          ...f,
          hotZone: district ? areaData?.selected : undefined,
          hotCell: undefined,
          hotMonth: undefined,
        })
        location.hash = 'hotspots'
      } else if (next === 'Districts') {
        location.hash = 'districts'
      } else layer(next)
    },
  }
  return (
    <>
      <header>
        <div className="wrap header-inner">
          <a className="brand" href="#overview">
            <img src="./mark.svg" alt="" />
            CityScope
          </a>
          <nav className={city === 'elpaso' ? 'has-districts' : ''}>
            {tabs
              .filter(([k]) => k !== 'districts' || city === 'elpaso')
              .map(([k, v, Icon]) => (
                <a key={k} aria-label={v} href={'#' + k} aria-current={k === page ? 'page' : undefined}>
                  <Icon size={17} />
                  <span className="full-tab">{v}</span>
                  <span className="small-tab">
                    {k === 'map' ? 'Map' : k === 'compare' ? 'Compare' : v}
                  </span>
                </a>
              ))}
          </nav>
          <div className="utilities">
            <button
              disabled={!m}
              aria-label="Data sources"
              title="Data sources"
              className="source-link"
              onClick={() => show('sources')}
            >
              <Database size={16} />
              Data sources
            </button>
            <ThemeButton />
            <button
              title="Reading the metrics"
              aria-label="Reading the metrics"
              className="help"
              onClick={() => show('guide')}
            >
              <CircleHelp size={19} />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="toolbar">
          <div>
            <div className="title-row">
              {compare ? (
                <h1>Compare cities</h1>
              ) : (
                <>
                  <h1>
                    <CitySelect city={city} choose={pick} />
                  </h1>
                  <Latest
                    key={city + version}
                    city={city}
                    m={m}
                    dashboard={dashboard}
                    refresh={refresh}
                    dailyTotal={
                      city === 'houston' && files[city]
                        ? report(files[city]!, { ...initial, start: 179 }).current.total.total
                        : undefined
                    }
                  />
                </>
              )}
            </div>
            <p>
              {planning ? (
                '311 service requests · Demand planning'
              ) : (
                <>
                  311 dashboard dates <span>·</span> {dashboard}
                </>
              )}
            </p>
          </div>
          {!planning && (
            <div className="controls">
              {!hot && (
                <button disabled={!m || !ready} onClick={() => show('dates')}>
                  <CalendarDays />
                  {inspection && f.focus
                    ? 'Custom dates'
                    : f.end === 179
                      ? 'Last ' + n + ' days'
                      : 'Custom dates'}
                  <ChevronDown size={15} />
                </button>
              )}
              <button disabled={!ready} onClick={() => show('filters')}>
                <SlidersHorizontal /> Filters
                {activeFilters.length ? ' (' + activeFilters.length + ')' : ''}
              </button>
              <button
                className="primary"
                disabled={!ready}
                onClick={() =>
                  hotspots && extended
                    ? exportHot(extended, f, hotspots)
                    : a &&
                      download(
                        areaData
                          ? [areaData.local, areaData.rest]
                          : b
                            ? [a.current, b.current]
                            : [inspection?.actual || a.current],
                      )
                }
              >
                <Download /> Export CSV
              </button>
            </div>
          )}
        </div>
        {ready && buttonAtTop && fieldAction && <div className="field-launch-top">{fieldAction}</div>}
        {m && longer && !hot && !planning && (
          <div className="scope-actions">
            <div className="seg">
              {[30, 90].map((days) => (
                <button
                  key={days}
                  aria-pressed={!f.focus && f.end === 179 && n === days}
                  onClick={() =>
                    update({ ...f, start: 180 - days, end: 179, focus: undefined, vs: undefined })
                  }
                >
                  {days}D
                </button>
              ))}
              <button
                aria-pressed={
                  f.focus?.start === '2026-01-01' &&
                  f.focus.end === (m.end > '2026-12-31' ? '2026-12-31' : m.end)
                }
                onClick={() =>
                  update({
                    ...f,
                    focus: { start: '2026-01-01', end: m.end > '2026-12-31' ? '2026-12-31' : m.end },
                    vs: undefined,
                  })
                }
              >
                {m.end < '2026-12-31' ? '2026 YTD' : '2026'}
              </button>
            </div>
            {compare ? (
              <div className="seg">
                <button aria-pressed={!f.normalized} onClick={() => update({ ...f, normalized: false })}>
                  Count
                </button>
                <button aria-pressed={!!f.normalized} onClick={() => update({ ...f, normalized: true })}>
                  Per 10,000 residents
                </button>
              </div>
            ) : city === 'elpaso' ? (
              <a href={district ? '#insights' : '#districts'}>
                {district ? 'Citywide insights' : 'Compare districts'} <ArrowUpRight size={14} />
              </a>
            ) : null}
          </div>
        )}
        {compare && f.focus && f.focus.start < '2026-01-01' && (
          <p className="note">
            Shared history starts January 2026. Showing the recent reporting period.
          </p>
        )}
        {!planning && visibleFilters.length > 0 && (
          <div className="chips">
            {visibleFilters.map((item, i) => (
              <button
                key={i}
                onClick={() =>
                  update({
                    ...f,
                    ...(item === f.service
                      ? { service: '' }
                      : item === f.group
                        ? { group: '' }
                        : { status: 'total' }),
                  })
                }
              >
                {item}
                <X size={13} />
              </button>
            ))}
            <button onClick={() => update({ ...f, group: '', service: '', status: 'total' })}>
              Clear all
            </button>
          </div>
        )}
        {error && (
          <div className="message" role="alert">
            Unable to load the latest published data. <button onClick={refresh}>Try again</button>
          </div>
        )}
        {!ready && !error && (
          <div className="loading" role="status">
            Loading city data…
          </div>
        )}
        {ready && a && m && (
          <>
            {hotspots && extended ? (
              <Hotspots key={city} d={extended} h={hotspots} f={f} update={update} />
            ) : areaData && boundaries ? (
              <Districts f={f} update={update} data={areaData} boundaries={boundaries} {...mapProps} />
            ) : inspection && !compare ? (
              <InsightPage
                key={city}
                info={inspection}
                f={f}
                update={update}
                {...mapProps}
                events={events}
                notices={notices}
                station={stations[city]}
                forecast={weather[city]}
                conditions={conditions[city]}
              />
            ) : compare && b ? (
              <div className="stack">
                <div className="twins">
                  <CitySummary r={a} choose={pick} second={false} exclude={second} />
                  <button aria-label="Swap cities" onClick={() => pick(second)} className="swap">
                    <ArrowLeftRight size={17} />
                  </button>
                  <CitySummary r={b} choose={change} second exclude={city} />
                </div>
                {flip && (
                  <button
                    className="reversal"
                    onClick={() => update({ ...f, normalized: !f.normalized })}
                  >
                    <ArrowLeftRight size={17} />
                    <span>
                      <b>{cities[flip.volume].name}</b> recorded more requests.{' '}
                      <b>{cities[flip.rate].name}</b> recorded more per 10,000 residents.
                    </span>
                    <strong>
                      {f.normalized ? 'See counts' : 'See rates'} <ChevronRight size={14} />
                    </strong>
                  </button>
                )}
                <div className="twins">
                  <Trends
                    r={a}
                    second={b.current}
                    key={a.current.days.length}
                    normalized={f.normalized}
                  />
                  <Comparison
                    a={a.current}
                    b={b.current}
                    select={chooseGroup}
                    normalized={f.normalized}
                  />
                </div>
                <p className="note">
                  {f.normalized
                    ? 'Request totals and service groups are shown per 10,000 residents. Raw counts remain visible.'
                    : 'Group shares use each city’s own total.'}{' '}
                  Population uses{' '}
                  <a href={populationUrl} target="_blank" rel="noreferrer">
                    {populationYear} Census city estimates
                  </a>
                  . Local reporting practices differ. Map intensity scales independently.
                </p>
                <TimingCompare a={a.current} b={b.current} />
                <div className="twins">
                  {[a, b].map((r) => (
                    <div key={r.current.d.city} className="city-map">
                      <h3>{cities[r.current.d.city].name}</h3>
                      <RequestMap summary={r.current} {...mapProps} allowDistricts={false} />
                    </div>
                  ))}
                </div>
              </div>
            ) : page === 'map' ? (
              <div className="map-explorer">
                {fieldPlanning && (
                  <FieldLauncher
                    s={a.current}
                    history={extended}
                    full={f.plan === 'all'}
                    onFullChange={(full) => update({ ...f, plan: full ? 'all' : '1' })}
                    options={visits}
                    choose={(service) => update({ ...f, service })}
                    close={() => update({ ...f, plan: undefined })}
                    clear={() =>
                      update(
                        f.status === 'total' || f.status === 'open'
                          ? { ...f, group: '', service: '' }
                          : { ...f, status: 'open' },
                      )
                    }
                    dates={() => show('dates')}
                  />
                )}
                <div>
                  <RequestMap summary={a.current} large {...mapProps} />
                  <p className="note">
                    {num(a.current.mapped)} of {num(a.current.total.total)} requests mapped · Approximate
                    500 m cells
                  </p>
                </div>
                <Services
                  compact
                  fieldAction={!buttonAtTop && fieldAction}
                  r={mapServices || a}
                  active={f.service}
                  select={(s) => update({ ...f, service: f.service === s ? '' : s })}
                />
              </div>
            ) : (
              <div className="stack">
                <Indicators r={a} />
                <Highlights r={a} history={extended} inspect={inspect} />
                <div className="panels">
                  <RequestMap
                    summary={a.current}
                    {...mapProps}
                    onExpand={() => {
                      location.hash = 'map'
                    }}
                  />
                  <Trends r={a} key={f.status} />
                </div>
                <div className="panels">
                  <Services
                    r={a}
                    key={city}
                    fieldAction={!buttonAtTop && fieldAction}
                    select={(s) => update({ ...f, service: s })}
                  />
                  <Mix s={a.current} choose={chooseGroup} />
                </div>
              </div>
            )}
            <footer>
              <span>
                {planning
                  ? 'Based on public 311 records'
                  : hotspots
                    ? num(hotspots.list.length) + ' recurring cells'
                    : areaData
                      ? num(areaData.local.total.total) + ' district requests'
                      : compare
                        ? 'Both cities'
                        : inspection
                          ? num(inspection.actual.mapped) + ' mapped'
                          : num(a.current.mapped) +
                            ' mapped · ' +
                            num(a.current.total.other) +
                            ' with other statuses'}{' '}
                · Updated {dateLabel(m.checked.slice(0, 10), true)}
              </span>
              <button onClick={() => show('guide')}>
                Reading the metrics <ArrowUpRight size={14} />
              </button>
            </footer>
          </>
        )}
        {dialog === 'dates' && m && (
          <Dates
            m={m}
            f={f}
            update={update}
            close={close}
            historyStart={compare ? '2026-01-01' : inspection?.actual.d.start}
            compare={compare}
          />
        )}
        {dialog === 'filters' && a && (
          <Filters
            f={f}
            compare={compare}
            types={
              compare
                ? groups.map((g) => ['', g])
                : (hot && extended ? extended : inspection?.actual.d || a.current.d).types
            }
            update={update}
            close={close}
          />
        )}
        {dialog === 'sources' && m && <Sources m={m} refresh={refresh} close={close} />}
        {dialog === 'guide' && <Guide close={close} />}
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
