import { useMemo, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CloudRain,
  Compass,
  MapPin,
  Newspaper,
  RotateCcw,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import {
  cities,
  iso,
  dateLabel,
  num,
  pct,
  type Selection,
  type Report,
  type Dataset,
  type Summary,
} from './data'
import {
  context,
  change,
  span,
  spanLabel,
  fullDate,
  adjustedBase,
  historyStats,
  findings,
  daily,
  view,
  offset,
  type Analysis,
  type Station,
  type Story,
  type EventRecord,
  type Notice,
  type Focus,
} from './findings'
import { Trends } from './Charts'
import { WorkAreas } from './WorkAreas'
import { Outlook } from './Outlook'
import { isRainService } from './weatherLag.ts'
import { popular, largestChanges, type Conditions, type Forecast } from './projections'
import { Timing } from './Timing'
import { RequestMap } from './Map'
import { eventComparison } from './findings'

const calendarUrl = 'https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/'
const monthLabel = (day: string, style: 'long' | 'short' = 'long') =>
  new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', month: style, year: 'numeric' })
const goTitle = () =>
  window.scrollTo({
    top: 0,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  })
type Jump = (start: string, end?: string, vs?: string) => void
type Ctx = ReturnType<typeof context>

export function Highlights({
  r,
  history,
  inspect,
}: {
  r: Report
  history?: Dataset
  inspect: (s: Story) => void
}) {
  const stories = useMemo(() => findings(r, history), [r, history])
  if (!stories.length) return null
  return (
    <section className="panel stories" aria-label="City highlights">
      <div className="story-intro">
        <span>
          <Sparkles size={17} /> City highlights
        </span>
        <a
          href={
            '?' +
            new URLSearchParams({
              city: r.current.d.city,
              ...(r.current.f.service ? { service: r.current.f.service } : {}),
            }) +
            '#insights'
          }
        >
          What changed <ArrowRight size={14} />
        </a>
        <a
          href={
            '?' +
            new URLSearchParams({
              city: r.current.d.city,
              view: 'week',
              ...(r.current.f.service ? { service: r.current.f.service } : {}),
            }) +
            '#insights'
          }
        >
          Plan ahead <ArrowRight size={14} />
        </a>
      </div>
      <div className="story-set">
        {stories.map((s) => {
          const Icon =
            s.tag === 'Biggest rise'
              ? TrendingUp
              : s.tag === 'Biggest drop'
                ? TrendingDown
                : CalendarDays
          return (
            <button
              className="story"
              key={s.tag}
              onClick={() => inspect(s)}
              title={s.title + ' · ' + s.detail}
            >
              <span className="story-tag">
                <Icon size={15} />
                {s.tag}
              </span>
              <strong>{s.title}</strong>
              <span className="story-value">{s.detail}</span>
              <ChevronRight size={17} />
            </button>
          )
        })}
      </div>
    </section>
  )
}
const shortDate = (d: string) => dateLabel(d, true)
function preceding(station: Station | undefined, day: string) {
  const prev = [-3, -2, -1].map((n) => station?.observations[iso(day, n)])
  if (prev.some((n) => n == null)) return null
  const inches = prev.reduce<number>((a, n) => a + (typeof n === 'number' ? n : 0), 0)
  return inches === 0 && prev.includes('T') ? 'Trace' : inches.toFixed(2) + ' in'
}
function sourceRain(c: Ctx) {
  if (c.missing) return 'Incomplete'
  return !c.rain && c.traces ? 'Trace' : c.rain.toFixed(2) + ' in'
}
const rainText = (v: number | 'T' | null) =>
  v === null ? 'Unavailable' : v === 'T' ? 'Trace' : v.toFixed(2) + ' in'
function Evidence({
  a,
  b,
  station,
  jump,
  wind,
}: {
  wind?: Conditions['wind']
  a: Ctx
  b: Ctx | null
  station?: Station
  jump: Jump
}) {
  const windy = (day: string) => (wind?.speeds[day] != null ? wind.speeds[day] + ' mph' : 'Unavailable')
  const windPeak = (p: Ctx) => {
    const records = p.days
      .filter((d) => wind?.speeds[d.date] != null)
      .sort((a, b) => wind!.speeds[b.date] - wind!.speeds[a.date])
    return records.length ? windy(records[0].date) + ' · ' + dateLabel(records[0].date) : '—'
  }
  const adjusted = b && adjustedBase(a, b)
  const volume = a.days.reduce((v, d) => v + d.n, 0)
  const before = preceding(station, a.peak.date)
  const currentDays = a.days.length
  const rows: Array<[string, (p: Ctx) => string]> = [
    ['Weekend days', (p) => String(p.weekends)],
    ['Federal holidays', (p) => String(p.holidays.length)],
    ['Precipitation', sourceRain],
    ['Measurable days', (p) => (p.missing ? '—' : num(p.wet.length))],
    ['Peak 2-min wind', windPeak],
  ]
  const holidays = [...a.holidays, ...(b?.holidays || [])]
  return (
    <section className="panel evidence">
      <div className="panel-head">
        <h2>Calendar & weather</h2>
        <CloudRain size={19} />
      </div>
      <div className="evidence-body">
        {currentDays === 1 ? (
          <div className="weather-day">
            <b>{fullDate(a.peak.date)}</b>
            <div>
              Precipitation that day <b>{rainText(a.peak.rain)}</b>
            </div>
            <div>
              Previous three days <b>{before || 'Unavailable'}</b>
            </div>
            <div>
              Peak 2-min wind <b>{windy(a.peak.date)}</b>
            </div>
            {b && (
              <>
                <b>{fullDate(b.peak.date)}</b>
                <div>
                  Precipitation that day <b>{rainText(b.peak.rain)}</b>
                </div>
                <div>
                  Previous three days <b>{preceding(station, b.peak.date) || 'Unavailable'}</b>
                </div>
                <div>
                  Peak 2-min wind <b>{windy(b.peak.date)}</b>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>Measure</th>
                  <th>Selected</th>
                  <th>Comparison</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([k, fmt]) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{fmt(a)}</td>
                    <td>{b ? fmt(b) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {adjusted !== null && b && (
              <p className="brief">
                {a.counts.every((n, i) => n === b.counts[i]) ? (
                  'The two periods have the same weekday mix.'
                ) : (
                  <>
                    With the selected weekday mix, the comparison period’s daily averages imply{' '}
                    <b>{num(Math.round(adjusted))} requests</b>. The selected period had {num(volume)}.
                  </>
                )}
              </p>
            )}
            {a.wettest && (
              <button className="calendar-link" onClick={() => jump(a.wettest.date)}>
                Wettest recorded day · {dateLabel(a.wettest.date)} · {rainText(a.wettest.rain)}
                <ChevronRight size={14} />
              </button>
            )}
            {wind && (
              <p className="sub-note">
                Wind readings available for{' '}
                {a.days.filter((day) => wind.speeds[day.date] != null).length} of {a.days.length}{' '}
                selected days.
              </p>
            )}
          </>
        )}
        {holidays.length > 0 && (
          <div className="holiday-list">
            {holidays.map((d) => (
              <button key={d.date} onClick={() => jump(d.date)}>
                {d.holiday} · {shortDate(d.date)} <ChevronRight size={12} />
              </button>
            ))}
          </div>
        )}
        <p className="sub-note">
          <a href={calendarUrl} target="_blank" rel="noreferrer">
            Federal observances
          </a>{' '}
          can differ from local closures.{' '}
          {wind && (
            <>
              Wind · {wind.name} (
              <a href={wind.url} target="_blank" rel="noreferrer">
                NOAA
              </a>
              ).{' '}
            </>
          )}
          {station ? (
            <>
              <a href={station.url} target="_blank" rel="noreferrer">
                {station.name}
              </a>{' '}
              is one station. {station.cached ? 'Cached observations. ' : ''}
              {a.missing ? num(a.missing) + ' days missing. ' : ''}
            </>
          ) : (
            'Station observations unavailable.'
          )}
        </p>
      </div>
    </section>
  )
}
function Timeline({
  events,
  notices,
  a,
  b,
  s,
  jump,
}: {
  events: EventRecord[]
  notices: Notice[]
  a: Ctx
  b: Ctx | null
  s: Summary
  jump: Jump
}) {
  const [all, more] = useState(false)
  const { d, f } = s,
    service = f.service,
    city = d.city
  const last = iso(d.start, d.days.length - 1)
  const near = (e: Focus) =>
    (e.start <= a.dates.end && e.end >= a.dates.start) ||
    !!(b && e.start <= b.dates.end && e.end >= b.dates.start)
  const tagged = (e: EventRecord) =>
    service
      ? e.services.includes(service)
      : f.group
        ? e.services.some((t) => d.types.some(([n, g]) => n === t && g === f.group))
        : false
  const ranked = events
    .filter(
      (e) =>
        e.city === city &&
        e.start <= last &&
        e.end >= d.start &&
        ((!service && !f.group) || !e.services.length || tagged(e)),
    )
    .map((e) => ({
      e,
      rank: (near(e) ? 4 : 0) + (tagged(e) ? 2 : 0) + (e.kind === 'policy' && tagged(e) ? 3 : 0),
    }))
    .sort((x, y) => y.rank - x.rank || y.e.start.localeCompare(x.e.start))
  const releases =
    city === 'elpaso'
      ? notices.filter(
          (n) =>
            near({ start: n.published, end: n.published }) &&
            !events.some((e) => e.url.split('#')[0] === n.url),
        )
      : []
  const show = all ? ranked : ranked.slice(0, 3)
  return (
    <section className="panel timeline">
      <div className="panel-head">
        <h2>Local timeline</h2>
        <Newspaper size={18} />
      </div>
      <div className="timeline-body">
        <p className="sub-note">
          Published notices and coverage for {cities[city].name}. Overlapping dates alone cannot explain
          a change.
        </p>
        {!ranked.length && !releases.length && (
          <p className="brief">No matching local notices in the source index.</p>
        )}
        {show.map(({ e }, i) => {
          const start = e.start < d.start ? d.start : e.start,
            end = e.end > last ? last : e.end
          const dates = { start, end },
            n = view(d, f, dates).total.total
          const policy = eventComparison(s, e)
          return (
            <article key={e.url + e.start + i}>
              <small>
                {spanLabel(e)} · {e.kind}
                {near(e)
                  ? e.start <= a.dates.end && e.end >= a.dates.start
                    ? ' · Selected period'
                    : ' · Earlier period'
                  : ''}
              </small>
              <h3>{e.title}</h3>
              <p>{e.detail}</p>
              <div className="event-actions">
                <a href={e.url} target="_blank" rel="noreferrer">
                  {e.source} <ArrowUpRight size={13} />
                </a>
                <button onClick={() => jump(start, end)}>
                  <MapPin size={13} />
                  {num(n)} {n === 1 ? 'report' : 'reports'}{' '}
                  {start === end ? 'that day' : 'on those dates'}
                </button>
              </div>
              {policy && (
                <button
                  className="policy-shift"
                  onClick={() => jump(policy.after.start, policy.after.end, 'previous')}
                >
                  <span>
                    28 days before <b>{num(policy.b)}</b>
                  </span>
                  <ArrowRight size={14} />
                  <span>
                    First 28 days <b>{num(policy.a)}</b>
                  </span>
                  <strong>{change(policy.a, policy.b)}</strong>
                  <ChevronRight size={16} />
                </button>
              )}
            </article>
          )
        })}
        {ranked.length > 3 && (
          <button className="link show-events" onClick={() => more(!all)}>
            {all ? 'Show fewer events' : 'View all ' + ranked.length + ' events'}{' '}
            <ChevronDown size={14} />
          </button>
        )}
        {releases.length > 0 && (
          <div className="release-links">
            <b>Official announcements</b>
            {releases.map((r) => (
              <a key={r.url} href={r.url} target="_blank" rel="noreferrer">
                <span>
                  {r.title}
                  <small>
                    Published {shortDate(r.published)} · {r.source}
                  </small>
                </span>
                <ArrowUpRight size={15} />
              </a>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
function HistoryPanel({
  series,
  selected,
  station,
  jump,
}: {
  series: ReturnType<typeof historyStats>
  selected: Focus
  station?: Station
  jump: Jump
}) {
  const [metric, toggle] = useState<'rate' | 'rain'>('rate')
  const { months, highest, wettest, peaks } = series
  const [hover, mark] = useState(-1)
  const max = Math.max(
    ...months.map((m) => (metric === 'rate' ? m.rate : m.missing ? 0 : m.rain)),
    0.0001,
  )
  const current =
    months[hover] ||
    months.find((m) => m.start <= selected.end && m.end >= selected.end) ||
    months.at(-1)!
  const normal = wettest && station?.normals?.[Number(wettest.start.slice(5, 7)) - 1]
  const link = (m: Focus) => () => jump(m.start, m.end)
  return (
    <section className="panel seasons">
      <div className="panel-head">
        <h2>Monthly patterns</h2>
        <div className="seg">
          <button aria-pressed={metric === 'rate'} onClick={() => toggle('rate')}>
            Requests / day
          </button>
          <button aria-pressed={metric === 'rain'} disabled={!station} onClick={() => toggle('rain')}>
            Precipitation
          </button>
        </div>
      </div>
      <div className="season-body">
        <p className="selection-legend">
          <b>
            {monthLabel(current.start, 'short')}
            {current.whole ? '' : ' · Partial'}
          </b>{' '}
          {num(current.n)} reports · {current.rate.toFixed(1)} / day ·{' '}
          {current.missing ? 'Weather incomplete' : current.rain.toFixed(2) + ' in'}
        </p>
        <div className={'bars ' + metric} onMouseLeave={() => mark(-1)}>
          {months.map((m, i) => {
            const missing = metric === 'rain' && m.missing > 0
            const v = missing ? 0 : metric === 'rate' ? m.rate : m.rain
            return (
              <button
                key={m.start}
                className={
                  (m.start === current.start ? 'bar-active ' : '') + (!m.whole ? 'partial' : '')
                }
                aria-label={
                  monthLabel(m.start) + ' · ' + num(m.n) + ' reports' + (!m.whole ? ' · partial' : '')
                }
                onFocus={() => mark(i)}
                onBlur={() => mark(-1)}
                onMouseEnter={() => mark(i)}
                onClick={link(m)}
              >
                <i style={{ height: Math.max(1, (100 * v) / max) + '%' }} />
                <span>
                  {months.length > 12
                    ? dateLabel(m.start).slice(0, 1)
                    : dateLabel(m.start).split(' ')[0]}
                </span>
              </button>
            )
          })}
        </div>
        <div className="extent">
          <span>{shortDate(months[0].start)}</span>
          <span>{shortDate(months.at(-1)!.end)}</span>
        </div>
        <div className="season-facts">
          {!!highest?.n && (
            <button onClick={link(highest)}>
              <ChartNoAxesCombined size={17} />
              <span>
                Highest daily average
                <b>
                  {monthLabel(highest.start)} · {highest.rate.toFixed(1)} / day
                </b>
              </span>
              <ChevronRight size={15} />
            </button>
          )}
          {!!wettest?.rain && (
            <button onClick={link(wettest)}>
              <CloudRain size={17} />
              <span>
                Wettest month
                <b>
                  {monthLabel(wettest.start)} · {wettest.rain.toFixed(2)} in
                </b>
              </span>
              <ChevronRight size={15} />
            </button>
          )}
        </div>
        <p className="sub-note">
          {normal && wettest ? (
            <>
              {monthLabel(wettest.start)} measured {(wettest.rain / normal).toFixed(1)}× the{' '}
              <a href={station!.normalsUrl} target="_blank" rel="noreferrer">
                1991–2020 normal
              </a>{' '}
              of {normal.toFixed(2)} in.{' '}
            </>
          ) : null}
          Rankings use full months in this record. A short history cannot establish a seasonal trend.
        </p>
        {!!peaks.length && (
          <>
            <h3>Highest daily counts</h3>
            {peaks.slice(0, 3).map((p) => (
              <button key={p.date} className="peak-row" onClick={() => jump(p.date)}>
                <span>{fullDate(p.date)}</span>
                <i>
                  <em style={{ width: (p.n / peaks[0].n) * 100 + '%' }} />
                </i>
                <b>{num(p.n)}</b>
                <MapPin size={14} />
              </button>
            ))}
          </>
        )}
      </div>
    </section>
  )
}
function SingleDay({ a, b, jump, station }: { a: Ctx; b: Ctx | null; jump: Jump; station?: Station }) {
  const baseline = b?.peak.n || 0
  return (
    <section className="panel single-day">
      <div className="panel-head">
        <h2>Daily comparison</h2>
        <CalendarDays size={18} />
      </div>
      {[a, ...(b ? [b] : [])].map((c, i) => {
        const p = c.peak
        return (
          <button key={p.date} onClick={() => jump(p.date)} className="day-row">
            <span>
              {fullDate(p.date)}
              <strong>
                {num(p.n)} {p.n === 1 ? 'report' : 'reports'}
              </strong>
            </span>
            <i>
              <em
                style={{
                  width: (p.n / Math.max(baseline, 1, a.peak.n)) * 100 + '%',
                  background: i ? '#a5afc9' : 'var(--accent)',
                }}
              />
            </i>
            <small>
              {rainText(p.rain)} precipitation · {preceding(station, p.date) || 'No reading'} over the
              prior 3 days
            </small>
          </button>
        )
      })}
      {!b && <p className="note">No earlier day available for this comparison.</p>}
    </section>
  )
}
function PeriodControl({
  info,
  update,
  f,
}: {
  info: Analysis
  update: (v: Selection) => void
  f: Selection
}) {
  const [custom, set] = useState(false)
  const { id, options, reference, dates, n, actual } = info
  const [value, choose] = useState(reference ? dateWindowOf(reference).start : '')
  const max = iso(dates.start, -n),
    min = actual.d.start
  const labels: Record<string, string> = {
    previous: 'Previous ' + (n === 1 ? 'day' : n + ' days'),
    weekdays: 'Same weekdays',
    year: 'One year earlier',
  }
  if (!reference) return <small>No earlier period available</small>
  return (
    <div className="period-control">
      <label>
        Compare with
        <select
          aria-label="Compare with"
          value={custom ? 'custom' : id}
          onChange={(e) => {
            const v = e.target.value
            set(v === 'custom')
            if (v !== 'custom') update({ ...f, vs: v })
            else choose(dateWindowOf(reference).start)
          }}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {labels[o.id]}
            </option>
          ))}
          <option value="custom">Custom start</option>
        </select>
      </label>
      {(custom || id === 'custom') && (
        <label>
          Starting
          <input
            aria-label="Comparison start"
            type="date"
            value={value}
            min={min}
            max={max}
            onChange={(e) => {
              choose(e.target.value)
              set(true)
            }}
          />
        </label>
      )}
      {custom && (
        <button
          className="small"
          disabled={!value || value < min || value > max}
          onClick={() => {
            update({ ...f, vs: value })
            set(false)
          }}
        >
          Apply
        </button>
      )}
      {!custom && id !== 'custom' && <span>{spanLabel(dateWindowOf(reference))}</span>}
    </div>
  )
}
const dateWindowOf = (s: Summary) => span(iso(s.d.start, s.f.start), s.days.length)
type Props = {
  info: Analysis
  f: Selection
  update: (v: Selection) => void
  events: EventRecord[]
  notices: Notice[]
  station?: Station
  forecast?: Forecast
  conditions?: Conditions
  mode: string
  setMode: (s: string) => void
}
export function InsightPage({
  info,
  f,
  update,
  events,
  notices,
  station,
  mode,
  setMode,
  forecast,
  conditions,
}: Props) {
  const { actual: s, reference: b, dates, n } = info
  const { d } = s
  const [other, show] = useState(false)
  const [big, enlarge] = useState(false)
  const h = useMemo(() => historyStats(daily(d, f), station), [d, f.service, f.group, f.status, station])
  const a = context(s, station),
    base = b && context(b, station)
  const peakCell = a.peak.n ? view(d, f, span(a.peak.date, 1)).cells[0] : undefined
  const peakRain = preceding(station, a.peak.date)
  const both = b && b.total.total > 0 && s.total.total > 0
  const vsCity = useMemo(() => {
    if (!f.service || !b || f.status !== 'total') return ''
    const all = { ...f, group: '', service: '' }
    const now = view(d, all, dates).total.total,
      prev = view(d, all, dateWindowOf(b)).total.total
    return prev ? 'Citywide ' + change(now, prev) : ''
  }, [s, b])
  function select(next: Selection) {
    show(false)
    enlarge(false)
    update(next)
  }
  const jump: Jump = (start, end = start, vs) => {
    const yearly = iso(start, -366) >= d.start
    select({
      ...f,
      focus: { start, end },
      outlook: undefined,
      vs: vs || (yearly ? 'year' : start === end ? 'weekdays' : 'previous'),
    })
    goTitle()
  }
  const top = useMemo(
    () =>
      popular(
        d,
        f.outlook ? Math.max(0, d.days.length - 90) : s.f.start,
        f.outlook ? d.days.length - 1 : s.f.end,
      ),
    [d, s.f.start, s.f.end, f.outlook],
  )
  function changeView(outlook: Selection['outlook'], name = f.service) {
    const next = outlook === 'rain' && !isRainService(d.city, name) ? 'week' : outlook
    select({
      ...f,
      outlook: next,
      status: next ? 'total' : f.status,
      service: name,
      group: name === f.service ? f.group : '',
    })
  }
  const service = (name: string) => changeView(f.outlook, name)
  const drivers = !f.service && b ? largestChanges(d, s.byType, b.byType) : []
  const short = f.service || f.group || 'All service requests'
  const mapped = other && b ? b : s
  return (
    <div className="stack insight-page">
      <section className="panel plan-switch">
        <div className="plan-nav">
          <div className="view-toggle">
            {(
              [
                ['', 'What changed'],
                ['week', 'Next 7 days'],
                ['season', 'Seasons & holidays'],
                ['rain', 'After rain'],
              ] as const
            )
              .filter(([key]) => key !== 'rain' || isRainService(d.city, f.service))
              .map(([key, label]) => (
                <button
                  key={key}
                  aria-pressed={(f.outlook || '') === key}
                  onClick={() => changeView(key || undefined)}
                >
                  {label}
                </button>
              ))}
          </div>
          <label className="pick-service">
            <span>{short}</span>
            <ChevronDown size={18} />
            <select
              aria-label="Insight service"
              value={f.service}
              onChange={(e) => service(e.target.value)}
            >
              <option value="">All service requests</option>
              {d.types
                .map((t) => t[0])
                .sort()
                .map((t) => (
                  <option key={t}>{t}</option>
                ))}
            </select>
          </label>
        </div>
        <div className="popular">
          <span
            title={f.outlook ? 'By volume in the latest 90 days' : 'By volume in the selected period'}
          >
            Top 5
          </span>
          <button
            aria-pressed={!f.service && !f.group}
            onClick={() =>
              select({
                ...f,
                service: '',
                group: '',
                outlook: f.outlook === 'rain' ? 'week' : f.outlook,
              })
            }
          >
            All services
          </button>
          {top.map(({ name, n }) => (
            <button
              key={name}
              onClick={() => service(name)}
              aria-pressed={f.service === name}
              title={name + ' · ' + num(n) + ' reports'}
            >
              {name}
            </button>
          ))}
        </div>
      </section>
      {f.outlook ? (
        <Outlook
          key={f.service + f.outlook}
          s={s}
          station={station}
          conditions={conditions}
          forecast={forecast}
          jump={jump}
          change={changeView}
        />
      ) : (
        <>
          <section className="panel summary-head">
            <div className="insight-main">
              <div>
                <div className="summary-data">
                  <strong>
                    {num(s.total.total)} {s.total.total === 1 ? 'report' : 'reports'}
                  </strong>
                  {b && (
                    <span>
                      {both ? <b>{change(s.total.total, b.total.total)} </b> : null}vs.{' '}
                      {num(b.total.total)}
                    </span>
                  )}
                  {vsCity && <span>{vsCity}</span>}
                </div>
              </div>
              <PeriodControl info={info} update={select} f={f} key={dates.start + dates.end} />
            </div>
            {info.expired && (
              <p className="note">
                That date is outside the available record. Showing the reporting period.
              </p>
            )}
            {a.peak.n > 0 && (
              <p className="finding-line">
                <b>{dateLabel(a.peak.date, true)}</b> had {num(a.peak.n)}{' '}
                {a.peak.n === 1 ? 'report' : 'reports'}
                {peakCell && peakCell.total > 1
                  ? ', including ' + num(peakCell.total) + ' in one 500 m grid cell'
                  : ''}
                .
                {isRainService(d.city, f.service) && peakRain && parseFloat(peakRain) >= 0.1
                  ? ' The station recorded ' +
                    peakRain +
                    ' of precipitation in the preceding three days.'
                  : ''}
                {drivers[0] && b
                  ? ' ' +
                    drivers[0].service +
                    ' had the largest ' +
                    (drivers[0].diff > 0 ? 'increase' : 'decrease') +
                    ' with ' +
                    num(Math.abs(drivers[0].diff)) +
                    (drivers[0].diff > 0 ? ' more' : ' fewer') +
                    ' reports.'
                  : ''}
                {n === 1 && conditions?.wind?.speeds[a.peak.date] != null
                  ? ' Peak two-minute wind was ' +
                    conditions.wind.speeds[a.peak.date] +
                    ' mph at ' +
                    conditions.wind.name +
                    '.'
                  : ''}
              </p>
            )}
            {!both && b && f.service && (
              <p className="note">
                Missing reports can reflect a change in how the city names or records this service.
              </p>
            )}
            <div className="insight-shortcuts">
              {drivers.map((x) => (
                <button key={x.service} onClick={() => service(x.service)}>
                  {x.service}{' '}
                  <strong>
                    {x.diff > 0 ? '+' : ''}
                    {num(x.diff)}
                  </strong>
                </button>
              ))}
              {f.focus && (
                <button onClick={() => select({ ...f, focus: undefined, vs: undefined })}>
                  <RotateCcw size={13} />
                  Back to {f.end - f.start + 1} days
                </button>
              )}
              {n > 1 && a.peak.n > 0 && (
                <button onClick={() => jump(a.peak.date)}>
                  <MapPin size={14} />
                  Peak · {dateLabel(a.peak.date)} · {num(a.peak.n)}
                </button>
              )}

              <a
                href="#history-chart"
                onClick={(e) => {
                  e.preventDefault()
                  document.getElementById('history-chart')?.scrollIntoView({ behavior: 'smooth' })
                }}
              >
                Monthly patterns <ChevronRight size={14} />
              </a>
            </div>
          </section>
          <WorkAreas s={s} />
          <div className={'panels insight-top ' + (big ? 'expanded' : '')}>
            <div className="mapped-period">
              <div className="map-window">
                <b>Map period</b>
                <div className="seg">
                  <button aria-pressed={!other || !b} onClick={() => show(false)}>
                    {spanLabel(dates)}
                  </button>
                  {b && (
                    <button aria-pressed={other} onClick={() => show(true)}>
                      {spanLabel(dateWindowOf(b))}
                    </button>
                  )}
                </div>
              </div>
              <RequestMap
                key={mapped.f.start + ':' + mapped.f.end + f.service}
                summary={mapped}
                mode={mode}
                setMode={setMode}
                large={big}
                hotspot
                onExpand={() => enlarge(!big)}
              />
              <div className="coverage">
                {num(mapped.mapped)} of {num(mapped.total.total)} mapped
              </div>
            </div>
            {n === 1 ? (
              <SingleDay a={a} b={base} jump={jump} station={station} />
            ) : b ? (
              <Trends r={{ current: s, prior: b }} inspect={jump} key={dates.start} />
            ) : (
              <Trends r={{ current: s, prior: s }} inspect={jump} solo key={dates.start} />
            )}
          </div>
          <div className="panels insight-lower" id="history-chart">
            <div className="stack">
              <HistoryPanel series={h} selected={dates} station={station} jump={jump} />
              <Evidence a={a} b={base} station={station} wind={conditions?.wind} jump={jump} />
            </div>
            <Timeline events={events} notices={notices} a={a} b={base} s={s} jump={jump} />
          </div>
          <Timing s={s} />
        </>
      )}
    </div>
  )
}
