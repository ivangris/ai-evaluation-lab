import { useMemo, useState } from 'react'
import { CalendarDays, ChevronRight, CloudRain, Wind, ArrowUpRight, CalendarRange } from 'lucide-react'
import { cities, iso, num, dateLabel, type Selection, type Summary } from './data'
import { daily, spanLabel, type Station } from './findings'
import { rainServices, isRainService, weatherLag } from './weatherLag.ts'
import { WeatherLag } from './WeatherLag.tsx'
import {
  fmt,
  localDate,
  latestWeather,
  nextWeek,
  occasions,
  seasonal,
  monthName,
  addMonths,
  specialDays,
  type Forecast,
  type Conditions,
} from './projections'
import { Accuracy } from './Accuracy'
import './outlook.css'
type Props = {
  s: Summary
  station?: Station
  forecast?: Forecast
  conditions?: Conditions
  jump: (start: string, end?: string, vs?: string) => void
  change: (view: Selection['outlook'], service?: string) => void
}
const dayName = (date: string) =>
  new Date(date).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
const amount = (day?: Forecast['days'][number]) => {
  const band = day?.precipIn
  return band
    ? (band.low === band.high ? band.low.toFixed(2) : band.low.toFixed(2) + '–' + band.high.toFixed(2)) +
        ' in'
    : '—'
}
const holidayCount = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n)

