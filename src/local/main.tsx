import { useEffect, useRef, useState, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Play,
  Pause,
  FileUp,
  Database,
  FlaskConical,
  Download,
  Check,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
  ListChecks,
  Cpu,
  ArrowLeft,
  ExternalLink,
} from 'lucide-react'
import Dashboard from '../Dashboard'
import { Guidelines, Inspector } from '../Cases'
import { type Method, type Cell, type Row, download, exportCsv, references } from '../data'
import { joinCases } from '../metrics.mjs'
import { readRequests, labelSheet, snapshot } from './import.mjs'
import sample from '../../examples/municipal/requests.csv?raw'
import logo from '../../public/flask.svg'
import '../styles.css'
import '../extras.css'
import './lab.css'

type Item = { id: string; text: string; split: string; urgent: boolean | null; rationale: string }
type Model = { name: string; digest: string }
type Run = ReturnType<typeof snapshot>
type Scored = { id: string; score: number; baseline: number }
const repo = 'https://github.com/ivangris/ai-evaluation-lab'
const site = 'https://ivangris.github.io/ai-evaluation-lab/'
const pageSize = 8
const top = () => window.scrollTo(0, 0)

function Step({
  number,
  title,
  children,
}: {
  number: number
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="panel page step">
      <h2>
        <span className="step-number">{number}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

function Import({ load }: { load: (items: Item[], source: string) => void }) {
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  async function read(file: File) {
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Use a UTF-8 CSV of at most 10 MB.')
      const rows = readRequests(
        new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
      )
      load(rows, file.name)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to read the file.')
    }
  }
  return (
    <Step number={1} title="Choose a dataset">
      <p>Evaluate one decision. Which requests should go to a human immediately?</p>
      <div className="choices">
        <button className="source-card" onClick={() => input.current?.click()}>
          <FileUp />
          <b>Import CSV</b>
          <span>Use your own de-identified requests and optional labels.</span>
          <strong>
            Select a file <ArrowRight size={16} />
          </strong>
        </button>
        <input
          ref={input}
          hidden
          type="file"
          accept=".csv,text/csv"
          aria-label="Import CSV"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void read(f)
          }}
        />
        <button
          className="source-card"
          onClick={() => load(references, 'Alder Bay · Synthetic requests')}
        >
          <FlaskConical />
          <b>Alder Bay</b>
          <span>30 synthetic requests with proposed labels for a first run.</span>
          <strong>
            Review examples <ArrowRight size={16} />
          </strong>
        </button>
        <button
          className="source-card"
          onClick={() => load(readRequests(sample), 'DC 311 · Category exercise')}
        >
          <Database />
          <b>DC 311 categories</b>
          <span>Label 24 real service categories. No individual reports or city labels.</span>
          <strong>
            Start labeling <ArrowRight size={16} />
          </strong>
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="file-spec">
        <div>
          <h3>CSV format</h3>
          <p>
            Use unique IDs and texts. Assign each request to <code>dev</code> or <code>test</code>.
            Include both sets. Mark urgent as <code>1</code>, routine as <code>0</code>, or leave the
            label blank for review. Reasons are optional.
          </p>
        </div>
        <div>
          <pre>
            {
              'id,text,split,urgent,rationale\nA1,Permit copy needed,dev,0,Paperwork\nA2,Open hole in road,test,,'
            }
          </pre>
          <button
            className="text-action"
            onClick={() => download(labelSheet(references), 'alder-bay-template.csv', 'text/csv')}
          >
            <Download size={15} />
            Download example CSV
          </button>
        </div>
      </div>
      <small>
        Use only data you have permission to process. Keep related incidents in one split. The app
        supports up to 10,000 rows and 10 MB.
      </small>
    </Step>
  )
}

