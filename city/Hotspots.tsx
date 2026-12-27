import { useEffect, useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  CalendarDays,
  ArrowUpRight,
  Locate,
} from 'lucide-react'
import { num, dateLabel, iso, type Dataset, type Selection } from './data'
import { nearby, type Place, type Recurring, type Spot, type WindowMonth } from './recurrence'
import { SpotMap } from './SpotMap'
import './hotspots.css'
const full = (m: WindowMonth) =>
  new Date(m.start).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' }) +
  (m.partial ? ' · partial' : '')
const zoneLabel = (s: Spot) =>
  s.districts.length === 1
    ? 'District ' + s.districts[0]
    : s.districts.length
      ? 'Districts ' + s.districts.join(' / ')
      : ''
type Props = { d: Dataset; h: Recurring; f: Selection; update: (next: Selection) => void }
function pointsInMonth(d: Dataset, f: Selection, s: Spot, m: WindowMonth) {
  const type = d.types.findIndex((t) => t[0] === s.service)
  const days = []
  const start = Math.round((Date.parse(m.start) - Date.parse(d.start)) / 86400000)
  for (let i = start; i < d.days.length && iso(d.start, i) <= m.end; i++) {
    const row = d.days[i]
    let n = 0
    for (let j = 0; j < row.length; j += 6) {
      if (
        row[j] !== type ||
        row[j + 1] !== s.x ||
        row[j + 2] !== s.y ||
        (f.hotZone && d.districts?.[i][j / 6] !== f.hotZone)
      )
        continue
      n +=
        f.status === 'total'
          ? row[j + 3] + row[j + 4] + row[j + 5]
          : row[j + { closed: 3, open: 4, other: 5 }[f.status]]
    }
    days.push({ day: iso(d.start, i), n })
  }
  return days
}
const ranges = ['6', '12', '2026', 'all']
export function Hotspots({ d, h, f, update }: Props) {
  const [places, names] = useState<Place[]>([])
  const [playing, play] = useState(false)
  const [page, go] = useState(0),
    [order, sort] = useState('repeat')
  const { list, months, best, threshold } = h
  const selected = f.hotCell ? best.get(f.hotCell) || list[0] : list[0]
  const cursor = months.findIndex((m) => m.key === f.hotMonth)
  const period = months[cursor]
  const [hover, mark] = useState(-1)
  const sample = selected
    ? !playing && hover >= 0 && hover < months.length
      ? hover
      : cursor >= 0
        ? cursor
        : selected.peak
    : 0
  const focus = months[sample]
  const lookup = useMemo(
    () => (selected && period ? pointsInMonth(d, f, selected, period) : []),
    [selected, period, d, f.status, f.hotZone],
  )
  const dailyPeak = lookup.reduce((a, b) => (b.n > a.n ? b : a), { n: 0, day: '' })
  const rows = useMemo(() => {
    if (order === 'total') return list.slice().sort((a, b) => b.total - a.total)
    if (order === 'recent')
      return list.slice().sort((a, b) => (b.counts.at(-1) || 0) - (a.counts.at(-1) || 0))
    return list
  }, [list, order])
  const at = Math.min(page, Math.max(0, Math.ceil(rows.length / 6) - 1))
  function setMonth(i: number) {
    play(false)
    mark(-1)
    update({ ...f, hotMonth: months[i]?.key })
  }
  useEffect(() => {
    if (!playing) return
    if (cursor === months.length - 1) {
      play(false)
      return
    }
    const timer = setTimeout(() => update({ ...f, hotMonth: months[cursor + 1].key }), 1150)
    return () => clearTimeout(timer)
  }, [playing, months, cursor, f, update])
  const pick = (s: Spot) => {
    play(false)
    update({ ...f, hotCell: s.id })
  }
  const edit = (change: Partial<Selection>) => {
    go(0)
    mark(-1)
    play(false)
    update({ ...f, hotCell: undefined, hotMonth: undefined, ...change })
  }
  const values = selected?.counts || []
  const ceiling = Math.max(1, ...values)
  const districts = d.city === 'elpaso'
  const activity = cursor < 0 ? list.length : list.filter((s) => s.counts[cursor] > 0).length
  const title = (s: Spot) => nearby(s, places)
  const serviceNames = d.types
    .filter(([, g]) => !f.group || g === f.group)
    .map((t) => t[0])
    .sort()
  const active = selected && selected.active >= threshold
  const stopped = () => {
    if (!playing && (cursor < 0 || cursor === months.length - 1))
      update({ ...f, hotMonth: months[0].key })
    play(!playing)
  }
  const zone = f.hotZone || (selected?.districts.length === 1 ? selected.districts[0] : undefined)
  const destination = zone ? 'District ' + zone : 'Citywide'
  const link = (from: string, to = from) =>
    selected
      ? '?' +
        new URLSearchParams({
          city: d.city,
          service: selected.service,
          on: from,
          until: to,
          ...(f.status === 'total' ? {} : { status: f.status }),
          ...(zone ? { district: String(zone) } : {}),
        }) +
        (zone ? '#districts' : '#insights')
      : ''
  const [day, read] = useState('')
  const target = lookup.find((p) => p.day === day) || dailyPeak
  return (
    <div className="stack spots">
      <section className="panel hot-controls">
        <div className="hot-title">
          <span>
            <Locate size={17} />
            Recurring hotspots
          </span>
          <small>
            {num(list.length)} cells · same service in {threshold}+ months
          </small>
        </div>
        <div className="hot-selects">
          <label>
            Service
            <select
              aria-label="Hotspot service"
              value={f.service}
              onChange={(e) => edit({ service: e.target.value })}
            >
              <option value="">All services</option>
              {serviceNames.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          {districts && (
            <label>
              Area
              <select
                aria-label="Hotspot district"
                value={f.hotZone || ''}
                onChange={(e) => edit({ hotZone: Number(e.target.value) || undefined })}
              >
                <option value="">Citywide</option>
                {Array.from({ length: 8 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    District {i + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            History
            <select
              aria-label="Hotspot history"
              value={f.hotSpan || '12'}
              onChange={(e) =>
                edit({
                  hotSpan: e.target.value,
                  hotMin: e.target.value === '6' && threshold > 6 ? 3 : threshold,
                })
              }
            >
              {ranges.map((v, i) => (
                <option key={v} value={v}>
                  {['6 months', '12 months', '2026', 'All dates'][i]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Recurrence
            <select
              aria-label="Minimum active months"
              value={threshold}
              onChange={(e) => edit({ hotMin: Number(e.target.value) })}
            >
              {[2, 3, 6, 9, 12]
                .filter((n) => n <= months.length)
                .map((n) => (
                  <option key={n} value={n}>
                    {n}+ months
                  </option>
                ))}
            </select>
          </label>
        </div>
      </section>
      {f.hotCell && !best.has(f.hotCell) && (
        <p className="note">
          That cell has no matching reports in this window. Showing available locations.
        </p>
      )}
      {!selected ? (
        <section className="panel hot-empty">
          <h2>No locations match this combination</h2>
          <p>Try a longer history, fewer required months or another service.</p>
          <button
            className="small"
            onClick={() =>
              edit({
                hotSpan: 'all',
                hotMin: 2,
                hotZone: undefined,
                status: 'total',
                group: '',
                service: '',
              })
            }
          >
            Show recurring locations
          </button>
        </section>
      ) : (
        <>
          <div className="panels hot-panels">
            <section className="panel map-card hot-map">
              <div className="panel-head">
                <h2>{period ? full(period) : 'All months'}</h2>
                <span>
                  {num(activity)} {period ? 'active' : 'recurring'} cells
                </span>
              </div>
              <SpotMap
                h={h}
                d={d}
                zone={f.hotZone}
                month={cursor}
                selected={selected}
                places={places}
                labels={names}
                choose={pick}
              />
              <div className="playhead">
                <button
                  aria-label={playing ? 'Pause timeline' : 'Play timeline'}
                  className="play"
                  onClick={stopped}
                >
                  {playing ? <Pause size={15} /> : <Play size={15} />}
                </button>
                <button
                  aria-label="Previous month"
                  onClick={() => setMonth(cursor < 0 ? months.length - 1 : cursor - 1)}
                  disabled={cursor === 0}
                >
                  <ChevronLeft size={17} />
                </button>
                <div>
                  <input
                    type="range"
                    min="0"
                    max={months.length - 1}
                    value={Math.max(0, cursor)}
                    aria-label="Map month"
                    aria-valuetext={period ? full(period) : 'All months'}
                    onChange={(e) => setMonth(Number(e.target.value))}
                    onClick={(e) => {
                      if (cursor < 0) setMonth(Number(e.currentTarget.value))
                    }}
                  />
                  <div>
                    <span>{dateLabel(months[0].start, true)}</span>
                    <span>{dateLabel(months.at(-1)!.end, true)}</span>
                  </div>
                </div>
                <button
                  aria-label="Next month"
                  onClick={() => setMonth(cursor + 1)}
                  disabled={cursor === months.length - 1}
                >
                  <ChevronRight size={17} />
                </button>
                <button className="reset-hot" aria-pressed={cursor < 0} onClick={() => setMonth(-1)}>
                  <RotateCcw size={13} /> All
                </button>
              </div>
            </section>
            <section className="panel spot-detail" aria-label="Cell history">
              <div className="spot-where">
                <MapPin size={16} />
                {title(selected)}
                {zoneLabel(selected) && ' · ' + zoneLabel(selected)}
              </div>
              <h2>{selected.service}</h2>
              <div className="spot-meta">
                Cell {selected.id} · 500 m grid · {num(selected.days)} reporting days
              </div>
              {!active && (
                <p className="note">This selected location falls below the recurrence threshold.</p>
              )}
              <div className="spot-stats">
                <div>
                  <b>{num(selected.total)}</b>Reports
                </div>
                <div>
                  <b>
                    {selected.active}
                    <small> / {months.length}</small>
                  </b>
                  Active months
                </div>
                <button onClick={() => setMonth(selected.peak)}>
                  <b>{num(ceiling)}</b>Peak · {full(months[selected.peak])}
                </button>
              </div>
              <div className="month-read">
                <CalendarDays size={15} />
                {full(focus)}
                <strong>
                  {num(values[sample])} {values[sample] === 1 ? 'report' : 'reports'}
                </strong>
              </div>
              <div className="hot-bars" onMouseLeave={() => mark(-1)}>
                {months.map((m, i) => (
                  <button
                    key={m.key}
                    className={(i === sample ? 'highlight ' : '') + (m.partial ? 'partial' : '')}
                    onFocus={() => mark(i)}
                    onBlur={() => mark(-1)}
                    onMouseEnter={() => mark(i)}
                    onClick={() => setMonth(i)}
                    aria-label={full(m) + ' · ' + values[i] + ' reports'}
                    aria-pressed={i === cursor}
                  >
                    <i
                      style={{ height: Math.max(values[i] ? 4 : 1, (100 * values[i]) / ceiling) + '%' }}
                    />
                    <span>
                      {months.length > 12 ? dateLabel(m.start)[0] : dateLabel(m.start).split(' ')[0]}
                    </span>
                  </button>
                ))}
              </div>
              {period ? (
                <div className="day-counts">
                  <div onMouseLeave={() => read('')}>
                    {lookup.map((p) => (
                      <a
                        key={p.day}
                        href={link(p.day)}
                        aria-label={
                          destination +
                          ' · ' +
                          dateLabel(p.day, true) +
                          ' · ' +
                          p.n +
                          ' reports in this cell'
                        }
                        onFocus={() => read(p.day)}
                        onBlur={() => read('')}
                        onMouseEnter={() => read(p.day)}
                      >
                        <i style={{ height: Math.max(2, (100 * p.n) / (dailyPeak.n || 1)) + '%' }} />
                      </a>
                    ))}
                  </div>
                  <small>
                    {target.day ? (
                      <a href={link(target.day)}>
                        {target === dailyPeak ? 'Busiest day · ' : ''}
                        {dateLabel(target.day, true)} · {num(target.n)}{' '}
                        {target.n === 1 ? 'report' : 'reports'} <ArrowUpRight size={12} />
                      </a>
                    ) : (
                      'No reports for this service here that month.'
                    )}
                  </small>
                </div>
              ) : (
                <p className="spot-meta">
                  First {dateLabel(selected.first, true)} · Latest {dateLabel(selected.last, true)}
                  {months.at(-1)?.partial ? ' · Stripes show a partial month.' : ''}
                </p>
              )}
              <div className="spot-links">
                {!f.service && (
                  <button onClick={() => edit({ service: selected.service, hotCell: selected.id })}>
                    Filter this service
                  </button>
                )}
                <a href={link(focus.start, focus.end)}>
                  {destination} · {full(focus)} <ArrowUpRight size={14} />
                </a>
              </div>
            </section>
          </div>
          <section className="panel hot-rank">
            <div className="panel-head">
              <h2>Recurring locations</h2>
              <select
                className="small"
                aria-label="Rank locations"
                value={order}
                onChange={(e) => {
                  sort(e.target.value)
                  go(0)
                }}
              >
                <option value="repeat">Most months</option>
                <option value="total">Most reports</option>
                <option value="recent">Latest month</option>
              </select>
            </div>
            <div className="hot-list">
              <div className="hot-row">
                <span>Location</span>
                <span>Service</span>
                <span>Monthly activity</span>
                <span>Months</span>
                <span>Reports</span>
                <span>Latest</span>
              </div>
              {rows.slice(at * 6, at * 6 + 6).map((s) => (
                <button
                  key={s.id}
                  className="hot-row"
                  aria-pressed={selected.id === s.id}
                  onClick={() => {
                    pick(s)
                    document.querySelector('.hot-panels')?.scrollIntoView({ block: 'start' })
                  }}
                >
                  <span>
                    <b>{title(s)}</b>
                    <small>
                      {zoneLabel(s) && zoneLabel(s) + ' · '}Cell {s.id}
                    </small>
                  </span>
                  <span>{s.service}</span>
                  <span aria-hidden className="mini-spark">
                    {s.counts.map((n, i) => (
                      <i key={i} style={{ height: Math.max(4, (100 * n) / s.counts[s.peak]) + '%' }} />
                    ))}
                  </span>
                  <span>
                    {s.active} / {months.length}
                  </span>
                  <span>{num(s.total)}</span>
                  <span>{num(s.counts.at(-1)!)}</span>
                </button>
              ))}
            </div>
            {list.length > 6 && (
              <div className="hot-paging">
                <button disabled={at === 0} onClick={() => go(at - 1)} aria-label="Previous locations">
                  <ChevronLeft size={16} />
                </button>
                {at * 6 + 1}–{Math.min(at * 6 + 6, list.length)} of {num(list.length)}
                <button
                  disabled={at * 6 + 6 >= list.length}
                  onClick={() => go(at + 1)}
                  aria-label="Next locations"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </section>
          <p className="note">
            Each cell shows its service with the most active months, breaking ties by report count.
            Months can be nonconsecutive. Reports may describe different incidents or repeated reports of
            one issue. Place names are nearby map labels. {num(h.mapped)} matching reports mapped
            {h.unmapped ? ' · ' + num(h.unmapped) + ' unmapped' : ''}.
          </p>
        </>
      )}
    </div>
  )
}
