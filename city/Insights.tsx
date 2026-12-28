import { useMemo, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CloudRain,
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
type Wind = Conditions['wind']

function WeatherSources({ station, wind }: { station?: Station; wind?: Wind }) {
  if (!station && !wind) return null
  return (
    <p className="sub-note weather-sources">
      {station && (
        <>
          Precipitation ·{' '}
          <a href={station.url} target="_blank" rel="noreferrer">
            {station.name}
          </a>
          {station.cached && ' (cached)'}
        </>
      )}
      {wind && (
        <>
          {station && ' · '}
          <a href={wind.url} target="_blank" rel="noreferrer">
            NOAA wind readings
          </a>
          {wind.name !== station?.name && ' · ' + wind.name}
        </>
      )}
    </p>
  )
}

function Evidence({
  a,
  b,
  station,
  jump,
  wind,
}: {
  wind?: Wind
  a: Ctx
  b: Ctx | null
  station?: Station
  jump: Jump
}) {
  const periods = b ? [a, b] : [a]
  const holidays = periods.flatMap((p) => p.holidays).sort((x, y) => x.date.localeCompare(y.date))
  const rain = station && periods.every((p) => p.missing === 0) ? station : undefined
  const windPeaks = periods.map((p) => {
    const speeds = p.days.flatMap((d) => (wind?.speeds[d.date] == null ? [] : [wind.speeds[d.date]]))
    return speeds.length
      ? Math.max(...speeds) +
          ' mph' +
          (speeds.length === p.days.length ? '' : ' (' + speeds.length + '/' + p.days.length + ' days)')
      : null
  })
  const windData = windPeaks.every((v) => v !== null) ? wind : undefined
  const rows: [string, (p: Ctx, i: number) => string][] = [['Weekend days', (p) => num(p.weekends)]]
  if (holidays.length) rows.push(['Federal holidays', (p) => num(p.holidays.length)])
  if (rain)
    rows.push(['Precipitation', sourceRain], ['Days with rain or snow', (p) => num(p.wet.length)])
  if (windData) rows.push(['Peak 2-min wind', (_, i) => windPeaks[i]!])
  const adjusted = b && adjustedBase(a, b)
  const differentWeekdays = b && a.counts.some((n, i) => n !== b.counts[i])
  const summary = [
    a.holidays.length && num(a.holidays.length) + (a.holidays.length === 1 ? ' holiday' : ' holidays'),
    rain && sourceRain(a),
    !rain && windData && windPeaks[0],
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <details className="panel evidence">
      <summary className="panel-head">
        <h2>
          <CalendarDays size={18} />
          {rain || windData ? 'Calendar & weather' : 'Calendar'}
        </h2>
        <span>
          {summary}
          <ChevronDown size={16} />
        </span>
      </summary>
      <div className="evidence-body">
        <table>
          <thead>
            <tr>
              <th>Measure</th>
              {periods.map((p, i) => (
                <th key={p.dates.start}>
                  {i ? 'Comparison' : 'Selected'}
                  <small>{spanLabel(p.dates)}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, format]) => (
              <tr key={label}>
                <td>{label}</td>
                {periods.map((p, i) => (
                  <td key={p.dates.start}>{format(p, i)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {adjusted !== null && differentWeekdays && (
          <p className="brief">
            Adjusting the earlier period for the same mix of weekdays gives an estimated{' '}
            <b>{num(Math.round(adjusted))} reports</b> over {a.days.length} days.
          </p>
        )}
        {!!holidays.length && (
          <label className="past-holiday">
            <select
              aria-label="View observed holiday"
              className="small"
              value=""
              onChange={(e) => {
                if (e.target.value) jump(e.target.value)
              }}
            >
              <option value="">View a holiday on the map</option>
              {holidays.map((day) => (
                <option key={day.date} value={day.date}>
                  {shortDate(day.date)} · {day.holiday}
                </option>
              ))}
            </select>
          </label>
        )}
        {rain && a.wettest && (
          <button className="calendar-link" onClick={() => jump(a.wettest.date)}>
            Wettest day · {dateLabel(a.wettest.date)} · {rainText(a.wettest.rain)}
            <ChevronRight size={14} />
          </button>
        )}
        {!!holidays.length && (
          <p className="sub-note">
            <a href={calendarUrl} target="_blank" rel="noreferrer">
              Federal observances
            </a>{' '}
            can differ from local closures.
          </p>
        )}
        <WeatherSources station={rain} wind={windData} />
      </div>
    </details>
  )
}
function Timeline({
  allowRain,
  allowWind,
  events,
  notices,
  a,
  b,
  s,
  jump,
}: {
  allowRain: boolean
  allowWind: boolean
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
        (e.kind !== 'weather' ||
          tagged(e) ||
          allowRain ||
          (allowWind && /wind|signal|storm/i.test(e.title))) &&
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
  if (!ranked.length && !releases.length) return null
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
  const [choice, toggle] = useState<'rate' | 'rain'>('rate')
  const { months, highest, wettest, peaks } = series
  const weather = !!station && months.some((m) => !m.missing)
  const metric = weather ? choice : 'rate'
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
        {weather && (
          <div className="seg">
            <button aria-pressed={metric === 'rate'} onClick={() => toggle('rate')}>
              Requests / day
            </button>
            <button aria-pressed={metric === 'rain'} onClick={() => toggle('rain')}>
              Precipitation
            </button>
          </div>
        )}
      </div>
      <div className="season-body">
        <p className="selection-legend">
          <b>
            {monthLabel(current.start, 'short')}
            {current.whole ? '' : ' · Partial'}
          </b>{' '}
          {num(current.n)} reports · {current.rate.toFixed(1)} / day
          {weather && !current.missing && ' · ' + current.rain.toFixed(2) + ' in'}
          {metric === 'rain' && !!current.missing && ' · Incomplete observations'}
        </p>
        <div className={'bars ' + metric} onMouseLeave={() => mark(-1)}>
          {months.map((m, i) => {
            const missing = metric === 'rain' && m.missing > 0
            const v = missing ? 0 : metric === 'rate' ? m.rate : m.rain
            return (
              <button
                key={m.start}
                disabled={missing}
                className={
                  (m.start === current.start ? 'bar-active ' : '') + (!m.whole ? 'partial' : '')
                }
                aria-label={
                  monthLabel(m.start) +
                  ' · ' +
                  (metric === 'rain'
                    ? missing
                      ? 'Incomplete observations'
                      : m.rain.toFixed(2) + ' in'
                    : num(m.n) + ' reports') +
                  (!m.whole ? ' · partial' : '')
                }
                onFocus={() => mark(i)}
                onBlur={() => mark(-1)}
                onMouseEnter={() => mark(i)}
                onClick={link(m)}
              >
                {!missing && <i style={{ height: Math.max(1, (100 * v) / max) + '%' }} />}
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
function SingleDay({
  a,
  b,
  station,
  wind,
  other,
  show,
}: {
  a: Ctx
  b: Ctx | null
  station?: Station
  wind?: Wind
  other: boolean
  show: (earlier: boolean) => void
}) {
  const periods = b ? [a, b] : [a]
  const max = Math.max(1, ...periods.map((p) => p.peak.n))
  const rain = periods.some(({ peak: p }) => p.rain !== null || preceding(station, p.date))
    ? station
    : undefined
  const windData = periods.some(({ peak: p }) => wind?.speeds[p.date] != null) ? wind : undefined
  return (
    <section className="panel single-day">
      <div className="panel-head">
        <h2>{b ? 'Daily comparison' : 'Daily reports'}</h2>
        <CalendarDays size={18} />
      </div>
      <div className="map-window" role="group" aria-label="Map date">
        {periods.map(({ peak: p }, i) => {
          const previous = preceding(rain, p.date)
          const speed = windData?.speeds[p.date]
          const weather = [
            rain && p.rain !== null && 'Precipitation ' + rainText(p.rain),
            previous && 'Previous three days ' + previous,
            speed != null && 'Peak 2-min wind ' + speed + ' mph',
          ]
            .filter(Boolean)
            .join(' · ')
          const active = !!i === (other && !!b)
          const content = (
            <>
              <span>
                {fullDate(p.date)}
                <strong>
                  {num(p.n)} {p.n === 1 ? 'report' : 'reports'}
                </strong>
              </span>
              <i>
                <em style={{ width: (p.n / max) * 100 + '%' }} />
              </i>
              {p.holiday && <small>{p.holiday}</small>}
              {weather && <small className="weather-day">{weather}</small>}
            </>
          )
          return b ? (
            <button key={p.date} className="day-row" aria-pressed={active} onClick={() => show(!!i)}>
              {content}
              <span className="day-map">
                <MapPin size={13} />
                {active ? 'On map' : 'Show on map'}
              </span>
            </button>
          ) : (
            <div className="day-row" key={p.date}>
              {content}
            </div>
          )
        })}
      </div>
      <WeatherSources station={rain} wind={windData} />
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
    weekdays: n === 1 ? 'Same day last week' : 'Same weekdays',
    year: 'One year earlier',
  }
  if (!reference) return null
  // Whole-week periods can have identical "previous" and "same weekdays" dates.
  const distinct = options.filter((option, index) => {
    if (option.id === id) return true
    return !options.some((other, j) => other.date === option.date && (other.id === id || j < index))
  })
  return (
    <div className="period-control">
      <label>
        Compare with
        <select
          aria-label="Compare with"
          value={custom ? 'custom' : id === 'custom' ? 'selected' : id}
          onChange={(e) => {
            const v = e.target.value
            set(v === 'custom')
            if (v !== 'custom') update({ ...f, vs: v })
            else choose(dateWindowOf(reference).start)
          }}
        >
          {id === 'custom' && !custom && (
            <option disabled value="selected">
              {spanLabel(dateWindowOf(reference))}
            </option>
          )}
          {distinct.map((o) => (
            <option key={o.id} value={o.id}>
              {labels[o.id]}
            </option>
          ))}
          <option value="custom">{n === 1 ? 'Choose a date' : 'Custom start'}</option>
        </select>
      </label>
      {custom && (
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
  const citywide = !f.group && !f.service
  const relevant = (condition: (name: string) => boolean) =>
    citywide ||
    (f.service ? condition(f.service) : d.types.some(([name, g]) => g === f.group && condition(name)))
  const allowRain = relevant((name) => isRainService(d.city, name))
  const allowWind = relevant((name) =>
    /\b(tree|trees|branches|traffic signal|street light|fallen|debris)\b/i.test(name),
  )
  const rain = allowRain ? station : undefined
  const wind = allowWind ? conditions?.wind : undefined
  const h = useMemo(
    () => (f.outlook ? undefined : historyStats(daily(d, f), rain)),
    [d, f.service, f.group, f.status, rain, f.outlook],
  )
  const a = context(s, rain),
    base = b && context(b, rain)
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
  // Drilling into a chart keeps the exact day or week aligned with its plotted comparison.
  function inspect(start: string, end = start) {
    const paired =
      base && start >= dates.start && end <= dates.end
        ? iso(base.dates.start, offset(dates.start, start))
        : undefined
    jump(start, end, paired)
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
  const service = (name: string) =>
    name
      ? changeView(f.outlook, name)
      : select({ ...f, service: '', group: '', outlook: f.outlook === 'rain' ? 'week' : f.outlook })
  const drivers = !f.service && b ? largestChanges(d, s.byType, b.byType) : []
  const remainder = b && drivers.length ? s.total.total - b.total.total - drivers[0].diff : 0
  const offsetting = drivers.length > 0 && drivers[0].diff * remainder < 0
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
              value={f.service || (f.group ? '__group' : '')}
              onChange={(e) => service(e.target.value)}
            >
              <option value="">All service requests</option>
              {!f.service && f.group && (
                <option value="__group" disabled>
                  {f.group}
                </option>
              )}
              {top.length > 0 && (
                <optgroup
                  label={'Top ' + top.length + (f.outlook ? ' · Last 90 days' : ' · Selected dates')}
                >
                  {top.map(({ name }) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Other services">
                {d.types
                  .map((t) => t[0])
                  .filter((name) => !top.some((s) => s.name === name))
                  .sort()
                  .map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
        </div>
        {!f.outlook && (
          <div className="summary-head">
            <div className="insight-main">
              <div className="summary-data">
                <strong>
                  {num(s.total.total)} {s.total.total === 1 ? 'report' : 'reports'}
                </strong>
                {b && (
                  <span>
                    {both && <b>{change(s.total.total, b.total.total)} </b>}vs. {num(b.total.total)}
                  </span>
                )}
                {vsCity && <span>{vsCity}</span>}
              </div>
              <PeriodControl info={info} update={select} f={f} key={dates.start + dates.end + info.id} />
            </div>
            {info.expired && (
              <p className="note">
                That date is outside the available record. Showing the reporting period.
              </p>
            )}
            {!both && b && f.service && (
              <p className="note">
                Missing reports can reflect a change in how the city names or records this service.
              </p>
            )}
            {offsetting && (
              <p className="offset-change">
                <b>{drivers[0].service}</b> had {num(Math.abs(drivers[0].diff))}{' '}
                {drivers[0].diff > 0 ? 'more' : 'fewer'}{' '}
                {Math.abs(drivers[0].diff) === 1 ? 'report' : 'reports'}. All other{' '}
                {f.group ? 'selected ' : ''}services combined {remainder > 0 ? 'rose' : 'fell'} by{' '}
                {num(Math.abs(remainder))}.
              </p>
            )}
            <div className="insight-shortcuts">
              {f.focus && (
                <button onClick={() => select({ ...f, focus: undefined, vs: undefined })}>
                  <RotateCcw size={13} />
                  Back to {f.end - f.start + 1} days
                </button>
              )}
              {n > 1 && a.peak.n > 0 && (
                <button onClick={() => inspect(a.peak.date)}>
                  <MapPin size={14} />
                  Peak · {dateLabel(a.peak.date)} · {num(a.peak.n)}
                </button>
              )}
              {drivers.length > 0 && (
                <label className="change-picker">
                  <span>
                    {offsetting
                      ? 'Explore changes'
                      : (drivers[0].diff > 0 ? 'Biggest rise · ' : 'Biggest drop · ') +
                        drivers[0].service}
                  </span>
                  {!offsetting && (
                    <strong>
                      {drivers[0].diff > 0 ? '+' : ''}
                      {num(drivers[0].diff)}
                    </strong>
                  )}
                  <ChevronDown size={14} />
                  <select
                    aria-label="Largest changes"
                    value=""
                    onChange={(e) => service(e.target.value)}
                  >
                    <option disabled value="">
                      View a service
                    </option>
                    {drivers.map((x) => (
                      <option key={x.service} value={x.service}>
                        {x.service} · {x.diff > 0 ? '+' : ''}
                        {num(x.diff)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <a
                href="#history-chart"
                onClick={(e) => {
                  e.preventDefault()
                  document.getElementById('history-chart')?.scrollIntoView({
                    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                  })
                }}
              >
                Monthly patterns <ChevronRight size={14} />
              </a>
            </div>
          </div>
        )}
      </section>
      {f.outlook ? (
        <Outlook
          key={d.city + (f.outlook === 'season' ? 'season' : f.service + f.outlook)}
          s={s}
          station={station}
          conditions={conditions}
          forecast={forecast}
          jump={jump}
          change={changeView}
        />
      ) : (
        <>
          <div
            className={
              'panels insight-top ' +
              (big ? 'expanded ' : '') +
              (n === 1 || !b ? 'no-period-switch' : '')
            }
          >
            <div className="mapped-period">
              {n > 1 && b && (
                <div className="map-window">
                  <b>Map period</b>
                  <div className="seg">
                    <button aria-pressed={!other} onClick={() => show(false)}>
                      {spanLabel(dates)}
                    </button>
                    <button aria-pressed={other} onClick={() => show(true)}>
                      {spanLabel(dateWindowOf(b))}
                    </button>
                  </div>
                </div>
              )}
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
              <SingleDay a={a} b={base} station={rain} wind={wind} other={other} show={show} />
            ) : b ? (
              <Trends r={{ current: s, prior: b }} inspect={inspect} key={dates.start} />
            ) : (
              <Trends r={{ current: s, prior: s }} inspect={inspect} solo key={dates.start} />
            )}
          </div>
          <WorkAreas s={s} />
          {n > 1 && <Evidence a={a} b={base} station={rain} wind={wind} jump={inspect} />}
          <div className="panels insight-lower" id="history-chart">
            {h && <HistoryPanel series={h} selected={dates} station={rain} jump={jump} />}
            <Timeline
              key={f.service + f.group}
              events={events}
              notices={notices}
              a={a}
              b={base}
              s={s}
              jump={jump}
              allowRain={allowRain}
              allowWind={allowWind}
            />
          </div>
          <Timing s={s} />
        </>
      )}
    </div>
  )
}
