import { useMemo, useState } from 'react'
import { CalendarDays, ChevronDown, CloudRain, MapPin } from 'lucide-react'
import { cities, iso, num, dateLabel, type Summary } from './data'
import { daily, fullDate, offset, spanLabel, type Station } from './findings'
import { isRainService, maxWeeks, minimumPairs, thresholds, weatherLag } from './weatherLag.ts'
import './weatherLag.css'

type Props = {
  s: Summary
  station?: Station
  jump: (start: string, end?: string, vs?: string) => void
  scenario?: string
  thresholdIn?: number
  onThreshold?: (value: number) => void
}
type RainHistory = ReturnType<typeof weatherLag>
const labels: Record<number, string> = {
  0: 'Same day',
  1: 'Next day',
  2: '2 days later',
  3: '3 days later',
  7: '1 week later',
}
const fmt = (x: number) =>
  x.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const change = (x: number, decimal = false) =>
  (x > 0 ? '+' : x < 0 ? '−' : '') + (decimal ? fmt(Math.abs(x)) : num(Math.abs(x)))
const reports = (n: number) => num(n) + (n === 1 ? ' report' : ' reports')

export function WeatherLag(props: Props) {
  const { s } = props
  const { d, f } = s
  if (
    !isRainService(d.city, f.service) ||
    !d.types.some(([name, group]) => name === f.service && (!f.group || group === f.group))
  )
    return null
  return <RainPanel {...props} />
}

