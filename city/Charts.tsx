import { useId, useState } from 'react'
import {
  ArrowUpRight,
  ArrowDownRight,
  ArrowUpDown,
  CalendarDays,
  Inbox,
  Clock3,
  CircleCheck,
  ChevronDown,
  ChevronRight,
  CirclePercent,
  Search,
  X,
  ChartNoAxesCombined,
  Layers3,
} from 'lucide-react'
import { cities, dateLabel, iso, num, pct, type Counts, type Report, type Summary } from './data'
import { per10k, rateLabel } from './population'

const purple = 'var(--chart-purple, #6744ed)',
  teal = 'var(--chart-teal, #00a68c)',
  amber = 'var(--chart-amber, #eb9022)',
  blue = 'var(--chart-blue, #3275f6)'
const metrics = [
  { label: 'Total requests', key: 'total', icon: Inbox, color: purple },
  { label: 'Closed requests', key: 'closed', icon: CircleCheck, color: teal },
  { label: 'Open requests', key: 'open', icon: Clock3, color: amber },
  { label: 'Closure rate', key: 'rate', icon: CirclePercent, color: blue },
] as const
const format = (v: Counts, k: keyof Counts | 'rate') =>
  k === 'rate' ? pct(v.closed, v.total) : num(v[k])
const val = (v: Counts, k: keyof Counts | 'rate') =>
  k === 'rate' ? (v.total ? (v.closed / v.total) * 100 : NaN) : v[k]
