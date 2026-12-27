import { Clock3, ChevronRight, CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { cities, iso, dateLabel, num, pct, type Summary } from './data'
import { durations, openAges } from './durations'
import { dateWindow, spanLabel } from './findings'
import './timing.css'

const ageLabel = (v: number | null) => (v === null ? '—' : num(v) + (v === 1 ? ' day' : ' days'))
const timingSource = (s: Summary) =>
  ({
    elpaso: 'EP311 does not publish a completion timestamp.',
    dc: 'DC resolution timestamps include cases recorded as closed after transfer or duplication.',
    austin: 'Austin includes incomplete closures. Elapsed times use local clock readings.',
    sf: 'San Francisco records administrative closure in local time.',
    houston: 'Houston Closed Date is treated as local time. Clock changes can affect elapsed hours.',
  })[s.d.city]
const widths = [0, 1, 3, 7, 14, 30, Infinity]
function openBands(s: Summary) {
  const rows = ['0–1 days', '2–3 days', '4–7 days', '8–14 days', '15–30 days', 'Over 30 days'].map(
    (label) => ({ label, count: 0, start: '', end: '' }),
  )
  const { start } = dateWindow(s)
  for (let i = 0; i < s.days.length; i++) {
    const day = s.days[i],
      age = s.d.days.length - s.f.start - i - 1
    const row = rows[widths.findIndex((v, j) => j > 0 && age <= v) - 1]
    if (!row) continue
    if (!row.start) row.start = iso(start, i)
    row.end = iso(start, i)
    row.count += day.open
  }
  return rows
}
export function Timing({ s, drill }: { s: Summary; drill: (start: string, end: string) => void }) {
  const timed = durations(s),
    age = openAges(s)
  const [mode, select] = useState<'closed' | 'open'>('closed')
  const canOpen = ['total', 'open'].includes(s.f.status)
  const isOpen = canOpen && (!timed || mode === 'open' || !timed.measured)
  const rows = isOpen ? openBands(s) : timed?.bands || []
  const base = isOpen ? age.open : timed?.measured || 0
  const stats = isOpen
    ? [
        ['Still marked open', num(age.open)],
        ['Median age', ageLabel(age.median)],
        ['Oldest', ageLabel(age.oldest)],
        ['Over 30 days', num(age.over30)],
      ]
    : timed
      ? [
          ['Median', timed.median || '—'],
          ['90th percentile', timed.p90 || '—'],
          ['Within 24 hours', pct(timed.within24, timed.measured)],
          ['Over 30 days', num(timed.over30)],
        ]
      : []
  return (
    <section id="timing" className="panel timing">
      <div className="panel-head">
        <h2>
          <Clock3 size={18} />
          {isOpen ? 'Age of open requests' : 'Time to close'}
        </h2>
        {timed && canOpen && !!timed.measured && (
          <div className="seg">
            <button aria-pressed={!isOpen} onClick={() => select('closed')}>
              Closed
            </button>
            <button aria-pressed={isOpen} onClick={() => select('open')}>
              Open
            </button>
          </div>
        )}
      </div>
      <div className="timing-body">
        {stats.length > 0 ? (
          <div className="timing-content">
            <div>
              <p className="measure-date">
                {s.f.service || s.f.group || s.d.area || cities[s.d.city].name} · Created{' '}
                {spanLabel(dateWindow(s))}
              </p>
              <div className="time-figures">
                {stats.map(([label, value]) => (
                  <div key={label}>
                    {label}
                    <b>{value}</b>
                  </div>
                ))}
              </div>
              <p className="time-note">
                {isOpen ? (
                  <>
                    Age runs from creation through {dateLabel(age.asOf, true)} for records currently
                    marked open. Cases may have reopened. {s.d.city === 'elpaso' && timingSource(s)}
                  </>
                ) : (
                  <>
                    Measured {num(base)} of {num(timed!.closed)} closed requests. Intervals show where
                    each percentile falls. {timingSource(s)}
                  </>
                )}
              </p>
            </div>
            <div className="time-hist">
              {rows.map((row) => {
                const body = (
                  <>
                    <span>{row.label}</span>
                    <i>
                      <b style={{ width: (base ? (100 * row.count) / base : 0) + '%' }} />
                    </i>
                    <strong>{num(row.count)}</strong>
                    <span>{pct(row.count, base)}</span>
                  </>
                )
                return 'start' in row && 'end' in row && row.count ? (
                  <button
                    key={row.label}
                    className="time-band"
                    onClick={() => drill(String(row.start), String(row.end))}
                  >
                    {body}
                    <ChevronRight size={13} />
                  </button>
                ) : (
                  <div key={row.label} className="time-band">
                    {body}
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          <p className="time-note">
            {s.d.city === 'elpaso' ? timingSource(s) : 'Timing is unavailable for this status.'}
          </p>
        )}
        {!isOpen && timed && (
          <p className="time-caveat">
            Administrative closure can differ from the first response or repair. Recent requests have had
            less time to close.{' '}
            {timed.missing ? num(timed.missing) + ' closed records lack a valid interval.' : ''}
          </p>
        )}
      </div>
    </section>
  )
}

export function TimingCompare({ a, b }: { a: Summary; b: Summary }) {
  if (a.f.status === 'other') return null
  const cols = [a, b].map((s) => {
    const closed = durations(s),
      ages = openAges(s)
    return [
      cities[s.d.city].name,
      closed ? num(closed.measured) + ' / ' + num(closed.closed) : '—',
      closed?.median || '—',
      closed?.p90 || '—',
      ageLabel(ages.median),
      num(ages.over30),
    ]
  })
  const names = [
    'City',
    'Timed / closed',
    'Median time to close',
    '90th percentile',
    'Median age of open requests',
    'Open over 30 days',
  ]
  return (
    <section className="panel timing">
      <div className="panel-head">
        <h2>
          <CalendarClock size={18} />
          Service timelines
        </h2>
      </div>
      <div className="timing-body">
        {names.map(
          (name, i) =>
            (i === 0 || (i <= 3 ? a.f.status !== 'open' : a.f.status !== 'closed')) && (
              <div key={name} className="time-compare">
                <span>{name}</span>
                <b>{cols[0][i]}</b>
                <b>{cols[1][i]}</b>
              </div>
            ),
        )}
        <p className="time-note">
          Cases created during the selected dates. Open ages use {dateLabel(openAges(a).asOf, true)}.
          Closure times exclude open cases. {timingSource(a)} {timingSource(b)}
        </p>
      </div>
    </section>
  )
}
