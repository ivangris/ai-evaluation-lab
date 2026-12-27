import { Equity } from './Equity.tsx'
import { Timing } from './Timing'
import { useState } from 'react'
import { ArrowUpRight, ChevronRight, MapPin, Navigation, TrendingUp } from 'lucide-react'
import { RequestMap } from './Map'
import { Trends } from './Charts'
import { num, pct, type Selection } from './data'
import { change, spanLabel, context, fullDate } from './findings'
import { numbers, type AreaReport, type Boundaries } from './areas'

type Props = {
  data: AreaReport
  boundaries: Boundaries
  f: Selection
  update: (f: Selection) => void
  mode: string
  setMode: (m: string) => void
}
export function Districts({ data, boundaries, f, update, mode, setMode }: Props) {
  const {
    selected,
    local,
    rest,
    counts,
    services,
    opposed,
    distinctive,
    compare,
    prior,
    recent,
    available,
  } = data
  const [all, expand] = useState(false)
  const [clusters, toggle] = useState(false)
  const [sort, rank] = useState('volume')
  const choose = (id: number) => {
    update({ ...f, district: id })
    expand(false)
  }
  const pick = (name: string) => {
    update({ ...f, district: selected, service: name === f.service ? '' : name })
    expand(false)
  }
  const total = local.total.total + rest.total.total
  const dateLine = available ? spanLabel(recent) + ' vs. ' + spanLabel(prior) : ''
  const rows =
    sort === 'volume'
      ? services
      : services
          .slice()
          .sort((x, y) => (sort === 'change' ? y.a.now - y.a.was - (x.a.now - x.a.was) : y.gap - x.gap))
  const peak = context(local).peak
  const key = opposed || distinctive
  return (
    <div className="stack districts">
      <div className="panels area-pair">
        <div className="district-main">
          <div className="area-tabs">
            <div className="seg">
              <button aria-pressed={!clusters} onClick={() => toggle(false)}>
                Districts
              </button>
              <button aria-pressed={clusters} onClick={() => toggle(true)}>
                Local requests
              </button>
            </div>
            <a
              className="district-source"
              href={
                '?' +
                new URLSearchParams({
                  city: 'elpaso',
                  zone: String(selected),
                  ...(f.service ? { service: f.service } : {}),
                  ...(f.group ? { group: f.group } : {}),
                  ...(f.status === 'total' ? {} : { status: f.status }),
                }) +
                '#hotspots'
              }
            >
              District hotspots <ArrowUpRight size={13} />
            </a>
            <a href={boundaries.url} className="district-source" target="_blank" rel="noreferrer">
              City boundaries <ArrowUpRight size={13} />
            </a>
          </div>
          <RequestMap
            summary={local}
            mode={mode}
            setMode={setMode}
            areas={clusters ? undefined : { boundaries, selected, counts, choose }}
            hotspot={clusters}
          />
          <div className="district-strip">
            {numbers.map((id) => (
              <button
                key={id}
                aria-label={'Select District ' + id}
                aria-pressed={selected === id}
                onClick={() => choose(id)}
              >
                D{id}
                <b>{num(counts[id])}</b>
              </button>
            ))}
          </div>
        </div>
        <section className="panel district-card">
          <div className="area-heading">
            <span>
              <Navigation size={15} /> El Paso City Council
            </span>
            <h2>District {selected}</h2>
          </div>
          <div className="area-metrics">
            {[local, rest].map((s, i) => {
              const trend = compare[i]
              const now = trend.current?.total.total || 0,
                before = trend.previous?.total.total || 0
              return (
                <div key={s.d.area}>
                  <span>{i ? 'Other 7 districts' : 'District ' + selected}</span>
                  <strong>{num(s.total.total)}</strong>
                  <small>{pct(s.total.total, total)} of assigned reports</small>
                  {available && (
                    <b>
                      {change(now, before)}{' '}
                      <span>
                        {num(before)} → {num(now)}
                      </span>
                    </b>
                  )}
                </div>
              )
            })}
          </div>
          {available && (
            <p className="area-caption">
              {!data.days || data.days <= 60 ? 'Change' : 'Recent change'} · {dateLine}
            </p>
          )}
          {key ? (
            <button
              className="local-fact"
              onClick={() => {
                if (key.name !== f.service) pick(key.name)
                toggle(true)
              }}
            >
              <span>
                <TrendingUp size={15} />
                {opposed ? 'Moving in opposite directions' : 'Higher local share'}
                <ChevronRight size={16} />
              </span>
              <strong>{key.name}</strong>
              {opposed ? (
                <p>
                  District {selected} {change(key.a.now, key.a.was)} ({num(key.a.was)} → {num(key.a.now)}
                  ) · Other districts {change(key.b.now, key.b.was)} ({num(key.b.was)} → {num(key.b.now)}
                  )
                </p>
              ) : (
                <p>
                  {pct(key.here, compare[0].all)} of local requests vs. {pct(key.there, compare[1].all)}{' '}
                  elsewhere.
                </p>
              )}
            </button>
          ) : (
            <p className="brief">
              {local.total.total
                ? 'No service stands out for this selection.'
                : 'No matching requests in this district.'}
            </p>
          )}
          {peak.n > 0 && (
            <button
              className="local-peak"
              onClick={() => {
                update({
                  ...f,
                  district: selected,
                  focus: { start: peak.date, end: peak.date },
                  vs: undefined,
                })
                toggle(true)
              }}
            >
              <MapPin size={15} />
              Peak · {fullDate(peak.date)}
              <b>{num(peak.n)}</b>
              <ChevronRight size={14} />
            </button>
          )}
          <p className="area-caption">
            {num(total)} of {num(total + counts[0])} assigned · {num(counts[0])} outside or uncertain
            locations excluded from both sides.
          </p>
        </section>
      </div>
      <Equity
        data={data}
        choose={(id) => {
          toggle(false)
          choose(id)
        }}
      />
      <div className="panels area-pair">
        <section className="panel area-services">
          <div className="panel-head">
            <h2>Local services</h2>
            <select
              aria-label="Rank local services"
              className="small"
              value={sort}
              onChange={(e) => rank(e.target.value)}
            >
              <option value="volume">Most reported</option>
              {available && <option value="change">Biggest rise</option>}
              <option value="gap">Higher local share</option>
            </select>
          </div>
          <div className="area-list">
            <div className="area-line">
              <span>Service</span>
              <span>District {selected}</span>
              <span>Other 7</span>
            </div>
            {rows.slice(0, all ? undefined : 6).map((row) => (
              <button
                className="area-line"
                key={row.name}
                onClick={() => {
                  pick(row.name)
                  window.scrollTo(0, 0)
                }}
                aria-pressed={row.name === f.service}
              >
                <span>{row.name}</span>
                {[row.here, row.there].map((value, i) => {
                  const k = i ? row.b : row.a
                  return (
                    <span key={i}>
                      <b>{num(value)}</b>
                      <small>
                        {sort === 'change' && available
                          ? change(k.now, k.was)
                          : pct(value, compare[i].all)}
                      </small>
                    </span>
                  )
                })}
              </button>
            ))}
            {services.length > 6 && (
              <button className="link" onClick={() => expand(!all)}>
                {all ? 'Show fewer' : 'View all ' + services.length + ' services'}
              </button>
            )}
            <p className="area-caption">
              {sort === 'change' && available
                ? 'Change in reports · ' + dateLine
                : 'Shares use all services in each area for the selected status. They describe the mix of requests in each area.'}
            </p>
          </div>
        </section>
        <Trends
          key={local.f.start + '-' + local.f.end}
          r={{ current: local, prior: rest }}
          second={rest}
          inspect={(start, end) => {
            update({ ...f, district: selected, focus: { start, end }, vs: undefined })
            toggle(true)
            window.scrollTo(0, 0)
          }}
          areas
        />
      </div>
      <Timing
        s={local}
        drill={(start, end) => {
          update({ ...f, district: selected, status: 'open', focus: { start, end }, vs: undefined })
          toggle(true)
          window.scrollTo(0, 0)
        }}
      />
    </div>
  )
}