function Review({
  items,
  source,
  update,
  reset,
  finish,
}: {
  items: Item[]
  source: string
  update: (rows: Item[]) => void
  reset: () => void
  finish: (run: Run) => void
}) {
  const [page, setPage] = useState(0)
  const [models, setModels] = useState<Model[]>([])
  const [version, setVersion] = useState('')
  const [selected, setSelected] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [approved, setApproved] = useState('')
  const [loading, setLoading] = useState(false)
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(0)
  const scores = useRef<Scored[]>([])
  const pause = useRef(false)
  const locked = !!approved
  const pages = Math.ceil(items.length / pageSize)
  const missing = items.filter((r) => r.urgent === null).length
  const dev = items.filter((r) => r.split === 'dev').length
  const model = models.find((m) => m.name === selected)
  const move = (n: number) => {
    setPage(n)
    document.getElementById('review-list')?.scrollIntoView({ block: 'start' })
  }
  function edit(index: number, changes: Partial<Item>) {
    setAccepted(false)
    update(items.map((r, i) => (i === index ? { ...r, ...changes } : r)))
  }
  async function discover() {
    setLoading(true)
    setAccepted(false)
    setMessage('')
    setModels([])
    setSelected('')
    try {
      const response = await fetch('/api/models')
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setModels(data.models)
      setVersion(data.version)
      if (!data.models.length)
        setMessage('No compatible local chat model found. Install one with Ollama, then refresh.')
      setSelected(
        data.models.find((m: Model) => m.name === 'gemma3:4b')?.name ?? data.models[0]?.name ?? '',
      )
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not load Ollama models.')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void discover()
  }, [])
  async function run() {
    if (!model || missing || !accepted || running) return
    const approvedAt = approved || new Date().toISOString()
    setApproved(approvedAt)
    setError('')
    setRunning(true)
    pause.current = false
    try {
      for (const row of items.slice(scores.current.length)) {
        if (pause.current) return
        const response = await fetch('/api/score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: model.name, digest: model.digest, text: row.text }),
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error)
        if (
          !Number.isInteger(data.score) ||
          data.score < 0 ||
          data.score > 100 ||
          ![0, 100].includes(data.baseline)
        )
          throw new Error('Invalid result. No score was assigned.')
        scores.current.push({ id: row.id, score: data.score, baseline: data.baseline })
        setDone(scores.current.length)
      }
      finish(snapshot(items, scores.current, model, version, approvedAt))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Scoring failed. Check Ollama and resume.')
    } finally {
      setRunning(false)
    }
  }
  return (
    <>
      <Step number={2} title="Review reference labels">
        <div className="lab-flex">
          <h3>{source}</h3>
          <button disabled={running} className="text-action" onClick={reset}>
            <ArrowLeft size={16} />
            Change dataset
          </button>
        </div>
        <p>
          {dev} development · {items.length - dev} held out · <b>{missing} unlabeled</b>
        </p>
        {source.startsWith('DC 311 ·') && (
          <p className="note">
            These are service categories from DC 311. Some lack enough context to determine urgency.
            Discuss what information is missing. A run here measures agreement with your own category
            judgments only.
          </p>
        )}
        <Guidelines />
        <div id="review-list">
          {items.slice(page * pageSize, page * pageSize + pageSize).map((item, offset) => {
            const index = page * pageSize + offset
            return (
              <article className="review-row" key={item.id}>
                <div>
                  <b>{item.id}</b>
                  <small>{item.split === 'dev' ? 'Development' : 'Held out'}</small>
                </div>
                <div>
                  <h4>{item.text}</h4>
                  <input
                    aria-label={'Reason ' + item.id}
                    placeholder="Optional reason for this label"
                    value={item.rationale}
                    disabled={locked}
                    maxLength={4000}
                    onChange={(e) => edit(index, { rationale: e.target.value })}
                  />
                </div>
                <select
                  aria-label={'Label ' + item.id}
                  disabled={locked}
                  value={item.urgent === null ? '' : Number(item.urgent)}
                  onChange={(e) =>
                    edit(index, { urgent: e.target.value === '' ? null : e.target.value === '1' })
                  }
                >
                  <option value="">Unlabeled</option>
                  <option value="0">Routine</option>
                  <option value="1">Urgent</option>
                </select>
              </article>
            )
          })}
        </div>
        <div className="lab-flex">
          <button
            className="text-action"
            onClick={() => download(labelSheet(items), 'reviewed-labels.csv', 'text/csv')}
          >
            <Download size={16} />
            Save labels CSV
          </button>
          {missing > 0 && (
            <button
              className="text-action"
              onClick={() => move(Math.floor(items.findIndex((s) => s.urgent === null) / pageSize))}
            >
              First unlabeled
            </button>
          )}
          <div className="pager">
            <button className="secondary" disabled={!page} onClick={() => move(page - 1)}>
              Previous
            </button>
            {page + 1} / {pages}
            <button className="secondary" disabled={page === pages - 1} onClick={() => move(page + 1)}>
              Next
            </button>
          </div>
        </div>
      </Step>
      <Step number={3} title="Choose a local model">
        <p>
          Ollama scores one request at a time. Both methods receive only the text. The decision threshold
          is fixed at 50 for held-out evaluation.
        </p>
        <div className="model-controls">
          <Cpu size={20} />
          <select
            aria-label="Ollama model"
            disabled={locked || loading || !models.length}
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value)
              setAccepted(false)
            }}
          >
            {!models.length && (
              <option value="">{loading ? 'Looking for models…' : 'No model available'}</option>
            )}
            {models.map((m) => (
              <option key={m.name}>{m.name}</option>
            ))}
          </select>
          <button className="secondary" disabled={locked || loading} onClick={discover}>
            <RefreshCw size={15} />
            Refresh
          </button>
          {model && (
            <small>
              Ollama {version} · {model.digest.slice(0, 12)}
            </small>
          )}
        </div>
        {message && (
          <p className="error" role="alert">
            {message} Try <code>ollama pull gemma3:4b</code> in a terminal.
          </p>
        )}
        <label className="approval">
          <input
            type="checkbox"
            checked={accepted}
            disabled={locked || !!missing || !model}
            onChange={(e) => setAccepted(e.target.checked)}
          />
          I reviewed the labels and approve this split and model for a local run.
        </label>
        <div className="lab-flex">
          {running ? (
            <button
              className="secondary"
              onClick={() => {
                pause.current = true
              }}
            >
              <Pause size={16} />
              Pause after this case
            </button>
          ) : (
            <button className="primary" disabled={!model || !!missing || !accepted} onClick={run}>
              <Play size={16} />
              {locked ? 'Resume evaluation' : 'Run evaluation'}
            </button>
          )}
          {locked && !running && (
            <button
              className="text-action"
              onClick={() => {
                scores.current = []
                setDone(0)
                setApproved('')
                setAccepted(false)
                setError('')
              }}
            >
              Discard partial run
            </button>
          )}
          <span role="status">
            {locked
              ? (running ? 'Scoring' : 'Paused') + ' · ' + done + ' of ' + items.length
              : missing
                ? 'Label every row before running.'
                : 'Labels and model lock when scoring begins.'}
          </span>
        </div>
        {locked && <progress max={items.length} value={done} />}
        {error && (
          <p className="error" role="alert">
            {error} Validated rows remain in this tab. Resume or discard the partial run to start over.
          </p>
        )}
      </Step>
    </>
  )
}

