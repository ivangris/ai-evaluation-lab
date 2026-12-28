import { useEffect, useState } from 'react'
import { ArrowUpRight, ChartNoAxesCombined } from 'lucide-react'
import { dateLabel, num, type City } from './data'
import { forecastRows, type ForecastRow } from './forecastHistory'
import { fmt } from './projections'
import './accuracy.css'

type Props = { city: City; service: string; jump: (day: string) => void }
const change = (n: number) => (n > 0 ? '+' : '') + fmt(n)

export function Accuracy({ city, service, jump }: Props) {
  const [lead, pick] = useState(1)
  const [source, save] = useState<{ city: City; service: string; rows?: ForecastRow[] }>()
  useEffect(() => {
    const controller = new AbortController()
    fetch('./context/predictions.json', { cache: 'no-cache', signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((json) => {
        if (!controller.signal.aborted) save({ city, service, rows: forecastRows(json, city, service) })
      })
      .catch(() => {
        if (!controller.signal.aborted) save({ city, service })
      })
    return () => controller.abort()
  }, [city, service])
  if (!source || source.city !== city || source.service !== service)
    return <p role="status">Checking saved forecasts…</p>
  const { rows } = source
  if (!rows?.length)
    return (
      <section className="panel accuracy">
        <p>
          {rows
            ? 'No forecasts saved for this service yet.'
            : 'Forecast history is temporarily unavailable.'}
        </p>
      </section>
    )
  const issued = rows[0]
  const recent = rows.filter((r) => r.lead === lead && r.version === issued.version)
  const done = recent
    .filter((r): r is ForecastRow & { actual: number } => r.actual !== null)
    .slice(0, 28)
  const waiting = recent.filter((r) => r.actual === null).at(-1)
  const miss =
    done.reduce((sum, r) => sum + Math.abs(r.actual - r.predicted), 0) / Math.max(done.length, 1)
  const bias = done.reduce((sum, r) => sum + r.actual - r.predicted, 0) / Math.max(done.length, 1)
  return (
    <section className="panel accuracy">
      <div className="accuracy-head">
        <div>
          <h2>
            <ChartNoAxesCombined size={18} /> Forecast vs. actual
          </h2>
          <p>
            {service || 'All services'} ·{' '}
            {done.length
              ? done.length + (done.length === 1 ? ' verified day' : ' verified days')
              : 'Waiting for completed days'}
          </p>
        </div>
        {!!done.length || rows.some((r) => r.actual !== null) ? (
          <select
            aria-label="Forecast horizon"
            value={lead}
            onChange={(e) => pick(Number(e.target.value))}
          >
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'day' : 'days'} ahead
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {done.length > 0 ? (
        <div className="score-body">
          <div className="score-summary">
            <span>
              <b>{fmt(miss)}</b> reports off per day on average
            </span>
            <span>
              {Math.abs(bias) < 0.05 ? (
                'No average over- or undercount'
              ) : (
                <>
                  Actual counts averaged{' '}
                  <b>
                    {fmt(Math.abs(bias))} {bias > 0 ? 'above' : 'below'}
                  </b>{' '}
                  forecast
                </>
              )}
            </span>
          </div>
          <details>
            <summary>Compare daily results</summary>
            <table>
              <thead>
                <tr>
                  <th>Report date</th>
                  <th>Forecast</th>
                  <th>Actual</th>
                  <th>Gap</th>
                </tr>
              </thead>
              <tbody>
                {done.map((r) => (
                  <tr key={r.date}>
                    <td>
                      <button onClick={() => jump(r.date)}>
                        {dateLabel(r.date, true)} <ArrowUpRight size={13} />
                      </button>
                    </td>
                    <td>{fmt(r.predicted)}</td>
                    <td>{num(r.actual)}</td>
                    <td>{change(r.actual - r.predicted)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              Gap = actual minus forecast. Average error uses absolute gaps for up to 28 dates, before
              rounding. Counts are fixed at the first complete daily refresh.
            </p>
          </details>
        </div>
      ) : null}
      {waiting && (
        <p className="next-score">
          Next check · <b>{fmt(waiting.predicted)} reports</b> expected for{' '}
          {dateLabel(waiting.date, true)}. Results appear automatically once that day’s reports are
          available.
        </p>
      )}
      <details>
        <summary>Saved estimates from {dateLabel(issued.issuedDay, true)}</summary>
        <p>
          Based on reports through {dateLabel(issued.through, true)}. Saved forecasts stay fixed when
          data changes.
        </p>
        <div className="saved-days">
          {rows
            .filter((r) => r.issued === issued.issued)
            .map((r) => (
              <div key={r.date}>
                {dateLabel(r.date)}
                <strong>{fmt(r.predicted)}</strong>
              </div>
            ))}
        </div>
      </details>
    </section>
  )
}
