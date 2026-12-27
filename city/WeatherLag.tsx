import { useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, CloudRain, MapPin } from 'lucide-react'
import { dateLabel, iso, num, type City, type Summary } from './data'
import { daily, spanLabel, type Station } from './findings'
import { lags, maxWeeks, minimumPairs, thresholds, weatherLag } from './weatherLag.ts'
import './weatherLag.css'

const services: Record<City, string[]> = {
  elpaso: ['Pothole', 'Traffic Signal', 'Overgrown Grass/Weeds/Trash'],
  houston: ['Drainage', 'Flooding', 'Pothole'],
  austin: ['TPW - Pothole Repair', 'WPD - Storm Drain Services', 'WPD - Flooding Current'],
  dc: ['Pothole', 'Emergency - Flooding', 'DC Water - Customer Flooding'],
  sf: ['Street Defect', 'Sewer'],
}
const labels = ['Day before', 'Wet day', '1 day later', '2 days later', '3 days later']
const fmt = (x: number) =>
  x.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

type Props = {
  s: Summary
  station?: Station
  jump: (start: string, end?: string, vs?: string) => void
  service?: (name: string) => void
}

export function WeatherLag({ s, station, jump, service }: Props) {
  const { d, f } = s
  const [threshold, setThreshold] = useState(thresholds[0])
  const [index, select] = useState(lags.indexOf(2))
  const [showAll, expand] = useState(false)
  const days = useMemo(() => daily(d, f), [d, f.service, f.group, f.status])
  const result = useMemo(
    () => (station ? weatherLag(days, station.observations, threshold) : null),
    [days, station, threshold],
  )
  const scope = [f.service || f.group || 'All services', f.status === 'total' ? '' : f.status + ' only']
    .filter(Boolean)
    .join(' · ')
  if (!result || !station)
    return (
      <section className="panel lag-panel" id="weather-lag">
        <div className="panel-head">
          <h2>Weather sensitivity</h2>
        </div>
        <p className="lag-empty">Station observations unavailable.</p>
      </section>
    )
  const { pairs, series, excluded } = result
  const count = pairs.length
  const selected = series[index].average
  const max = Math.max(1, ...series.flatMap((p) => (p.average ? [p.average.wet, p.average.dry] : [])))
  const history = spanLabel({ start: d.start, end: iso(d.start, d.days.length - 1) })
  const ranked = pairs
    .slice()
    .sort(
      (a, b) => b.wet[index].n - a.wet[index].n || b.wet[index].date.localeCompare(a.wet[index].date),
    )
  return (
    <section className="panel lag-panel" id="weather-lag" aria-label="Weather sensitivity">
      <div className="panel-head">
        <div>
          <h2>
            <CloudRain size={19} />
            Weather sensitivity
          </h2>
          <p className="sub-note">
            {scope} · Full history · {history}
          </p>
        </div>
        <label className="lag-threshold">
          Daily precipitation
          <select
            aria-label="Minimum daily precipitation"
            className="small"
            value={threshold}
            onChange={(e) => {
              setThreshold(Number(e.target.value))
              expand(false)
            }}
          >
            {thresholds.map((t) => (
              <option key={t} value={t}>
                {t.toFixed(2)} in or more
              </option>
            ))}
          </select>
        </label>
      </div>
      {service && (
        <div className="lag-services">
          {['', ...services[d.city].filter((name) => d.types.some(([label]) => label === name))].map(
            (name) => (
              <button
                key={name}
                aria-label={'Weather sensitivity for ' + (name || 'all services')}
                aria-pressed={f.service === name && !f.group}
                onClick={() => service(name)}
              >
                {name || 'All services'}
              </button>
            ),
          )}
        </div>
      )}
      <div className="lag-content">
        <div>
          <div className="lag-caption">
            <h3>Reports per day</h3>
            <span>
              {num(count)} matched {count === 1 ? 'pair' : 'pairs'}
            </span>
          </div>
          {selected ? (
            <div className="lag-legend">
              <span>Wet periods</span>
              <span>Dry comparisons</span>
            </div>
          ) : (
            <p className="lag-empty">
              At least {minimumPairs} matched pairs are needed for daily averages.
            </p>
          )}
          {count > 0 && (
            <div className="lag-chart" role="group" aria-label="Days relative to precipitation">
              {series.map(({ lag, average }, i) => (
                <button
                  key={lag}
                  className="lag-bar"
                  aria-pressed={i === index}
                  aria-label={
                    labels[i] +
                    (average ? ' · ' + fmt(average.wet) + ' wet vs. ' + fmt(average.dry) + ' dry' : '')
                  }
                  onClick={() => {
                    select(i)
                    expand(false)
                  }}
                >
                  <span>{labels[i]}</span>
                  {average && (
                    <>
                      {[average.wet, average.dry].map((v, k) => (
                        <span className="lag-track" key={k}>
                          <span>
                            <i style={{ width: (100 * v) / max + '%' }} />
                          </span>
                          <b>{fmt(v)}</b>
                        </span>
                      ))}
                    </>
                  )}
                  <ChevronRight size={14} />
                </button>
              ))}
            </div>
          )}
          {selected && (
            <p className="lag-summary" aria-live="polite">
              <b>{labels[index]}</b> · {selected.higher} of {count} wet periods had more reports. Median
              difference{' '}
              <b>
                {selected.median > 0 ? '+' : ''}
                {num(selected.median)}
              </b>{' '}
              {Math.abs(selected.median) === 1 ? 'report' : 'reports'}.
            </p>
          )}
        </div>
        <div className="lag-events">
          <div className="lag-caption">
            <h3>
              <MapPin size={15} />
              Map comparisons
            </h3>
            <span>{labels[index]}</span>
          </div>
          {count === 0 ? (
            <p className="lag-empty">No dry comparison met all conditions at this threshold.</p>
          ) : (
            <>
              <div className="lag-rows lag-head">
                <span>Wet day</span>
                <span>Report date</span>
                <span>Dry match</span>
              </div>
              {ranked.slice(0, showAll ? undefined : 4).map(({ wet, dry, precipitation }) => {
                const a = wet[index],
                  b = dry[index]
                return (
                  <button
                    key={wet[1].date}
                    className="lag-rows lag-event"
                    aria-label={
                      'Map ' +
                      num(a.n) +
                      ' reports on ' +
                      dateLabel(a.date, true) +
                      ' versus ' +
                      num(b.n) +
                      ' on ' +
                      dateLabel(b.date, true) +
                      ' · ' +
                      precipitation.toFixed(2) +
                      ' inches on ' +
                      dateLabel(wet[1].date, true)
                    }
                    onClick={() => jump(a.date, a.date, b.date)}
                  >
                    <span>
                      {dateLabel(wet[1].date, true)}
                      <b>{precipitation.toFixed(2)} in</b>
                    </span>
                    <span>
                      {dateLabel(a.date, true)}
                      <b>{num(a.n)}</b>
                    </span>
                    <span>
                      {dateLabel(b.date, true)}
                      <b>{num(b.n)}</b>
                    </span>
                    <ArrowUpRight size={15} />
                  </button>
                )
              })}
              {count > 4 && (
                <button className="lag-more" aria-expanded={showAll} onClick={() => expand(!showAll)}>
                  {showAll ? 'Show fewer dates' : 'All ' + count + ' comparisons'}
                  <ChevronDown size={14} />
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <div className="lag-notes">
        <p className="sub-note">
          <a href={station.url} target="_blank" rel="noreferrer">
            {station.name}
          </a>{' '}
          · {station.cached ? 'Cached observations. ' : ''}One station represents the city. Timing alone
          cannot establish a cause.
        </p>
        <details>
          <summary>
            How dates were matched · {count} of {result.candidates} qualifying days
          </summary>
          <p>
            Each wet day follows four days below the threshold. From one day before to three days after,
            we compare report counts with the nearest earlier dry period starting on the same weekday
            within {maxWeeks} weeks. Dry periods require five observed zeros following three days below
            the threshold. A trace is below the threshold but does not count as zero.
          </p>
          <p>
            Periods never overlap. Matching runs from oldest to newest, excluding observed federal
            holidays. Each pair has equal weight. The median uses the differences within pairs. More
            precipitation can fall during follow-up.
          </p>
          <p>
            {result.missing} missing station days. Excluded threshold days · {excluded.incomplete}{' '}
            incomplete windows · {excluded.repeat} recent threshold crossings · {excluded.holiday}{' '}
            holiday windows · {excluded.unmatched} without an eligible dry match.
          </p>
        </details>
      </div>
    </section>
  )
}
