import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CircleHelp,
  Crosshair,
  Focus,
  Grid2X2,
  Scale,
  Target,
  Users,
  X,
  Lightbulb,
  GitCompareArrows,
  Info,
} from 'lucide-react'
import {
  type Row,
  type Result,
  type Cell,
  type Method,
  type Split,
  cellNames,
  cellExplanations,
  fmt,
  pct,
  ready,
  allRoutine,
  casesFor,
  validation,
} from './data'
import { evaluate } from './metrics.mjs'
import Threshold from './Threshold'
export type LocalComparison = { model: string; baseline: Row[]; llm: Row[] }

const definitions = [
  {
    key: 'accuracy',
    name: 'Accuracy',
    Icon: Target,
    formula: '(TP + TN) ÷ all cases',
    help: 'How often was the routing decision correct?',
  },
  {
    key: 'precision',
    name: 'Precision',
    Icon: Crosshair,
    formula: 'TP ÷ (TP + FP)',
    help: 'Of the requests flagged, how many deserved urgent review?',
  },
  {
    key: 'recall',
    name: 'Recall',
    Icon: Focus,
    formula: 'TP ÷ (TP + FN)',
    help: 'Of all urgent requests, how many reached the review queue?',
  },
  {
    key: 'f1',
    name: 'F1 score',
    Icon: Scale,
    formula: '2TP ÷ (2TP + FP + FN)',
    help: 'The harmonic mean of precision and recall. It gives both error counts equal weight.',
  },
  {
    key: 'workload',
    name: 'Review workload',
    Icon: Users,
    formula: '(TP + FP) ÷ all cases',
    help: 'The share sent for human review. Each flag creates one review.',
  },
] as const

