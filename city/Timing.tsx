import { Clock3, CalendarClock } from 'lucide-react'
import { cities, num, pct, type Summary } from './data'
import { durations } from './durations'
import { dateWindow, spanLabel } from './findings'
import './timing.css'

const timingSource = (s: Summary) =>
  ({
    elpaso: 'EP311 does not publish a completion timestamp.',
    dc: 'DC resolution timestamps include cases recorded as closed after transfer or duplication.',
    austin: 'Austin includes incomplete closures. Elapsed times use local clock readings.',
    sf: 'San Francisco records administrative closure in local time.',
    houston: 'Houston Closed Date is treated as local time. Clock changes can affect elapsed hours.',
  })[s.d.city]
export function Timing({ s }: { s: Summary }) {
  const timed = durations(s)
  if (!timed?.measured) return null
  return (
    <details className="panel timing" id="timing">
      <summary className="panel-head">
        <h2>
          <Clock3 size={18} />
          Time to close
        </h2>
        <span>Median · {timed.median}</span>
      </summary>
      <div className="timing-body">
        <div className="timing-content">
          <div>
            <p className="measure-date">
              Created {spanLabel(dateWindow(s))} · {num(timed.measured)} of {num(timed.closed)} closed
              reports timed
            </p>
            <div className="time-figures">
              <div>
                Median<b>{timed.median}</b>
              </div>
              <div>
                90th percentile<b>{timed.p90}</b>
              </div>
              <div>
                Within 24 hours<b>{pct(timed.within24, timed.measured)}</b>
              </div>
              <div>
                Over 30 days<b>{num(timed.over30)}</b>
              </div>
            </div>
            <p className="time-note">
              Administrative closure may differ from first response or repair. Recent reports have had
              less time to close. {timingSource(s)}
            </p>
          </div>
          <div className="time-hist">
            {timed.bands.map((b) => (
              <div key={b.label} className="time-band">
                <span>{b.label}</span>
                <i>
                  <b style={{ width: pct(b.count, timed.measured) }} />
                </i>
                <strong>{num(b.count)}</strong>
                <span>{pct(b.count, timed.measured)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </details>
  )
}
export function TimingCompare({ a, b }: { a: Summary; b: Summary }) {
  const cols = [a, b].map((s) => {
    const t = durations(s)
    return t?.measured
      ? [cities[s.d.city].name, num(t.measured) + ' / ' + num(t.closed), t.median, t.p90]
      : null
  })
  if (!cols[0] || !cols[1]) return null
  return (
    <section className="panel timing">
      <div className="panel-head">
        <h2>
          <CalendarClock size={18} />
          Time to close
        </h2>
      </div>
      <div className="timing-body">
        {['City', 'Timed / closed', 'Median', '90th percentile'].map((label, i) => (
          <div key={label} className="time-compare">
            <span>{label}</span>
            <b>{cols[0]![i]}</b>
            <b>{cols[1]![i]}</b>
          </div>
        ))}
        <p className="time-note">
          Cases created during the selected dates. {timingSource(a)} {timingSource(b)}
        </p>
      </div>
    </section>
  )
}