function RainPanel({ s, station, jump, scenario, thresholdIn, onThreshold }: Props) {
  const { d, f } = s
  const [localThreshold, setThreshold] = useState(thresholds[0])
  const threshold = thresholdIn ?? localThreshold
  const days = useMemo(() => daily(d, f), [d, f.service, f.group, f.status])
  const result = useMemo(
    () => station && weatherLag(days, station.observations, threshold, f.service),
    [days, station, threshold, f.service],
  )
  const history = spanLabel({ start: d.start, end: iso(d.start, d.days.length - 1) })
  const count = result?.pairs.length ?? 0
  const available = !!result && !!station && result.missing < days.length
  return (
    <section className="panel lag-panel" id="weather-lag" aria-label="Rain and service reports">
      <div className="panel-head">
        <div>
          <h2>
            <CloudRain size={19} />
            Reports after rain
          </h2>
          <p className="sub-note">
            {f.service} · {d.area || cities[d.city].name}
            {f.status !== 'total' && ' · Currently marked ' + f.status}
            {' · '}Full history · {history}
          </p>
        </div>
        {available && (
          <label className="lag-threshold">
            Daily precipitation
            <select
              className="small"
              aria-label="Minimum daily precipitation"
              value={threshold}
              onChange={(e) => {
                const value = Number(e.target.value)
                setThreshold(value)
                onThreshold?.(value)
              }}
            >
              {thresholds.map((t) => (
                <option key={t} value={t}>
                  {t.toFixed(2)} in or more
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="lag-body">
        {!available ? (
          <p>Station observations unavailable for this period.</p>
        ) : (
          <>
            <div aria-live="polite">
              {count >= minimumPairs ? (
                <>
                  <p>
                    We compared <strong>{count} rain events</strong> with earlier dry spells on the same
                    weekdays. Counts are daily averages. The dates below follow your scenario.
                  </p>
                  <DayComparison result={result} scenario={scenario} />
                  <p>
                    With only {count} events, one spike can shift the average. Other factors may explain
                    the changes.
                  </p>
                </>
              ) : (
                <p>
                  {count} {count === 1 ? 'event has' : 'events have'} a comparable dry spell. Averages
                  need at least {minimumPairs} events.
                </p>
              )}
              {result.weekCount !== undefined && result.horizon === 3 && (
                <p>
                  Only {result.weekCount} of the {result.candidates} qualifying dates had a full week of
                  follow-up with a dry comparison. The one-week estimate needs {minimumPairs}.
                </p>
              )}
            </div>
            {count > 0 && <EventList key={d.city + f.service + threshold} result={result} jump={jump} />}
            <Method result={result} station={station} />
          </>
        )}
      </div>
    </section>
  )
}

function DayComparison({ result, scenario }: { result: RainHistory; scenario?: string }) {
  const max = Math.max(1, ...result.series.flatMap(({ average: a }) => (a ? [a.wet, a.dry] : [])))
  return (
    <div className="lag-comparison">
      <div className="lag-columns lag-head" aria-hidden="true">
        <span>When</span>
        <span>Around rain</span>
        <span>Usual on dry days</span>
        <span>Avg. change</span>
        <span>More reports in</span>
        <span>Range of changes</span>
      </div>
      {result.series.map(
        ({ lag, average: a }) =>
          a && (
            <div key={lag} data-lag={lag} className="lag-day lag-columns">
              <strong>
                {labels[lag]}
                {scenario && <small className="lag-date">{dateLabel(iso(scenario, lag), true)}</small>}
              </strong>
              {[a.wet, a.dry].map((value, i) => (
                <span className="lag-value" key={i}>
                  <span className="lag-label">{i ? 'Usual on dry days' : 'Around rain'} </span>
                  <b>{fmt(value)}</b>
                  <span className="lag-track">
                    <i style={{ width: (value * 100) / max + '%' }} />
                  </span>
                </span>
              ))}
              <strong className="lag-diff">
                <span className="lag-label">Avg. change </span>
                {change(a.difference, true)}
              </strong>
              <span>
                <span className="lag-label">More reports in </span>
                {a.higher} of {result.pairs.length}
              </span>
              <span>
                <span className="lag-label">Range </span>
                {a.low === a.high ? change(a.low) : change(a.low) + ' to ' + change(a.high)}
              </span>
            </div>
          ),
      )}
    </div>
  )
}

function EventList({ result, jump }: { result: RainHistory; jump: Props['jump'] }) {
  return (
    <details className="lag-list">
      <summary>
        <CalendarDays size={16} />
        Explore {result.pairs.length} rain {result.pairs.length === 1 ? 'event' : 'events'} by date
        <ChevronDown size={16} />
      </summary>
      {result.pairs.map(({ wet, dry, precipitation }) => {
        const date = wet[0].date
        const weeks = offset(dry[0].date, date) / 7
        return (
          <details className="lag-event" key={date} data-date={date}>
            <summary>
              <strong>{fullDate(date)}</strong>
              <span>{precipitation.toFixed(2)} in</span>
              <span>
                Compared with {weeks} {weeks === 1 ? 'week' : 'weeks'} earlier
              </span>
              <ChevronDown size={16} />
            </summary>
            <div className="lag-map-grid lag-map-head" aria-hidden="true">
              <span>When</span>
              <span>Reports around this rain event</span>
              <span>Reports on a comparable dry day</span>
            </div>
            {result.series.map(({ lag }, i) => {
              const a = wet[i],
                b = dry[i]
              return (
                <button
                  key={lag}
                  data-lag={lag}
                  className="lag-map lag-map-grid"
                  aria-label={
                    labels[lag] +
                    ' · Map ' +
                    reports(a.n) +
                    ' on ' +
                    fullDate(a.date) +
                    ' vs. ' +
                    reports(b.n) +
                    ' on dry day ' +
                    fullDate(b.date)
                  }
                  onClick={() => jump(a.date, a.date, b.date)}
                >
                  <strong>{labels[lag]}</strong>
                  <span>
                    <span className="lag-label">Reports · </span>
                    {fullDate(a.date)}
                    <b>{reports(a.n)}</b>
                  </span>
                  <span>
                    <span className="lag-label">Dry day · </span>
                    {fullDate(b.date)}
                    <b>{reports(b.n)}</b>
                  </span>
                  <span>
                    <MapPin size={14} />
                    Map
                  </span>
                </button>
              )
            })}
          </details>
        )
      })}
    </details>
  )
}

function Method({ result, station }: { result: RainHistory; station: Station }) {
  const { excluded: x, horizon } = result
  return (
    <details className="lag-method">
      <summary>
        How we compare dates <ChevronDown size={15} />
      </summary>
      <p>
        We use daily precipitation at{' '}
        <a href={station.url} target="_blank" rel="noreferrer">
          {station.name}
        </a>
        . {station.cached && 'These are cached readings. '}One station may miss local rain. The readings
        can include snow. More rain can fall during follow-up.
      </p>
      <p>
        Each event begins after four days below the threshold. We find the nearest earlier dry spell on
        the same weekdays within {maxWeeks} weeks. The dry spell must have zero precipitation from the
        day before through day {horizon}. Even a trace disqualifies it. Both periods need complete data
        and must be free of observed federal holidays. We work from oldest to newest and never reuse
        dates.
      </p>
      <p>
        Change is the average difference in reports using unrounded counts. The range shows the smallest
        and largest differences we saw. Each event counts equally. These historical averages cannot
        predict a particular storm.
      </p>
      <p>
        Missing station days · {result.missing}. Of {result.candidates} days at or above the threshold,
        we excluded {x.incomplete} with incomplete records, {x.repeat + x.overlap} close to another
        event, {x.holiday} near a holiday and {x.unmatched} with no dry comparison.
      </p>
    </details>
  )
}