function Cards({ m, n }: { m: Result; n: number }) {
  const [open, setOpen] = useState('')
  const flagged = m.tp + m.fp
  const notes = [
    `${fmt(m.tp + m.tn)} of ${fmt(n)} correct`,
    flagged ? `${m.tp} of ${fmt(flagged)} flags correct` : 'No positive predictions',
    `${m.tp} of ${m.tp + m.fn} urgent caught`,
    'Precision–recall balance',
    `${fmt(flagged)} of ${fmt(n)} flagged`,
  ]
  return (
    <div className="metrics" aria-live="polite">
      {definitions.map(({ key, name, Icon, formula, help }, i) => (
        <div className={'panel metric ' + key} key={key}>
          <div className="metric-title">
            <span>
              <Icon size={18} />
            </span>
            {name}
            <button
              aria-label={'Explain ' + name}
              aria-expanded={open === key}
              onClick={() => setOpen(open === key ? '' : key)}
              onBlur={() => setOpen('')}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen('')
              }}
            >
              {open === key ? <X size={15} /> : <CircleHelp size={15} />}
            </button>
          </div>
          <div className="value">{pct(m[key])}</div>
          <p>{notes[i]}</p>
          {open === key && (
            <div className="metric-pop" role="status">
              <b>{formula}</b>
              {help} {m[key] === null && 'Undefined because the denominator is zero.'}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function Matrix({ m, inspect }: { m: Result; inspect: (cell: Cell) => void }) {
  const cell = (key: Cell) => (
    <button className={'cell ' + key} onClick={() => inspect(key)} title={cellExplanations[key]}>
      <ArrowUpRight size={16} />
      <b>{fmt(m[key])}</b>
      <span>{m[key] === 1 ? cellNames[key].slice(0, -1) : cellNames[key]}</span>
    </button>
  )
  return (
    <section className="panel matrix">
      <div className="section-head">
        <h2>
          <Grid2X2 />
          Confusion matrix
        </h2>
      </div>
      <p className="muted">Select a cell to inspect its cases.</p>
      <div className="matrix-grid">
        <span />
        <div className="pred-axis">Predicted</div>
        <span />
        <span>Urgent</span>
        <span>Routine</span>
        <div className="actual-axis">Actual</div>
        <span>Urgent</span>
        {cell('tp')}
        {cell('fn')}
        <span>Routine</span>
        {cell('fp')}
        {cell('tn')}
      </div>
    </section>
  )
}

function Comparison({
  split,
  method,
  threshold,
  review,
  simulate,
  local,
}: {
  split: Split
  method: Method
  threshold: number
  review?: () => void
  simulate?: () => void
  local?: LocalComparison
}) {
  const simulation = split === 'fixture'
  const data: [string, Result][] = simulation
    ? [
        ['All routine', allRoutine],
        ['Validation at 50', validation],
      ]
    : [
        ['Keyword baseline', evaluate(local?.baseline ?? casesFor(split, 'baseline'), 50)],
        [
          (local?.model ?? 'Gemma 3 4B') + ' at ' + threshold,
          evaluate(local?.llm ?? casesFor(split, 'llm'), threshold),
        ],
      ]
  return (
    <section className="panel comparison">
      <div className="section-head">
        <h2>
          <GitCompareArrows />
          {simulation ? 'The accuracy trap' : 'Approach comparison'}
        </h2>
        <span className="tag">
          {simulation ? 'Worked example' : local ? 'Local run' : 'Recorded results'}
        </span>
      </div>
      <p>
        {local
          ? 'Each method saw the same request texts. Scores are compared with your approved labels. The keyword rule stays fixed.'
          : simulation
            ? 'With only 50 urgent requests in 1,000, routing everything as routine earns 95% accuracy and misses every urgent case. At the original cutoff of 50, the simulation gains just one percentage point in accuracy while catching 40 of those 50.'
            : 'Both methods use exactly the same synthetic requests and reference labels. The keyword rule stays fixed.'}
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{simulation ? 'Simulation' : 'Method'}</th>
              {definitions.map((d) => (
                <th key={d.key}>{d.key === 'workload' ? 'Workload' : d.name}</th>
              ))}
              <th>False positives</th>
              <th>Misses</th>
            </tr>
          </thead>
          <tbody>
            {data.map(([name, m], i) => (
              <tr key={name} className={i === Number(simulation || method === 'llm') ? 'selected' : ''}>
                <th>{name}</th>
                {definitions.map((d) => (
                  <td data-label={d.key === 'workload' ? 'Workload' : d.name} key={d.key}>
                    {pct(m[d.key])}
                  </td>
                ))}
                <td data-label="False positives">{m.fp}</td>
                <td data-label="Misses">{m.fn}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        — means the denominator is zero.{' '}
        {simulation ? 'This table stays at the exercise values as you adjust the slider.' : ''}
      </small>
      {!simulation && simulate && (
        <div className="pending">
          <Lightbulb size={19} />
          <span>
            <b>Can 95% accuracy hide every urgent case?</b> Try a simulation with 50 urgent cases in
            1,000.
          </span>
          <button className="text-action" onClick={simulate}>
            Explore simulation <ArrowRight size={15} />
          </button>
        </div>
      )}
      {simulation && !ready && review && (
        <div className="pending">
          <Info size={19} />
          <span>
            <b>Municipal comparison pending.</b> The keyword and local Gemma runs await reference label
            approval.
          </span>
          <button className="text-action" onClick={review}>
            Review labels <ArrowRight size={15} />
          </button>
        </div>
      )}
    </section>
  )
}

export function Readout({
  m,
  n,
  simulation,
  heldOut,
  local,
}: {
  m: Result
  n: number
  simulation: boolean
  heldOut: boolean
  local?: boolean
}) {
  return (
    <div className="readout">
      <Lightbulb size={22} />
      <div>
        <h3>Deployment decision · Keep human oversight</h3>
        <p>
          {simulation
            ? 'In this simulation'
            : heldOut
              ? 'On the held-out set'
              : 'On the development set'}
          , {fmt(m.tp + m.fp)} of {fmt(n)} requests go to a reviewer, including {m.fp} false{' '}
          {m.fp === 1 ? 'alarm' : 'alarms'}. The rule misses{' '}
          <strong>
            {m.fn} of {m.fn + m.tp} urgent requests
          </strong>
          .{' '}
          {simulation
            ? 'These illustrative scores cannot establish real model performance.'
            : local
              ? 'Check whether the sample represents the real queue and whether each kind of error is acceptable.'
              : heldOut
                ? 'Each of the four urgent test requests accounts for 25 percentage points of recall.'
                : 'A small synthetic sample cannot establish an acceptable real-world miss rate.'}{' '}
          Keep existing review safeguards until representative testing shows that both the miss rate and
          the queue are manageable.
        </p>
      </div>
    </div>
  )
}

type Props = {
  split: Split
  method: Method
  rows: Row[]
  threshold: number
  devThreshold: number
  onChange: (t: number) => void
  inspect: (cell: Cell) => void
  explore: () => void
  review?: () => void
  simulate?: () => void
  local?: LocalComparison
}

export default function Dashboard({
  split,
  method,
  rows,
  threshold,
  devThreshold,
  onChange,
  inspect,
  explore,
  review,
  simulate,
  local,
}: Props) {
  const m = evaluate(rows, threshold)
  return (
    <>
      <Cards m={m} n={rows.length} />
      <div className="analyses">
        <Matrix m={m} inspect={inspect} />
        <Threshold
          {...{ rows, threshold, onChange, explore }}
          locked={
            split === 'fixture'
              ? null
              : method === 'baseline'
                ? 'baseline'
                : split === 'test'
                  ? 'test'
                  : null
          }
        />
      </div>
      <Readout
        m={m}
        n={rows.length}
        simulation={split === 'fixture'}
        heldOut={split === 'test'}
        local={!!local}
      />
      <Comparison
        split={split}
        method={method}
        threshold={split === 'dev' ? devThreshold : 50}
        review={review}
        simulate={simulate}
        local={local}
      />
    </>
  )
}
