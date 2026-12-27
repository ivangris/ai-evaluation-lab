import { useState } from 'react'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { num } from './data'
import { type AreaReport } from './areas'
import { census, districtRates, type Measure } from './equity'
import './equity.css'

const labels = {
  total: 'Reports',
  open: 'Open reports',
  closed: 'Closed reports',
  other: 'Other statuses',
}
const format = (v: number | null, closed: boolean) => {
  if (v === null) return '—'
  const number =
    v > 0 && v < 0.05
      ? '<0.1'
      : v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return number + (closed ? '%' : '')
}
export function Equity({ data, choose }: { data: AreaReport; choose: (id: number) => void }) {
  const [measure, setMeasure] = useState<Measure>('demand')
  const closed = measure === 'closed'
  const { rows, local, other, max, gap } = districtRates(data, measure)
  const status = data.citywide.f.status
  const unit = closed ? 'Closed share' : labels[status] + ' per 10,000 residents'
  const angle = gap === null || Math.abs(gap) < 0.05 ? null : gap > 0 ? 'higher' : 'lower'
  const openMap = (id: number) => {
    choose(id)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  return (
    <section className="panel equity" aria-label="District service comparison">
      <div className="panel-head">
        <h2>District comparison</h2>
        <div className="seg">
          <button type="button" aria-pressed={!closed} onClick={() => setMeasure('demand')}>
            Per 10,000
          </button>
          <button type="button" aria-pressed={closed} onClick={() => setMeasure('closed')}>
            Closed share
          </button>
        </div>
      </div>
      <div className="eq-body">
        <div className="eq-summary" aria-live="polite">
          <span>{unit}</span>
          <span>
            District {local.id} <b>{format(local.value, closed)}</b>
          </span>
          <span>
            Other 7 <b>{format(other, closed)}</b>
          </span>
          {angle && gap !== null && (
            <span className="eq-note">
              {format(Math.abs(gap), false)} {closed ? 'pp' : 'per 10k'} {angle}
            </span>
          )}
        </div>
        <div className="eq-bars">
          {rows.map((row) => (
            <button
              type="button"
              className="eq-item"
              key={row.id}
              aria-label={
                'Show District ' +
                row.id +
                ' on map · ' +
                unit +
                ' · ' +
                (row.value === null ? 'No reports' : format(row.value, closed))
              }
              aria-pressed={row.id === local.id}
              onClick={() => openMap(row.id)}
            >
              <span>D{row.id}</span>
              <i>
                <em style={{ width: max ? (100 * (row.value ?? 0)) / max + '%' : '0%' }} />
              </i>
              <strong>{format(row.value, closed)}</strong>
              <span>
                {num(row.count)} / {num(row.base)}
              </span>
              <ChevronRight size={13} />
            </button>
          ))}
        </div>
        <div className="eq-foot">
          {closed ? (
            <p>
              Completed / all reports in the selected services and dates, across all statuses. Newer
              requests have had less time to close. A dash means no reports.
            </p>
          ) : (
            <p>
              {labels[status]} / estimated residents. Repeat reports, access to 311 and population shifts
              can affect comparisons.
            </p>
          )}
          {!closed && (
            <details>
              <summary>2020 population estimates</summary>
              <p>
                Each{' '}
                <a href={census.source} target="_blank" rel="noreferrer">
                  2020 Census block <ArrowUpRight size={12} />
                </a>{' '}
                contributes its full population to the council district containing its internal point.
                Blocks can cross boundaries. The eight estimates total{' '}
                {num(rows.reduce((n, r) => n + r.base, 0))}, 70 fewer residents than the 2020 city count.
                City comparisons use separate 2025 estimates.
              </p>
            </details>
          )}
        </div>
      </div>
    </section>
  )
}