export function Outlook({ s, forecast, conditions, station, jump, change }: Props) {
  const { d, f } = s
  const today = localDate(d.city)
  const rows = useMemo(() => daily(d, { ...f, status: 'total' }), [d, f.group, f.service])
  const start = iso(today, 1)
  const rain = isRainService(d.city, f.service)
  const wx = latestWeather(forecast)
  const [index, choose] = useState(0)
  const [chosenDay, schedule] = useState('')
  const [threshold, setThreshold] = useState(0.1)
  const service = f.service || f.group || 'All services'
  const year = Number(today.slice(0, 4))
  const dates = [...occasions(year), ...occasions(year + 1)]
  const datesDisplay = (date: string) => dayName(date) + ' · ' + dateLabel(date, true)
  if (f.outlook === 'season') return <Seasonal {...{ s, conditions, rows, today, jump, change }} />
  if (f.outlook === 'rain' && rain) {
    const result = station && weatherLag(rows, station.observations, threshold, f.service)
    const peak = result?.series
      .filter((x) => x.average && x.average.difference > 0 && x.average.higher > result.pairs.length / 2)
      .sort(
        (a, b) => b.average!.higher - a.average!.higher || b.average!.difference - a.average!.difference,
      )[0]
    const likely = wx?.days.find(
      (day) => day.date >= start && day.precipIn && day.precipIn.low >= threshold,
    )
    const scenario = chosenDay || likely?.date || start
    const prediction = wx?.days.find((d) => d.date === scenario)
    return (
      <>
        <section className="panel rain-plan">
          <div className="rain-date">
            <span>
              <CloudRain size={18} />
              If it rains on
            </span>
            <input
              type="date"
              aria-label="Rain scenario date"
              value={scenario}
              min={today}
              max={iso(today, 366)}
              onChange={(e) => {
                if (e.target.validity.valid) schedule(e.target.value)
              }}
            />
          </div>
          {peak?.average && (
            <div className="rain-window">
              <strong>{signed(peak.average.difference)} reports on average</strong>
              <span>
                {peak.lag === 0 ? 'Same day' : peak.lag === 1 ? 'Next day' : peak.lag + ' days later'} ·{' '}
                {dateLabel(iso(scenario, peak.lag), true)} · higher in {peak.average.higher} of{' '}
                {result?.pairs.length} comparisons
              </span>
            </div>
          )}
          <p>
            {prediction?.precipIn ? (
              <>
                <a href={wx?.url} target="_blank" rel="noreferrer">
                  NWS forecast
                </a>{' '}
                for {dateLabel(scenario, true)} · {amount(prediction)}.{' '}
              </>
            ) : (
              'No daily precipitation amount available for this date. '
            )}
            Scenario only · assumes at least {threshold.toFixed(2)} in. Actual rain and demand may
            differ.
          </p>
        </section>
        <WeatherLag
          s={s}
          station={station}
          jump={jump}
          scenario={scenario}
          thresholdIn={threshold}
          onThreshold={setThreshold}
        />
      </>
    )
  }
  const week = nextWeek(rows, start)
  const idx = week?.projection[index]
  const high = Math.max(1, ...(week?.projection.map((p) => p.n) || []))
  const localEvents = dates.filter((e) => e.date >= start && e.date <= iso(start, 6))
  const projected = wx?.days.filter((d) => d.date >= start && d.date <= iso(start, 6)) || []
  const precip = rain ? projected.find((x) => (x.precipIn?.low || 0) >= 0.1) : undefined
  const options = rainServices[d.city].filter((n) => d.types.some((t) => t[0] === n))
  return (
    <>
      <section className="panel plan-week">
        <div className="panel-head">
          <div>
            <h2>Expected requests</h2>
            <p>
              {service} · {spanLabel({ start, end: iso(start, 6) })}
            </p>
          </div>
          {week && (
            <div className="week-sum">
              <strong>{num(Math.round(week.total))}</strong>7-day estimate
            </div>
          )}
        </div>
        {week && idx ? (
          <div className="week-content">
            <div className="week-bars">
              {week.projection.map((p, i) => {
                const event = localEvents.find((e) => e.date === p.date)
                const weather = projected.find((day) => day.date === p.date)
                return (
                  <button
                    key={p.date}
                    aria-label={datesDisplay(p.date) + ' · ' + fmt(p.n) + ' expected reports'}
                    aria-pressed={index === i}
                    onClick={() => choose(i)}
                  >
                    <b>{fmt(p.n)}</b>
                    <div className="week-track">
                      <i style={{ height: Math.max(2, (p.n / high) * 100) + '%' }} />
                    </div>
                    <strong>
                      {dayName(p.date)}
                      {event && <em title={event.name} />}
                    </strong>
                    <span>{dateLabel(p.date)}</span>
                    <small title="Peak hourly precipitation chance">
                      <CloudRain size={13} />
                      {weather?.precipChance != null ? weather.precipChance + '%' : '—'}
                    </small>
                    <small title="Peak sustained wind in mph">
                      <Wind size={13} />
                      {weather?.windMph != null ? weather.windMph + ' mph' : '—'}
                    </small>
                  </button>
                )
              })}
            </div>
            <div className="week-detail">
              <span>
                <CalendarDays size={16} />
                {datesDisplay(idx.date)}
              </span>
              <h3>{fmt(idx.n)} expected reports</h3>
              <p>
                The last eight matching weekdays ranged from <b>{num(idx.min)}</b> to{' '}
                <b>{num(idx.max)}</b> reports.
              </p>
              {projected.find((d) => d.date === idx.date)?.precipIn && (
                <p>
                  Precipitation · <b>{amount(projected.find((d) => d.date === idx.date))}</b>
                </p>
              )}
              <details>
                <summary>See the eight dates</summary>
                {idx.examples
                  .slice()
                  .reverse()
                  .map((p) => (
                    <button key={p.date} onClick={() => jump(p.date)}>
                      {dateLabel(p.date, true)}
                      <b>{num(p.n)}</b>
                      <ChevronRight size={13} />
                    </button>
                  ))}
              </details>
              <p className="error-read">
                Historical replay · average error of <b>{fmt(week.averageError)} reports</b> over{' '}
                {week.trials} past days.
              </p>
            </div>
          </div>
        ) : (
          <div className="plan-note">
            Too few recent reporting days for a weekly estimate. Try a broader service or explore the
            seasonal history.
          </div>
        )}
        <div className="week-foot">
          {localEvents.length > 0 && (
            <button onClick={() => change('season')}>
              <i />
              {localEvents.map((e) => e.name).join(' · ')} <ChevronRight size={14} /> See past holiday
              counts
            </button>
          )}
          <p>
            Weekday estimates are unadjusted for weather and holidays.{' '}
            {week && <span>Based on {spanLabel({ start: week.from, end: week.through })}. </span>}
          </p>
          {wx && projected.length ? (
            <p>
              <a href={wx.url} target="_blank" rel="noreferrer">
                National Weather Service <ArrowUpRight size={12} />
              </a>{' '}
              · Peak hourly precipitation chance and highest sustained wind (mph) near the city center.
              Issued{' '}
              {new Date(wx.issued).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                timeZone: cities[d.city].tz,
                timeZoneName: 'short',
              })}
              . A dash means unavailable. {wx.cached ? 'Cached forecast. ' : ''}Amount ranges reflect
              six-hour forecasts crossing midnight.
            </p>
          ) : (
            <p>No current National Weather Service forecast is available for these dates.</p>
          )}
          {week && (
            <details>
              <summary>How accurate is this estimate?</summary>
              <p>
                For each of the last eight weeks, we used the previous eight occurrences of each weekday
                available at the same reporting delay. The mean absolute error was{' '}
                {fmt(week.averageError)} reports per day. A single daily average without weekday
                differences missed by {fmt(week.flatError)}. The observed range describes earlier dates
                and can be exceeded.
              </p>
            </details>
          )}
        </div>
      </section>
      {(!f.group || f.service) && <Accuracy city={d.city} service={f.service} jump={jump} />}
      {rain && (
        <section className="panel plan-shortcut">
          <CloudRain />
          <div>
            <h3>
              {precip ? 'Rain in the forecast · ' + dateLabel(precip.date, true) : 'What if it rains?'}
            </h3>
            <p>
              {precip ? 'At least 0.10 in is forecast near the city center. ' : ''}Compare reports on the
              same day and in the days that followed.
            </p>
          </div>
          <button onClick={() => change('rain')}>
            See rain scenarios <ChevronRight size={15} />
          </button>
        </section>
      )}
      {!f.service && !f.group && !!options.length && (
        <div className="panel plan-shortcut">
          <CloudRain />
          <div>
            <h3>Explore a rain scenario</h3>
            <p>Choose a service to see how demand changed after precipitation.</p>
          </div>
          <select
            aria-label="Rain scenario service"
            value=""
            onChange={(e) => change('rain', e.target.value)}
          >
            <option value="" disabled>
              Select a service
            </option>
            {options.map((name) => (
              <option value={name} key={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  )
}

function Seasonal({
  s,
  rows,
  today,
  conditions,
  jump,
  change,
}: Pick<Props, 's' | 'conditions' | 'jump' | 'change'> & {
  rows: ReturnType<typeof daily>
  today: string
}) {
  const months = seasonal(rows, today)
  const upcoming = specialDays(rows, today).filter((e) => e.past.length > 0)
  const [holiday, chooseHoliday] = useState('')
  const event = upcoming.find((e) => e.name === holiday) || upcoming[0]
  const typical = event?.usual ?? 0
  const count = event?.observed ?? 0
  const scale = Math.max(1, typical, count)
  const [click, select] = useState<number | null>(null)
  const peak = Math.max(0, ...months.map((m) => m.expected || 0))
  const picked =
    months[
      click ??
        Math.max(
          0,
          months.findIndex((m) => m.expected === peak),
        )
    ]
  const weather =
    conditions?.seasons.filter(
      (q) => q.issued <= today && iso(q.issued, 45) >= today && addMonths(q.start, 3) > today,
    ) || []
  const noise = s.d.types.find((t) => /^Noise Complaint$|^Noise$|^Loud Music/i.test(t[0]))?.[0]
  return (
    <>
      {event && (
        <section className="panel holiday-plan">
          <div className="panel-head">
            <div>
              <h2>Holiday comparison</h2>
              <p>
                {s.f.service || s.f.group || 'All services'} · Next on {dateLabel(event.date, true)}
              </p>
            </div>
            <label className="holiday-pick">
              Holiday
              <select
                value={event.name}
                aria-label="Holiday"
                onChange={(e) => chooseHoliday(e.target.value)}
              >
                {upcoming.map((e) => (
                  <option key={e.name} value={e.name}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="event-feature">
            <div className="event-result">
              <h3>
                {count === typical
                  ? 'Same average'
                  : holidayCount(Math.abs(count - typical)) +
                    (count > typical ? ' more' : ' fewer') +
                    ' reports'}
              </h3>
              <p className="event-context">
                {event.name} vs. prior matching weekdays ·{' '}
                {event.past.length === 1 ? 'One past holiday' : event.past.length + ' past holidays'}
              </p>
            </div>
            <div className="event-bars">
              {[
                [event.name, count],
                ['Usual weekday', typical],
              ].map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <div>
                    <i style={{ width: (Number(value) / scale) * 100 + '%' }} />
                  </div>
                  <b>{holidayCount(Number(value))}</b>
                </div>
              ))}
            </div>
          </div>
          <div className="past-events">
            {event.past
              .slice()
              .reverse()
              .map((p) => (
                <div key={p.date}>
                  <span>
                    <b>
                      {dayName(p.date)} · {dateLabel(p.date, true)}
                    </b>{' '}
                    · {num(p.n)} reports vs. {holidayCount(p.baseline)} usual
                  </span>
                  <button onClick={() => jump(p.date, p.date, p.dates[0])}>
                    Map vs. {dateLabel(p.dates[0], true)} <ArrowUpRight size={14} />
                  </button>
                </div>
              ))}
          </div>
          <div className="event-bottom">
            <details className="event-more" key={event.name}>
              <summary>How the dates compare</summary>
              <p>
                Each holiday is compared with the average of four earlier non-holiday dates on the same
                day of the week. Maps use the closest of those dates. A difference alone cannot establish
                a cause.
              </p>
              {event.past.map((p) => (
                <p key={p.date}>
                  {dateLabel(p.date, true)} · {p.dates.map((x) => dateLabel(x, true)).join(' · ')}
                </p>
              ))}
            </details>
            {noise && s.f.service !== noise && (
              <button
                className="small"
                onClick={() => {
                  change('season', noise)
                }}
              >
                Explore noise complaints <ChevronRight size={15} />
              </button>
            )}
          </div>
        </section>
      )}
      <section className="panel month-plan">
        <div className="panel-head">
          <div>
            <h2>Seasonal demand</h2>
            <p>If past monthly patterns repeat · {s.f.service || s.f.group || 'All services'}</p>
          </div>
          <CalendarRange size={20} />
        </div>
        <div className="outlook-bars">
          {months.map((m, i) => (
            <button
              key={m.start}
              onClick={() => select(i)}
              aria-pressed={m === picked}
              aria-label={
                monthName(m.start) +
                ' · ' +
                (m.expected == null ? 'No history' : fmt(m.expected) + ' estimated reports')
              }
            >
              <div>
                <i
                  style={{
                    height:
                      m.expected == null ? '0%' : Math.max(2, (m.expected / (peak || 1)) * 100) + '%',
                  }}
                />
                {m.expected == null && <small>—</small>}
              </div>
              {monthName(m.start, false)}
            </button>
          ))}
        </div>
        <div className="month-info">
          <div>
            <b>{monthName(picked.start)}</b> ·{' '}
            {picked.expected == null
              ? 'No complete prior month'
              : num(Math.round(picked.expected)) + ' estimated reports'}
          </div>
          <div>
            {picked.examples.map((e) => (
              <button key={e.start} onClick={() => jump(e.start, e.end)}>
                {monthName(e.start)} · {num(e.n)} recorded <ArrowUpRight size={13} />
              </button>
            ))}
          </div>
        </div>
        <p className="plan-note">
          Estimates use daily averages from the same month in earlier years. Only complete months count.
          Most have one or two years of data.
        </p>
        {(!s.f.service || isRainService(s.d.city, s.f.service)) && !!weather.length && (
          <details className="season-outlooks">
            <summary>NOAA seasonal precipitation outlook</summary>
            <div>
              {weather.map((q) => (
                <a
                  key={q.start}
                  href={
                    'https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/cpc_sea_precip_outlk/MapServer/' +
                    q.layer
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  <span>
                    {monthName(q.start, false)} – {monthName(addMonths(q.start, 2))}
                  </span>
                  <b>
                    {q.category}
                    <ArrowUpRight size={12} />
                  </b>
                </a>
              ))}
            </div>
            <p>
              <a
                href="https://www.cpc.ncep.noaa.gov/products/predictions/long_range/seasonal_info.php"
                target="_blank"
                rel="noreferrer"
              >
                NOAA Climate Prediction Center
              </a>{' '}
              · Issued {dateLabel(weather[0].issued, true)}. Each outlook covers three months near the
              city center. Equal chances means no category is favored. These outlooks do not change the
              request estimates.
            </p>
          </details>
        )}
      </section>
    </>
  )
}
