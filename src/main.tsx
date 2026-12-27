import { memo, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  ChevronDown,
  Database,
  Download,
  Files,
  FlaskConical,
  GraduationCap,
  LayoutDashboard,
  LockKeyhole,
  MapPin,
  Laptop,
} from 'lucide-react'
import Dashboard from './Dashboard'
import { Cases, Inspector } from './Cases'
import { Learn, Methodology } from './Learn'
import { type Cell, type Split, type Method, casesFor, exportCsv, fmt, nameFor, ready } from './data'
import Skyline from './Skyline'
import { CityData, LocalGuide, repo } from './Resources'
import './styles.css'
import './extras.css'
import './resources.css'

const navigation = [
  { id: 'dashboard', name: 'Dashboard', Icon: LayoutDashboard },
  { id: 'cases', name: 'Cases', Icon: Files },
  { id: 'city', name: 'DC 311', Icon: Building2 },
  { id: 'learn', name: 'Learn', Icon: GraduationCap },
  { id: 'methodology', name: 'Methodology', Icon: BookOpen },
]

const Hero = memo(function Hero({ page }: { page: string }) {
  const city = page === 'city',
    setup = page === 'local'
  return (
    <div className="hero">
      <div className="wrap">
        <Skyline />
        <div className="hero-text">
          <div className="hero-kicker">
            <span>{city ? 'Public data' : setup ? 'Setup guide' : 'Experiment 01'}</span>
            <i />
            <MapPin size={14} />
            {city ? 'Washington, DC' : setup ? 'Your computer' : 'Alder Bay'}
          </div>
          <h1>
            {city
              ? 'DC 311 request priorities'
              : setup
                ? 'Run the lab locally'
                : 'Municipal service triage'}
          </h1>
          <p>
            {city
              ? 'How much can a service category tell us about urgency?'
              : setup
                ? 'Use your data and one installed Ollama model at a time.'
                : 'How reliably can AI flag urgent requests for human review?'}
          </p>
        </div>
      </div>
    </div>
  )
})

function currentPage() {
  const hash = window.location.hash.slice(1)
  return hash === 'local' || navigation.some((n) => n.id === hash) ? hash : 'dashboard'
}

function App() {
  const [page, setPage] = useState(currentPage)
  const [split, setSplit] = useState<Split>(ready ? 'dev' : 'fixture')
  const [method, setMethod] = useState<Method>('llm')
  const [thresholds, setThresholds] = useState({ dev: 50, fixture: 50, test: 50 })
  const [cell, setCell] = useState<Cell | null>(null)
  const [menu, setMenu] = useState(false)
  const rows = useMemo(() => casesFor(split, method), [split, method])
  const sim = split === 'fixture'
  const threshold = !sim && method === 'baseline' ? 50 : thresholds[split]
  const source = (sim ? 'simulated-validation' : 'recorded-' + method + '-' + split) + '-at-' + threshold
  useEffect(() => {
    function navigate() {
      setPage(currentPage())
      setMenu(false)
      setCell(null)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const review = () => {
    location.hash = 'cases'
  }
  return (
    <>
      <header>
        <div className="wrap navbar">
          <a className="brand" href="#dashboard">
            <img src="./flask.svg" alt="" width="35" height="37" />
            AI Evaluation Lab
          </a>
          <nav aria-label="Main">
            {navigation.map(({ id, name, Icon }) => (
              <a href={'#' + id} aria-current={page === id ? 'page' : undefined} key={id}>
                <Icon size={17} />
                {name}
              </a>
            ))}
          </nav>
          <a
            href="#local"
            className="primary lab-link"
            aria-current={page === 'local' ? 'page' : undefined}
          >
            <Laptop size={17} />
            Run locally
          </a>
        </div>
      </header>
      <Hero page={page} />
      <main className="wrap">
        {page === 'dashboard' && (
          <>
            <div className="toolbar">
              <div
                className="dataset"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setMenu(false)
                }}
              >
                <button className="secondary" aria-expanded={menu} onClick={() => setMenu(!menu)}>
                  <Database size={17} />
                  {nameFor(split)}
                  <ChevronDown size={16} />
                </button>
                {menu && (
                  <div className="set-list">
                    {(['fixture', 'dev', 'test'] as const).map((s) => {
                      const locked = s !== 'fixture' && !ready
                      return (
                        <button
                          key={s}
                          onClick={() => {
                            setMenu(false)
                            if (locked) review()
                            else setSplit(s)
                          }}
                        >
                          <span>
                            {nameFor(s)}
                            <small>
                              {s === 'fixture'
                                ? '1,000 simulated rows'
                                : (s === 'dev' ? '18' : '12') +
                                  ' synthetic requests' +
                                  (locked ? ' · Review labels' : '')}
                            </small>
                          </span>
                          {locked ? <LockKeyhole size={16} /> : s === split ? <Check size={17} /> : null}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              {!sim && (
                <div className="methods">
                  {(['llm', 'baseline'] as const).map((id) => (
                    <button key={id} aria-pressed={id === method} onClick={() => setMethod(id)}>
                      {id === 'llm' ? 'Gemma 3 4B' : 'Keyword baseline'}
                    </button>
                  ))}
                </div>
              )}
              <div className="summary">
                <span>
                  {fmt(rows.length)} {sim ? 'simulated rows' : 'synthetic requests'}
                </span>
                <i />
                {rows.filter((r) => r.urgent).length} urgent
              </div>
              <a className="status" href="#methodology" title="Inspect data provenance">
                <i />
                {sim ? 'Simulated results' : 'Recorded outputs'}
                <ArrowRight size={14} />
              </a>
              <button
                className="secondary export"
                onClick={() => exportCsv(rows, threshold, source)}
                aria-label="Export CSV"
              >
                <Download size={16} />
                <span>Export CSV</span>
              </button>
            </div>
            <Dashboard
              {...{ split, method, rows, threshold, review }}
              inspect={setCell}
              devThreshold={thresholds.dev}
              simulate={() => {
                setThresholds({ ...thresholds, fixture: 50 })
                setSplit('fixture')
                window.scrollTo(0, 0)
              }}
              onChange={(t) => setThresholds({ ...thresholds, [split]: t })}
              explore={() => {
                setSplit('dev')
                setMethod('llm')
              }}
            />
            {cell && <Inspector {...{ rows, threshold, cell, source }} close={() => setCell(null)} />}
          </>
        )}
        {page === 'cases' && <Cases />}
        {page === 'city' && <CityData />}
        {page === 'local' && <LocalGuide />}
        {page === 'learn' && <Learn />}
        {page === 'methodology' && <Methodology />}
      </main>
      <footer className="wrap">
        <span>
          <FlaskConical size={16} />
          AI Evaluation Lab
        </span>
        <a href={repo} className="text-action">
          View on GitHub <ArrowRight size={14} />
        </a>
        <span>
          {page === 'city' ? 'DC 311 aggregate data' : 'Alder Bay · Synthetic benchmark'} · No live
          inference
        </span>
      </footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
