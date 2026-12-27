import { useMemo, useState, type PointerEvent } from 'react'
import { LockKeyhole, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { type Row, pct } from './data'
import { evaluate } from './metrics.mjs'

type Props = {
  rows: Row[]
  threshold: number
  onChange: (n: number) => void
  locked: 'test' | 'baseline' | null
  explore: () => void
}

export default function Threshold({ rows, threshold, onChange, locked, explore }: Props) {
  const series = useMemo(
    () => (locked ? [] : Array.from({ length: 101 }, (_, t) => evaluate(rows, t))),
    [rows, locked],
  )
  const [hover, setHover] = useState<number | null>(null)
  function point(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    return Math.min(100, Math.max(0, Math.round((100 * (e.clientX - box.left)) / box.width)))
  }
  const x = hover ?? threshold
  const metrics = locked ? evaluate(rows, threshold) : series[x]
  return (
    <section className="panel threshold">
      <div className="section-head">
        <h2>
          <SlidersHorizontal />
          Escalation threshold
        </h2>
        {locked ? (
          <span className="tag">
            <LockKeyhole size={14} />
            Fixed at 50
          </span>
        ) : (
          <button className="text-action" onClick={() => onChange(50)}>
            <RotateCcw size={14} /> Reset
          </button>
        )}
      </div>
      {locked ? (
        <>
          <p className="muted">
            {locked === 'test'
              ? 'The operating point was set before evaluation.'
              : 'The keyword rule makes a binary decision.'}
          </p>
          <div className="lock-message">
            <LockKeyhole size={26} />
            <h3>{locked === 'test' ? 'Protect the held-out result' : 'Keyword match or no match'}</h3>
            <p>
              {locked === 'test'
                ? 'Choosing the best cutoff here would fit these test cases. Explore the trade-off on the development set.'
                : 'Any matching word triggers review. A score of 100 means a match and 0 means no match.'}
            </p>
            <button className="primary" onClick={explore}>
              Explore development scores
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="slider-row">
            <label htmlFor="threshold">
              Send scores of <strong>{threshold}</strong> or higher to human review.
            </label>
            <output htmlFor="threshold">{threshold}</output>
          </div>
          <input
            id="threshold"
            aria-label="Escalation threshold"
            type="range"
            min="0"
            max="100"
            step="1"
            value={threshold}
            onChange={(e) => onChange(Number(e.target.value))}
            style={{
              background: `linear-gradient(90deg,var(--purple) ${threshold}%, #e5e5f3 ${threshold}%)`,
            }}
          />
          <div className="range-labels">
            <span>0</span>
            <span>100</span>
          </div>
          <div className="legend">
            <span>
              <i />
              Precision <b>{pct(metrics.precision)}</b>
            </span>
            <span>
              <i />
              Recall <b>{pct(metrics.recall)}</b>
            </span>
          </div>
          <div className="plot">
            {[0, 25, 50, 75, 100].map((v) => (
              <div key={v} className="gridline" style={{ bottom: v + '%' }}>
                <span>{v}%</span>
              </div>
            ))}
            <svg
              viewBox="0 0 500 125"
              preserveAspectRatio="none"
              role="img"
              aria-label="Precision and recall across all thresholds. Select a point or use the slider to inspect."
              onPointerMove={(e) => setHover(point(e))}
              onPointerLeave={() => setHover(null)}
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                onChange(Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * 100))
              }}
            >
              {(['precision', 'recall'] as const).map((key, i) => {
                let draw = false
                const line = series
                  .map((m, t) => {
                    const y = m[key]
                    if (y === null) {
                      draw = false
                      return ''
                    }
                    const move = draw ? 'L' : 'M'
                    draw = true
                    return move + 5 * t + ' ' + ((1 - y) * 125).toFixed(2)
                  })
                  .join(' ')
                return (
                  <path
                    key={key}
                    d={line}
                    fill="none"
                    stroke={i ? 'var(--teal)' : 'var(--purple)'}
                    strokeWidth="2.7"
                    strokeDasharray={i && rows.length < 100 ? '6 3' : undefined}
                    vectorEffect="non-scaling-stroke"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )
              })}
            </svg>
            <div className="marker" style={{ left: x + '%' }}>
              {hover !== null && <span className="hover-tip">{hover}</span>}
              {metrics.precision !== null && <i style={{ bottom: metrics.precision * 100 + '%' }} />}
              {metrics.recall !== null && (
                <i className="recall-dot" style={{ bottom: metrics.recall * 100 + '%' }} />
              )}
            </div>
            {[0, 20, 40, 60, 80, 100].map((t) => (
              <span key={t} className="tick" style={{ left: t + '%' }}>
                {t}
              </span>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