function Results({ run, source, reset }: { run: Run; source: string; reset: () => void }) {
  const [split, setSplit] = useState<'dev' | 'test'>('dev')
  const [method, setMethod] = useState<Method>('llm')
  const [devThreshold, setDevThreshold] = useState(50)
  const [cell, setCell] = useState<Cell | null>(null)
  const threshold = split === 'test' || method === 'baseline' ? 50 : devThreshold
  const local = useMemo(() => {
    const bySplit = (index: number): Row[] =>
      joinCases(run.requests, run.labels, run.runs[index].predictions).filter(
        (r: { split: string }) => r.split === split,
      )
    return { model: run.model.name, baseline: bySplit(0), llm: bySplit(1) }
  }, [run, split])
  const rows = local[method]
  const filename = 'local-' + method + '-' + split + '-at-' + threshold
  return (
    <>
      <div className="panel result-head">
        <div>
          <h2>
            <Check />
            Run complete
          </h2>
          <p>
            {source} · {run.model.name} · {run.model.digest.slice(0, 12)}
          </p>
        </div>
        <div className="lab-actions">
          <button
            className="secondary"
            onClick={() =>
              download(JSON.stringify(run, null, 2), 'evaluation.local.json', 'application/json')
            }
          >
            <Download size={16} />
            Save full run
          </button>
          <button className="secondary" onClick={() => exportCsv(rows, threshold, filename)}>
            <Download size={16} />
            Current CSV
          </button>
          <button className="primary" onClick={reset}>
            New dataset
          </button>
        </div>
      </div>
      <div className="toolbar">
        <select
          value={split}
          aria-label="Evaluation set"
          onChange={(e) => setSplit(e.target.value as 'dev' | 'test')}
        >
          <option value="dev">Development set</option>
          <option value="test">Held-out evaluation</option>
        </select>
        <div className="methods">
          {(['llm', 'baseline'] as const).map((m) => (
            <button key={m} aria-pressed={m === method} onClick={() => setMethod(m)}>
              {m === 'llm' ? local.model : 'Keyword baseline'}
            </button>
          ))}
        </div>
        <span>
          {rows.length} requests · {rows.filter((r) => r.urgent).length} urgent
        </span>
      </div>
      {!rows.some((r) => r.urgent) && (
        <div className="note">
          There are no urgent reference cases in this split. Recall is undefined.
        </div>
      )}
      <Dashboard
        {...{ local, split, method, rows, threshold, devThreshold }}
        inspect={setCell}
        onChange={setDevThreshold}
        explore={() => {
          setMethod('llm')
          setSplit('dev')
        }}
      />
      {cell && (
        <Inspector
          local
          rows={rows}
          threshold={threshold}
          source={filename}
          cell={cell}
          close={() => setCell(null)}
        />
      )}
      <div className="note">
        The full run contains request text, approved labels, model identity and both sets of predictions.
        Its metrics use the original cutoff of 50. Save it privately before closing this tab.
      </div>
    </>
  )
}