function line(v: number[], min: number, max: number, w: number, h: number) {
  const step = w / Math.max(1, v.length - 1)
  let path = '',
    prev = 0
  for (let i = 0; i < v.length; i++) {
    const y = h * (1 - (v[i] - min) / (max - min || 1))
    if (!Number.isFinite(y)) continue
    const x = i * step
    if (i === 0 || !Number.isFinite(v[i - 1])) path += 'M' + x + ' ' + y
    else
      path += 'C' + (x - step * 0.6) + ' ' + prev + ' ' + (x - step * 0.4) + ' ' + y + ' ' + x + ' ' + y
    prev = y
  }
  return path
}
function Spark({ data, color }: { data: number[]; color: string }) {
  const id = useId()
  const seq = data.filter(Number.isFinite)
  if (seq.length < 2) return null
  const min = Math.min(...seq),
    max = Math.max(...seq)
  const d = line(data, min === max ? min - 1 : min, max === min ? max + 1 : max, 110, 36)
  return (
    <svg aria-hidden className="spark" viewBox="0 -3 110 47" preserveAspectRatio="none">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity=".22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {seq.length === data.length && <path d={d + 'L110 44H0Z'} fill={'url(#' + id + ')'} />}
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
      />
    </svg>
  )
}
function Delta({
  v,
  base,
  rate = false,
  neutral = false,
}: {
  v: number
  base: number
  rate?: boolean
  neutral?: boolean
}) {
  const delta = rate ? v - base : ((v - base) / base) * 100
  if (!Number.isFinite(delta))
    return <span className="no-delta">{v > 0 && base === 0 ? 'New' : '—'}</span>
  const up = delta >= 0,
    Icon = up ? ArrowUpRight : ArrowDownRight
  return (
    <span
      className={'delta ' + (Math.abs(delta) < 0.05 ? 'even' : neutral ? 'neutral' : up ? 'up' : 'down')}
      aria-label={
        (delta < 0 ? 'Down ' : 'Up ') +
        Math.abs(delta).toFixed(1) +
        (rate ? ' percentage points' : ' percent')
      }
    >
      {Math.abs(delta) >= 0.05 && <Icon size={14} strokeWidth={2.4} />}
      {Math.abs(delta).toFixed(1)}
      {rate ? ' pp' : '%'}
    </span>
  )
}
export function filteredValues(s: Summary) {
  return [
    s.total.total,
    s.total.total / s.days.length,
    Math.max(...s.days.map((day) => day.total)),
    s.byType.size,
  ]
}
export const filteredNames = ['Requests', 'Daily average', 'Daily peak', 'Service types']
export function Indicators({ r }: { r: Report }) {
  if (r.current.f.status !== 'total')
    return (
      <div className="kpis">
        {[Inbox, CalendarDays, ChartNoAxesCombined, Layers3].map((Icon, i) => {
          const { color } = metrics[i],
            v = filteredValues(r.current)[i]
          return (
            <section className="panel kpi" key={i}>
              <div className="metric-label">
                <i style={{ background: 'color-mix(in srgb, currentColor 12%, transparent)', color }}>
                  <Icon size={17} />
                </i>
                {filteredNames[i]}
              </div>
              <div className="figure">
                <strong>{num(i === 1 ? Math.round(v * 10) / 10 : v)}</strong>
              </div>
              <div className="compare-caption">
                <Delta v={v} base={filteredValues(r.prior)[i]} neutral /> vs. prior{' '}
                {r.current.days.length} days
              </div>
            </section>
          )
        })}
      </div>
    )
  return (
    <div className="kpis">
      {metrics.map(({ key, label, color, icon: Icon }) => {
        const v = val(r.current.total, key),
          b = val(r.prior.total, key)
        const seq = r.current.days.map((t) => val(t, key))
        const window = Math.max(1, Math.ceil(seq.length / 18))
        const data = seq.map(
          (n, i) =>
            seq.slice(Math.max(0, i - window + 1), i + 1).reduce((a, v) => a + v, 0) /
            Math.min(window, i + 1),
        )
        return (
          <section className="panel kpi" key={key}>
            <div className="metric-label">
              <i style={{ background: 'color-mix(in srgb, currentColor 12%, transparent)', color }}>
                <Icon size={17} strokeWidth={2.1} />
              </i>
              {label}
            </div>
            <div className="figure">
              <strong>{format(r.current.total, key)}</strong>
              <Spark data={data} color={color} />
            </div>
            <div className="compare-caption">
              <Delta v={v} base={b} rate={key === 'rate'} neutral={key === 'open'} /> vs. prior{' '}
              {seq.length} days
            </div>
          </section>
        )
      })}
    </div>
  )
}
const levels = [1, 2, 3, 4, 5, 6, 8, 10]
function axis(max: number) {
  if (max > 0 && max < 4) return Math.ceil(max * 25) / 25
  const pow = 10 ** Math.floor(Math.log10(Math.max(max, 4) / 4))
  return 4 * pow * (levels.find((n) => n >= max / (4 * pow)) || 10)
}
const status = { total: 'All requests', open: 'Open', closed: 'Closed', other: 'Other' }
export function Trends({
  r,
  second,
  inspect,
  normalized = false,
  solo = false,
  areas = false,
}: {
  r: Report
  second?: Summary
  normalized?: boolean
  solo?: boolean
  areas?: boolean
  inspect?: (first: string, last: string) => void
}) {
  const [week, setWeek] = useState(r.current.days.length > 90),
    [focus, highlight] = useState(-1)
  const [relative, scale] = useState(areas)
  const [metric, setMetric] = useState<keyof Counts>('total')
  const split = week && r.current.days.length > 7 ? 7 : 1
  const id = useId()
  const series = (solo ? [r.current] : [r.current, second || r.prior]).map((s, i) => {
    const pts: number[] = []
    s.days.forEach((d, j) => {
      const n = Math.floor(j / split)
      pts[n] = (pts[n] || 0) + d[metric]
    })
    const values = normalized
      ? pts.map((n) => per10k(n, s.d.city))
      : second && relative
        ? pts.map((n) => (s.total[metric] ? (n / s.total[metric]) * 100 : 0))
        : pts
    const date = (idx: number) => {
      const start = s.f.start - (s.prior ? s.days.length : 0)
      const fmt = (i: number) => dateLabel(iso(s.d.start, start + i))
      return (
        fmt(idx * split) + (split === 7 ? ' – ' + fmt(Math.min(s.days.length - 1, idx * split + 6)) : '')
      )
    }
    return {
      values,
      name: second
        ? s.d.area || cities[s.d.city].name
        : i
          ? inspect
            ? 'Comparison'
            : 'Previous period'
          : 'Current period',
      date,
      color: i ? (second ? teal : 'var(--chart-reference, #abb4cc)') : purple,
    }
  })
  const max = axis(Math.max(...series.flatMap((s) => s.values)))
  const n = series[0].values.length,
    at = Math.min(focus, n - 1),
    x = n === 1 ? 50 : (Math.max(0, at) * 100) / (n - 1)
  const chartlabel = normalized ? ' per 10k' : second && relative ? '%' : ''
  return (
    <section className="panel trends">
      <div className="panel-head">
        <h2>{normalized ? 'Requests per 10k' : 'Request volume'}</h2>
        <div className="actions">
          {normalized ? null : second ? (
            <label className="small select">
              {relative ? 'Share' : 'Count'}
              <ChevronDown size={14} />
              <select
                aria-label="Chart scale"
                value={relative ? 'Share' : 'Count'}
                onChange={(e) => scale(e.target.value === 'Share')}
              >
                <option>Count</option>
                <option>Share</option>
              </select>
            </label>
          ) : !inspect && r.current.f.status === 'total' ? (
            <label className="small select">
              {status[metric]}
              <ChevronDown size={14} />
              <select
                aria-label="Volume by status"
                value={metric}
                onChange={(e) => setMetric(e.target.value as keyof Counts)}
              >
                {Object.entries(status).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {r.current.days.length > 7 && (
            <label className="small select">
              {week ? 'Weekly' : 'Daily'}
              <ChevronDown size={14} />
              <select
                aria-label="Time interval"
                value={week ? 'Weekly' : 'Daily'}
                onChange={(e) => setWeek(e.target.value === 'Weekly')}
              >
                <option>Daily</option>
                <option>Weekly</option>
              </select>
            </label>
          )}
        </div>
      </div>
      <div className="legends">
        {series.map((s, i) => (
          <span key={i}>
            <i style={{ borderColor: s.color, borderTopStyle: !second && i ? 'dashed' : 'solid' }} />
            {s.name}
          </span>
        ))}
      </div>
      <div
        className={'plot' + (inspect ? ' pick-day' : '')}
        onClick={(e) => {
          if (!inspect) return
          const box = e.currentTarget.getBoundingClientRect()
          const index =
            Math.max(0, Math.min(n - 1, Math.round(((e.clientX - box.left) / box.width) * (n - 1)))) *
            split
          inspect(
            iso(r.current.d.start, r.current.f.start + index),
            iso(r.current.d.start, Math.min(r.current.f.end, r.current.f.start + index + split - 1)),
          )
        }}
        role="slider"
        tabIndex={0}
        aria-label="Request volume by date"
        aria-valuemax={n - 1}
        aria-valuemin={0}
        aria-valuenow={Math.max(at, 0)}
        aria-valuetext={series
          .map(
            (s) =>
              s.name +
              ' ' +
              s.date(Math.max(at, 0)) +
              ' ' +
              s.values[Math.max(at, 0)].toFixed(normalized ? 2 : chartlabel ? 1 : 0) +
              chartlabel,
          )
          .join(', ')}
        onKeyDown={(e) => {
          if (inspect && e.key === 'Enter') {
            const idx = Math.max(0, at) * split
            inspect(
              iso(r.current.d.start, r.current.f.start + idx),
              iso(r.current.d.start, Math.min(r.current.f.end, r.current.f.start + idx + split - 1)),
            )
          }
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            highlight(Math.min(n - 1, Math.max(0, at + (e.key === 'ArrowRight' ? 1 : -1))))
          }
          if (e.key === 'Escape') highlight(-1)
        }}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          highlight(Math.max(0, Math.round(((e.clientX - box.left) / box.width) * (n - 1))))
        }}
        onPointerLeave={() => highlight(-1)}
        onBlur={() => highlight(-1)}
      >
        {split === 7 && r.current.days.length % 7 !== 0 && (
          <div aria-hidden className="partial-band" style={{ width: Math.max(3, 50 / (n - 1)) + '%' }} />
        )}
        {[4, 3, 2, 1, 0].map((i) => (
          <div key={i} className="grid-line" style={{ bottom: i * 25 + '%' }}>
            <span>{num((i * max) / 4) + (normalized ? '' : chartlabel)}</span>
          </div>
        ))}
        <svg width="100%" height="100%" viewBox="0 0 600 235" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={purple} stopOpacity=".2" />
              <stop offset="100%" stopColor={purple} stopOpacity=".01" />
            </linearGradient>
          </defs>
          {(solo ? [0] : [1, 0]).map((i) => {
            if (n === 1)
              return (
                <circle
                  key={i}
                  cx="300"
                  cy={235 * (1 - series[i].values[0] / max)}
                  r={6}
                  fill={series[i].color}
                />
              )
            const d = line(series[i].values, 0, max, 600, 235)
            return (
              <g key={i}>
                {i === 0 && <path d={d + 'L600 235H0Z'} fill={'url(#' + id + ')'} />}
                <path
                  d={d}
                  fill="none"
                  stroke={series[i].color}
                  strokeWidth={i && !second ? 1.9 : 2.6}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  strokeDasharray={i && !second ? '4 5' : undefined}
                />
              </g>
            )
          })}
        </svg>
        {Array.from({ length: Math.min(5, n) }, (_, i) =>
          n === 1 ? 0 : Math.round((i * (n - 1)) / (Math.min(5, n) - 1)),
        ).map((idx) => (
          <span
            key={idx}
            className="x-label"
            style={{ left: (n === 1 ? 50 : (idx * 100) / (n - 1)) + '%' }}
          >
            {series[0].date(idx).split(' – ')[0]}
          </span>
        ))}
        {at >= 0 && (
          <>
            <div className="chart-cursor" style={{ left: x + '%' }}>
              {series.map((s, i) => (
                <b key={i} style={{ bottom: (s.values[at] / max) * 100 + '%', background: s.color }} />
              ))}
            </div>
            <div className="chart-tip" style={x > 50 ? { right: 100 - x + '%' } : { left: x + '%' }}>
              {series.map((s, i) => (
                <div key={i}>
                  <i style={{ background: s.color }} />
                  {second ? s.name + ' · ' : ''}
                  {s.date(at)}
                  <b>
                    {normalized
                      ? s.values[at].toFixed(2)
                      : chartlabel
                        ? s.values[at].toFixed(1) + '%'
                        : num(s.values[at])}
                  </b>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {second && relative && !normalized && (
        <small className="chart-foot">
          Share of each {areas ? 'area' : 'city'}’s requests in the selected period
        </small>
      )}
      {split === 7 && r.current.days.length % 7 !== 0 && (
        <small className="chart-foot">Shaded interval · {r.current.days.length % 7} of 7 days</small>
      )}
    </section>
  )
}
const colors = [purple, teal, '#f3a033', '#4082fa', '#ee6787', '#aab3c5']
export function Mix({ s, choose }: { s: Summary; choose: (v: string) => void }) {
  const all = [...s.byGroup].sort((a, b) => b[1].total - a[1].total)
  const parts = all.slice(0, 5).map(([name, { total }]) => ({ name, total }))
  if (all.length > 5)
    parts.push({ name: 'Remaining groups', total: all.slice(5).reduce((n, [, v]) => n + v.total, 0) })
  let sum = 0
  const gradient = parts
    .map((p, i) => {
      const a = sum
      sum += (p.total * 100) / s.total.total
      return (
        colors[i] +
        ' ' +
        a +
        '% ' +
        (sum - 0.45) +
        '%, var(--surface, white) ' +
        (sum - 0.45) +
        '% ' +
        sum +
        '%'
      )
    })
    .join(',')
  const [hover, set] = useState(-1)
  return (
    <section className="panel mix">
      <div className="panel-head">
        <h2>Service mix</h2>
        <span className="muted">{all.length} groups</span>
      </div>
      {parts.length ? (
        <div className="mix-body">
          <div className="ring" style={{ background: 'conic-gradient(' + gradient + ')' }}>
            <div>
              <strong>{num(parts[hover]?.total ?? s.total.total)}</strong>
              <small>Requests</small>
            </div>
          </div>
          <div className="mix-list">
            {parts.map((p, i) => (
              <button
                key={i}
                onMouseEnter={() => set(i)}
                onMouseLeave={() => set(-1)}
                disabled={i === 5}
                onClick={() => choose(p.name)}
              >
                <i style={{ background: colors[i] }} />
                {p.name}
                <b>{pct(p.total, s.total.total)}</b>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="empty">No matching services</div>
      )}
    </section>
  )
}
export function Services({
  r,
  select,
  compact = false,
  active,
  fieldAction,
}: {
  r: Report
  select: (s: string) => void
  compact?: boolean
  active?: string
  fieldAction?: React.ReactNode
}) {
  const [all, expand] = useState(false),
    [search, query] = useState(''),
    [sort, order] = useState<keyof Counts>('total')
  const { d, byType } = r.current
  const limited = r.current.f.status !== 'total'
  const entries = [...byType]
    .filter(([id]) => d.types[id][0].toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => b[1][sort] - a[1][sort])
  return (
    <section className={'panel services ' + (compact ? 'compact' : '')}>
      <div className="panel-head">
        <h2>Top services</h2>
        {fieldAction}
        {(entries.length > 5 || all) && (
          <button
            className="link"
            onClick={() => {
              expand(!all)
              query('')
            }}
          >
            {all ? 'Show top 5' : 'View all'}
            <ChevronRight size={15} />
          </button>
        )}
      </div>
      {(all || compact) && (
        <label className="search">
          <Search size={16} />
          <input placeholder="Search services" value={search} onChange={(e) => query(e.target.value)} />
          {search && (
            <button aria-label="Clear search" onClick={() => query('')}>
              <X size={15} />
            </button>
          )}
        </label>
      )}
      <div className="service-head">
        <span>Service type</span>
        {(['total', 'open'] as const).map((s) =>
          s === 'open' && limited ? (
            <span key={s}>Prior</span>
          ) : (
            <button key={s} className={sort === s ? 'sorted' : ''} onClick={() => order(s)}>
              {s === 'total' ? 'Requests' : 'Open'} <ArrowUpDown size={12} />
            </button>
          ),
        )}
        <span>Change</span>
      </div>
      <div className="service-list">
        {entries.slice(0, all || search ? Infinity : 5).map(([id, v]) => (
          <button
            key={id}
            onClick={() => select(d.types[id][0])}
            aria-pressed={compact ? active === d.types[id][0] : undefined}
            className="service"
          >
            <div>
              <span>{d.types[id][0]}</span>
              <i>
                <em
                  style={{ width: (100 * v.total) / Math.max(...entries.map(([, b]) => b.total)) + '%' }}
                />
              </i>
            </div>
            <strong>{num(v.total)}</strong>
            <span>{num(limited ? r.prior.byType.get(id)?.total || 0 : v.open)}</span>
            <Delta v={v.total} base={r.prior.byType.get(id)?.total || 0} />
          </button>
        ))}
      </div>
      {!entries.length && <div className="empty">No matching services</div>}
    </section>
  )
}
export function Comparison({
  a,
  b,
  select,
  normalized = false,
}: {
  a: Summary
  b: Summary
  normalized?: boolean
  select: (group: string) => void
}) {
  const names = [...new Set([...a.byGroup.keys(), ...b.byGroup.keys()])]
  const n = (s: Summary, g: string) => s.byGroup.get(g)?.total || 0
  const frac = (s: Summary, g: string) =>
    normalized ? per10k(n(s, g), s.d.city) : (n(s, g) / (s.total.total || 1)) * 100
  const peak = normalized ? Math.max(0.00001, ...names.flatMap((g) => [frac(a, g), frac(b, g)])) : 100
  return (
    <section className="panel comparison">
      <div className="panel-head">
        <h2>{normalized ? 'Service groups per 10k' : 'Share by service group'}</h2>
      </div>
      <div className="group-line headings">
        <span>Group</span>
        <span>{cities[a.d.city].name}</span>
        <span>{cities[b.d.city].name}</span>
      </div>
      {names
        .sort((i, j) => frac(a, j) + frac(b, j) - frac(a, i) - frac(b, i))
        .map((g) => (
          <button key={g} className="group-line" onClick={() => select(g)}>
            <span>{g}</span>
            {[a, b].map((s, i) => (
              <div key={i}>
                <div>
                  {num(n(s, g))}{' '}
                  <b>{normalized ? rateLabel(n(s, g), s.d.city) : pct(n(s, g), s.total.total)}</b>
                </div>
                <i>
                  <em
                    style={{ width: (100 * frac(s, g)) / peak + '%', background: i ? teal : purple }}
                  />
                </i>
              </div>
            ))}
          </button>
        ))}
      {!names.length && <div className="empty">No matching requests</div>}
    </section>
  )
}
