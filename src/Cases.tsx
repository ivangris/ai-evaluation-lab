import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Search, X, BookOpenCheck } from 'lucide-react'
import {
  type Cell,
  type Row,
  type Split,
  cellExplanations,
  cellNames,
  fmt,
  label,
  ready,
  references,
  exportCsv,
  download,
} from './data'
import { outcome } from './metrics.mjs'

export function Inspector({
  rows,
  threshold,
  cell,
  close,
  source,
  local,
}: {
  rows: Row[]
  threshold: number
  cell: Cell
  close: () => void
  source: string
  local?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState(0)
  const matching = rows.filter((r) => outcome(r, threshold) === cell)
  const pages = Math.ceil(matching.length / 8)
  const simulated = !rows[0]?.text
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="cell-heading"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="drawer-body">
        <div className="section-head">
          <span className="eyebrow">
            {simulated ? 'Simulated results' : local ? 'Local run' : 'Recorded outputs'} · Cutoff{' '}
            {threshold}
          </span>
          <button className="icon-btn" aria-label="Close cases" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <h2 id="cell-heading">
          {cellNames[cell]} <span className="count">{fmt(matching.length)}</span>
        </h2>
        <p>{cellExplanations[cell]}</p>
        {simulated && (
          <p className="note">
            These are numerical exercise rows. The 30 synthetic municipal requests are separate.
          </p>
        )}
        <div className="inspector-list">
          {matching.slice(page * 8, page * 8 + 8).map((row) => (
            <article key={row.id}>
              <div className="row-top">
                <b>{row.id}</b>
                <span>
                  Score <strong>{row.score}</strong>
                </span>
              </div>
              {row.text && <h4>{row.text}</h4>}
              <div className="pair">
                <span>
                  Reference <b>{label(row.urgent)}</b>
                </span>
                <span>
                  Predicted <b>{label(row.score >= threshold)}</b>
                </span>
              </div>
              {row.rationale && <p>{row.rationale}</p>}
            </article>
          ))}
          {!matching.length && <p>No cases at this operating point.</p>}
        </div>
        {pages > 1 && (
          <div className="pager">
            <button
              className="icon-btn"
              aria-label="Previous cases"
              disabled={!page}
              onClick={() => {
                setPage(page - 1)
                dialog.current!.scrollTop = 0
              }}
            >
              <ChevronLeft size={18} />
            </button>
            {page + 1} / {pages}
            <button
              className="icon-btn"
              aria-label="Next cases"
              disabled={page === pages - 1}
              onClick={() => {
                setPage(page + 1)
                dialog.current!.scrollTop = 0
              }}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
        <button
          className="secondary"
          disabled={!matching.length}
          onClick={() => exportCsv(matching, threshold, source + '-' + cell)}
        >
          <Download size={16} />
          Export these cases
        </button>
      </div>
    </dialog>
  )
}

export function Guidelines() {
  return (
    <details className="policy">
      <summary>
        <BookOpenCheck size={19} />
        Reference labeling guide
      </summary>
      <p>
        <b>Urgent · Immediate human review.</b> Credible active or imminent danger to people, blocked
        emergency access, an uncontrolled release or flooding, or an ongoing essential service outage
        affecting a facility or multiple households. A credible unresolved hazard counts even without
        injury.
      </p>
      <p>
        <b>Routine · Standard service queue.</b> Maintenance, administrative requests, nuisance reports,
        resolved events, hypothetical risks and reports lacking evidence of the qualifying conditions.
      </p>
      <p>
        Use only the text. Respect negation and completed repairs. An active hazard overrides other
        issues. Tone, deadlines and the word “urgent” alone carry no weight. Flag ambiguous cases for
        discussion before freezing labels.
      </p>
    </details>
  )
}

export function Cases() {
  const [split, setSplit] = useState<Split | 'all'>('all')
  const [kind, setKind] = useState('All labels')
  const [search, setSearch] = useState('')
  const filtered = references.filter(
    (r) =>
      (split === 'all' || r.split === split) &&
      (kind === 'All labels' || kind === label(r.urgent)) &&
      (r.id + ' ' + r.text).toLowerCase().includes(search.trim().toLowerCase()),
  )
  return (
    <section className="panel page cases">
      <div className="section-head">
        <h2>Reference labels</h2>
        <button
          className="secondary"
          onClick={() =>
            download(
              JSON.stringify(references, null, 2),
              'synthetic-reference-review.json',
              'application/json',
            )
          }
        >
          <Download size={16} />
          Review data
        </button>
      </div>
      <p>
        30 synthetic requests from fictional Alder Bay.{' '}
        {ready
          ? 'The labels were reviewed before scoring.'
          : 'These proposed labels await human approval before either classifier runs.'}{' '}
        Predictions are hidden here to keep review independent.
      </p>
      <Guidelines />
      <div className="filters">
        <label className="search">
          <Search size={17} />
          <input
            placeholder="Search by ID or request"
            aria-label="Search cases"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter split"
          value={split}
          onChange={(e) => setSplit(e.target.value as Split)}
        >
          <option value="all">Both sets</option>
          <option value="dev">Development</option>
          <option value="test">Held out</option>
        </select>
        <select
          aria-label="Filter reference label"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {['All labels', 'Urgent', 'Routine'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      <p className="muted">{filtered.length} of 30 requests</p>
      {filtered.map((r) => (
        <article className="reference" key={r.id}>
          <div className="case-id">
            <b>{r.id}</b>
            <small>{r.split === 'dev' ? 'Development' : 'Held out'}</small>
          </div>
          <div>
            <h4>{r.text}</h4>
            <p>{r.rationale}</p>
          </div>
          <span className={'tag ' + (r.urgent ? 'urgent' : 'routine')}>{label(r.urgent)}</span>
        </article>
      ))}
      {!filtered.length && <p>No matching requests. Try another ID or filter.</p>}
    </section>
  )
}
