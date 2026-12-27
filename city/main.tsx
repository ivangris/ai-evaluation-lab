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
  download,
  type City,
  type Dataset,
  type Selection,
  type Manifest,
  type Report,
} from './data'
import { RequestMap } from './Map'
import { Indicators, Trends, Services, Mix, Comparison, filteredNames, filteredValues } from './Charts'
import '@fontsource-variable/inter'
import '@fontsource-variable/manrope'
import './styles.css'

const tabs = [
  ['overview', 'Overview', LayoutDashboard],
  ['map', 'Map explorer', Map],
  ['compare', 'Compare cities', ArrowLeftRight],
] as const
type Tab = (typeof tabs)[number][0]
function tab(): Tab {
  return tabs.find(([k]) => k === location.hash.slice(1))?.[0] || 'overview'
}
function fromURL() {
  const query = new URLSearchParams(location.search)
  const city = ids.find((c) => c === query.get('city')) || 'dc'
  const against =
    ids.find((c) => c !== city && c === query.get('against')) || (city === 'elpaso' ? 'dc' : 'elpaso')
  const days = Number(query.get('days')),
    ago = Number(query.get('ago'))
  const valid =
    Number.isInteger(days) && Number.isInteger(ago) && days >= 2 && ago >= 0 && 2 * days + ago <= 180
  const status = query.get('status')
  const selection: Selection = {
    start: valid ? 180 - ago - days : initial.start,
    end: valid ? 179 - ago : initial.end,
    group: (query.get('group') || '').slice(0, 60),
    service: (query.get('service') || '').slice(0, 200),
    status: status === 'open' || status === 'closed' || status === 'other' ? status : 'total',
  }
  return { city, against, selection }
}
function urlFor(city: City, second: City, filter: Selection, page: Tab) {
  const query = new URLSearchParams()
  if (city !== 'dc') query.set('city', city)
  if (page === 'compare') query.set('against', second)
  if (filter.start !== 150 || filter.end !== 179)
    query.set('days', String(1 + filter.end - filter.start))
  if (filter.end !== 179) query.set('ago', String(179 - filter.end))
  if (filter.status !== 'total') query.set('status', filter.status)
  if (filter.group) query.set('group', filter.group)
  if (filter.service && page !== 'compare') query.set('service', filter.service)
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
function Dates({ f, update, close, m }: { m: Manifest } & FormProps) {
  const [a, start] = useState(iso(m.start, f.start)),
    [b, end] = useState(iso(m.start, f.end))
  const offset = (d: string) => (Date.parse(d) - Date.parse(m.start)) / 86400000
  const n = offset(b) - offset(a) + 1,
    valid = !!a && !!b && n >= 2 && offset(a) >= n && offset(b) <= 179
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
        <div className="date-pair">
          <label>
            From
            <input
              type="date"
              min={iso(m.start, 2)}
              max={iso(m.end, -1)}
              value={a}
              onChange={(e) => start(e.target.value)}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              min={iso(m.start, 3)}
              max={m.end}
              value={b}
              onChange={(e) => end(e.target.value)}
            />
          </label>
        </div>
        <p>
          {valid
            ? 'Compared with ' + rangeLabel(m.start, offset(a) - n, offset(a) - 1)
            : 'Choose 2–90 days with an equal prior period available since ' +
              dateLabel(m.start, true) +
              '.'}
        </p>
        <div className="form-actions">
          <button onClick={close}>Cancel</button>
          <button
            disabled={!valid}
            className="primary"
            onClick={() => update({ ...f, start: offset(a), end: offset(b) })}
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
            <b>{rangeLabel(m.start, 0, 179)}</b>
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
          Daily reports use the latest common date across all four feeds. The separate citywide count
          checks the source every five minutes. Publication delays vary.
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
            Each period compares with the same number of preceding days. Closure rate changes use
            percentage points (pp). An arrow indicates direction. “New” means there were no prior
            requests.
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
          <b>City comparisons</b>
          <p>
            Group shares divide each service group’s volume by matching requests in its city. Local
            service definitions, duplicates, reporting channels and population sizes affect comparisons.
          </p>
        </div>
      </div>
    </Modal>
  )
}
function Latest({ city, show }: { city: City; show: () => void }) {
  const [result, set] = useState<Awaited<ReturnType<typeof live>> | null>()
  useEffect(() => {
    let controller: AbortController,
      active = true
    const poll = () => {
      controller?.abort()
      controller = new AbortController()
      const signal = controller.signal
      const timer = setTimeout(() => controller.abort(), 12000)
      live(city, signal)
        .then((v) => {
          if (active) set(v)
        })
        .catch(() => {
          if (active) set(null)
        })
        .finally(() => clearTimeout(timer))
    }
    poll()
    const t = setInterval(() => {
      if (!document.hidden) poll()
    }, 300000)
    return () => {
      active = false
      clearInterval(t)
      controller.abort()
    }
  }, [city])
  return (
    <button
      className={'live ' + (result ? '' : 'pending')}
      title={result ? 'Citywide feed · checked ' + result.at.toLocaleTimeString() : 'Citywide feed'}
      onClick={show}
    >
      <i />
      {result
        ? num(result.value) + ' reported ' + result.period
        : result === null
          ? 'Daily snapshot'
          : 'Checking feed…'}
    </button>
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
        {stats.map(([name, n]) => (
          <div key={name}>
            <span>{name}</span>
            <strong>{n}</strong>
          </div>
        ))}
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
  const refresh = () => {
    fail(false)
    setVersion((k) => k + 1)
  }
  const f = useMemo(() => (compare ? { ...filter, service: '' } : filter), [filter, compare])
  const update = (v: Selection) => {
    setFilter(v)
    close()
  }
  const pick = (c: City) => {
    if (c === second) change(city)
    setCity(c)
    setFilter((o) => ({ ...o, service: '' }))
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
      }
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
  const a = useMemo(() => files[city] && report(files[city]!, f), [files[city], f])
  const b = useMemo(
    () => (compare && files[second] ? report(files[second]!, f) : undefined),
    [files[second], compare, f],
  )
  const groups = [
    ...new Set([...(a?.current.d.types || []), ...(b?.current.d.types || [])].map((t) => t[1])),
  ]
  const n = f.end - f.start + 1,
    activeFilters = [f.group, f.service, f.status === 'total' ? '' : f.status].filter(Boolean)
  const ready = a && m && (!compare || b)
  const mapProps = { mode, setMode: layer }
  return (
    <>
      <header>
        <div className="wrap header-inner">
          <a className="brand" href="#overview">
            <img src="./mark.svg" alt="" />
            CityScope
          </a>
          <nav>
            {tabs.map(([k, v, Icon]) => (
              <a key={k} href={'#' + k} aria-current={k === page ? 'page' : undefined}>
                <Icon size={17} />
                {v}
              </a>
            ))}
          </nav>
          <div className="utilities">
            <button disabled={!m} className="source-link" onClick={() => show('sources')}>
              <Database size={16} />
              Data sources
            </button>
            <button aria-label="Reading the metrics" className="help" onClick={() => show('guide')}>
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
                  <Latest key={city + version} city={city} show={() => show('sources')} />
                </>
              )}
            </div>
            <p>
              311 service requests <span>·</span> {m && rangeLabel(m.start, f.start, f.end)}
            </p>
          </div>
          <div className="controls">
            <button disabled={!m} onClick={() => show('dates')}>
              <CalendarDays />
              {f.end === 179 ? 'Last ' + n + ' days' : 'Custom dates'}
              <ChevronDown size={15} />
            </button>
            <button disabled={!ready} onClick={() => show('filters')}>
              <SlidersHorizontal /> Filters
              {activeFilters.length ? ' (' + activeFilters.length + ')' : ''}
            </button>
            <button
              className="primary"
              disabled={!ready}
              onClick={() => a && download(b ? [a.current, b.current] : [a.current])}
            >
              <Download /> Export CSV
            </button>
          </div>
        </div>
        {activeFilters.length > 0 && (
          <div className="chips">
            {activeFilters.map((item, i) => (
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
            <button onClick={() => update({ ...initial, start: f.start, end: f.end })}>Clear all</button>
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
            {compare && b ? (
              <div className="stack">
                <div className="twins">
                  <CitySummary r={a} choose={pick} second={false} exclude={second} />
                  <button aria-label="Swap cities" onClick={() => pick(second)} className="swap">
                    <ArrowLeftRight size={17} />
                  </button>
                  <CitySummary r={b} choose={change} second exclude={city} />
                </div>
                <div className="twins">
                  <Trends r={a} second={b.current} />
                  <Comparison a={a.current} b={b.current} select={chooseGroup} />
                </div>
                <p className="note">
                  Counts reflect local reporting practices and population sizes. Group shares use each
                  city’s own total. Heat intensity scales independently for each map.
                </p>
                <div className="twins">
                  {[a, b].map((r) => (
                    <div key={r.current.d.city} className="city-map">
                      <h3>{cities[r.current.d.city].name}</h3>
                      <RequestMap summary={r.current} {...mapProps} />
                    </div>
                  ))}
                </div>
              </div>
            ) : page === 'map' ? (
              <div className="map-explorer">
                <div>
                  <RequestMap summary={a.current} large {...mapProps} />
                  <p className="note">
                    {num(a.current.mapped)} of {num(a.current.total.total)} requests mapped · Approximate
                    500 m cells
                  </p>
                </div>
                <Services compact r={a} select={(s) => update({ ...f, service: s })} />
              </div>
            ) : (
              <div className="stack">
                <Indicators r={a} />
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
                  <Services r={a} key={city} select={(s) => update({ ...f, service: s })} />
                  <Mix s={a.current} choose={chooseGroup} />
                </div>
              </div>
            )}
            <footer>
              <span>
                {compare
                  ? 'Both cities'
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
        {dialog === 'dates' && m && <Dates m={m} f={f} update={update} close={close} />}
        {dialog === 'filters' && a && (
          <Filters
            f={f}
            compare={compare}
            types={compare ? groups.map((g) => ['', g]) : a.current.d.types}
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
