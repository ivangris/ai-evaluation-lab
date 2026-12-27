import { useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Building2,
  Database,
  Download,
  FileText,
  Github,
  Laptop,
  RotateCcw,
  Users,
} from 'lucide-react'
import grouped from '../output/municipal.json'
import exercise from '../examples/municipal/requests.csv?raw'
import aggregate from '../examples/municipal/priorities.csv?raw'
import { fmt, download } from './data'
export const repo = 'https://github.com/ivangris/ai-evaluation-lab'
const site = 'https://ivangris.github.io/ai-evaluation-lab'
export const guide = site + '/guides/AI-Evaluation-Lab-Guide.pdf'
const categories = [...new Set(grouped.map((row) => row.category))].sort()
const priorities = ['Emergency', 'Urgent', 'High', 'Medium', 'Standard', '']
const defaultCodes = priorities.slice(0, 2)
const pct3 = (n: number, d: number) =>
  ((100 * n) / d).toLocaleString('en-US', { maximumFractionDigits: 3 }) + '%'

export function CityData() {
  const [category, setCategory] = useState('')
  const [selected, setSelected] = useState(defaultCodes)
  const [minutes, setMinutes] = useState(6)
  const counts = priorities.map((name) =>
    grouped.reduce(
      (sum, r) => sum + ((!category || category === r.category) && r.priority === name ? r.count : 0),
      0,
    ),
  )
  const total = counts.reduce((a, b) => a + b, 0)
  const workload = counts.reduce((a, b, i) => a + (selected.includes(priorities[i]) ? b : 0), 0)
  return (
    <>
      <section className="panel page city">
        <div className="section-head">
          <h2>
            <Building2 />
            What would your review queue look like?
          </h2>
          <span className="tag">2025 · Public records</span>
        </div>
        <p>
          The city recorded 440,600 rows across 124 service categories. Choose a category and the
          priority codes you would send to reviewers. The counts come from DC 311. The routing rule and
          time per review are hypothetical.
        </p>
        <div className="city-grid">
          <div>
            <label className="city-label">
              Service category
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">All service categories</option>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <div className="city-row city-columns">
              <span>Review these codes</span>
              <span>Source rows</span>
              <span>Share</span>
            </div>
            {priorities.map((p, i) => (
              <label className="city-row" key={p}>
                <span>
                  <input
                    type="checkbox"
                    checked={selected.includes(p)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked ? [...selected, p] : selected.filter((code) => code !== p),
                      )
                    }
                  />
                  {p || 'Missing'}
                </span>
                <b>{fmt(counts[i])}</b>
                <span>{pct3(counts[i], total)}</span>
              </label>
            ))}
          </div>
          <div className="queue">
            <h3>
              <Users size={19} />
              Illustrative workload
            </h3>
            <div aria-live="polite">
              <strong>{fmt(workload)}</strong> <span>of {fmt(total)} records</span>
              <div className="queue-bar">
                <div style={{ width: pct3(workload, total) }} />
              </div>
              <b>{pct3(workload, total)} sent to review</b>
            </div>
            <label>
              Time per review <b>{minutes} min</b>
            </label>
            <input
              type="range"
              min="1"
              max="30"
              aria-label="Minutes per review"
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              style={{
                background: `linear-gradient(90deg,var(--purple) ${((minutes - 1) * 100) / 29}%, #dfdfee 0)`,
              }}
            />
            <p>
              <b>
                {((workload * minutes) / 60).toLocaleString('en-US', { maximumFractionDigits: 2 })} staff
                hours
              </b>{' '}
              over this snapshot. This estimate assumes one review per selected row.
            </p>
            <button
              className="text-action"
              onClick={() => {
                setCategory('')
                setMinutes(6)
                setSelected(defaultCodes)
              }}
            >
              <RotateCcw size={14} />
              Reset assumptions
            </button>
          </div>
        </div>
      </section>
      <section className="panel page city">
        <h2>
          <Database />
          Can we use a city priority as the answer?
        </h2>
        <p>
          52 categories have more than one assigned priority. Try{' '}
          <button
            className="text-action"
            onClick={() => {
              setCategory('Traffic Signal Issue')
              setSelected(defaultCodes)
              window.scrollTo(0, 0)
            }}
          >
            Traffic Signal Issue <ArrowRight size={14} />
          </button>{' '}
          to see how five different codes appear under a single description. The category alone cannot
          tell you what was happening at the intersection.
        </p>
        <p>
          Administrative priority and a need for immediate human review are different decisions. Without
          independently reviewed incident labels, we can estimate a queue but cannot calculate model
          accuracy here.
        </p>
        <div className="resources-actions">
          <button
            className="secondary"
            onClick={() => download(aggregate, 'priorities.csv', 'text/csv')}
          >
            <Download size={15} />
            Grouped counts
          </button>
          <button className="secondary" onClick={() => download(exercise, 'requests.csv', 'text/csv')}>
            <FileText size={15} />
            24 categories to label
          </button>
          <a className="text-action" href="#local">
            Try local annotation <ArrowRight size={15} />
          </a>
        </div>
        <div className="source-line">
          Source © District of Columbia Office of Unified Communications,{' '}
          <a href="https://catalog.data.gov/dataset/311-city-service-requests-in-2025">
            311 City Service Requests in 2025
          </a>
          . Grouped and sampled under{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. The full layer includes
          Test and Sample SR entries. Counts describe records, not verified incidents.{' '}
          <a href={repo + '/tree/main/examples/municipal'}>Source notes and SQL exercise</a>
        </div>
      </section>
    </>
  )
}