function App() {
  const [rows, setRows] = useState<Item[]>([])
  const [source, setSource] = useState('')
  const [run, setRun] = useState<Run | null>(null)
  function reset() {
    if (!window.confirm('Clear this session? Only files you already downloaded will remain.')) return
    setRun(null)
    setRows([])
    setSource('')
    top()
  }
  return (
    <div className="lab">
      <header>
        <div className="wrap navbar">
          <div className="brand">
            <img src={logo} width={35} alt="" />
            AI Evaluation Lab
          </div>
          <a className="text-action" target="_blank" rel="noreferrer" href={repo + '#local-tutorial'}>
            Setup guide <ExternalLink size={15} />
          </a>
        </div>
      </header>
      <div className="hero">
        <div className="wrap">
          <div className="hero-text">
            <div className="hero-kicker">
              <ShieldCheck size={17} /> LOCAL WORKSPACE
            </div>
            <h1>{run ? 'Your evaluation' : 'Evaluate your own requests'}</h1>
            <p>
              {run
                ? 'Compare the keyword rule with your local model.'
                : 'Your data stays on this computer. Save your work before leaving this tab.'}
            </p>
          </div>
        </div>
      </div>
      <main className="wrap">
        {run ? (
          <Results {...{ run, source, reset }} />
        ) : rows.length ? (
          <Review
            items={rows}
            source={source}
            update={setRows}
            reset={reset}
            finish={(result) => {
              setRun(result)
              top()
            }}
          />
        ) : (
          <Import
            load={(items, name) => {
              setRows(items)
              setSource(name)
              top()
            }}
          />
        )}
      </main>
      <footer className="wrap">
        <span>
          <ListChecks size={16} />
          Local session · No autosave
        </span>
        <a href={repo + '/tree/main/examples/municipal'} target="_blank" rel="noreferrer">
          DC 311 · Office of Unified Communications · Adapted under CC BY 4.0
        </a>
        <a className="text-action" href={site} target="_blank" rel="noreferrer">
          Public benchmark <ExternalLink size={14} />
        </a>
      </footer>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