export function LocalGuide() {
  return (
    <section className="panel page method setup">
      <h2>
        <Laptop />
        From recorded scores to your own evaluation
      </h2>
      <p>
        This public dashboard replays recorded results. Download the project to review your own data and
        run a local model. No cloud key or account is required for local evaluation.
      </p>
      <div className="resources-actions">
        <a className="primary" href={repo + '/archive/refs/heads/main.zip'}>
          <Download size={16} />
          Download ZIP
        </a>
        <a className="secondary" href={repo}>
          <Github size={16} />
          View source
        </a>
        <a className="secondary" href={guide}>
          <BookOpen size={16} />
          Learning guide
        </a>
      </div>
      <h3>1. Install the tools</h3>
      <p>
        Install <a href="https://nodejs.org/en/download">Node.js</a> (22.12+ or 24 LTS) and{' '}
        <a href="https://ollama.com/download">Ollama</a>. Open Ollama, then run these commands in a
        terminal. Skip the pull if you already have a compatible local chat model.
      </p>
      <pre>{'ollama pull gemma3:4b\nollama list'}</pre>
      <h3>2. Launch the local workspace</h3>
      <p>
        Extract the ZIP and open a terminal in the folder containing <code>package.json</code>. Install
        dependencies once, then start the lab.
      </p>
      <pre>{'npm ci\nnpm run lab'}</pre>
      <p>
        Open the address printed by the terminal. Keep it running while you work. The local service
        contacts Ollama on your computer. Stop with Ctrl+C when finished.
      </p>
      <h3>3. Review before scoring</h3>
      <p>
        Try Alder Bay, choose the 24 blank DC service categories or import a de-identified CSV. Include a
        unique <code>id</code>, request <code>text</code> and a <code>split</code> of dev or test.
        Optionally provide <code>urgent</code> (1 or 0) and <code>rationale</code>. The review screen
        lets you edit labels and reasons.
      </p>
      <p>
        Select one installed model, confirm your reviewed labels and run the evaluation. Each request
        goes to Ollama separately. Scores stay hidden until the run completes. Inspect mistakes and try
        thresholds on development cases. The test view stays at 50.
      </p>
      <h3>4. Save and verify</h3>
      <p>
        Use <b>Save full run</b> to keep the inputs, labels, model details and both sets of scores. Store
        it privately. To verify with Python 3.11+ and SQLite, substitute your download path.
      </p>
      <pre>python scripts/check_local.py "path/to/evaluation.local.json"</pre>
      <p className="note">
        Your work lives in the local tab until you download it. The public benchmark and its reference
        labels stay unchanged.
      </p>
      <a className="text-action" href={repo + '#local-tutorial'}>
        Full tutorial and troubleshooting <ArrowRight size={15} />
      </a>
    </section>
  )
}
