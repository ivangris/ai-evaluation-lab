import { useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  CodeXml,
  Download,
  Eye,
  EyeOff,
  LockKeyhole,
} from 'lucide-react'
import { lessons } from './lessons'
import { Guidelines } from './Cases'
import { ready, runs } from './data'
import sql from '../sql/metrics.sql?raw'
import cases from '../sql/cases.sql?raw'
import schema from '../sql/schema.sql?raw'
import database from '../output/lab.sqlite?url'
import { guide } from './Resources'

function DatabaseDownload() {
  return (
    <a className="secondary db-link" download="alder-bay-lab.sqlite" href={database}>
      <Download size={16} />
      Download SQLite database
    </a>
  )
}

export function Learn() {
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [shown, setShown] = useState<number[]>([])
  const lesson = lessons[index]
  const visible = shown.includes(index)
  return (
    <section className="panel page">
      <div className="section-head resources-actions">
        <h2>Evaluation exercises</h2>
        <a className="secondary" href={guide}>
          <BookOpen size={16} />
          Learning guide PDF
        </a>
      </div>
      <p>
        Try each problem independently. Your notes stay in this tab and clear when you leave the lesson
        page.
      </p>
      <div className="learn-layout">
        <aside>
          {lessons.map((l, i) => (
            <button className={index === i ? 'active' : ''} key={l.title} onClick={() => setIndex(i)}>
              <span>{shown.includes(i) ? <Check size={16} /> : i + 1}</span>
              {l.title}
            </button>
          ))}
        </aside>
        <div className="lesson">
          <div className="eyebrow">
            Exercise {index + 1} of {lessons.length}
          </div>
          <h2>{lesson.title}</h2>
          <p>{lesson.intro}</p>
          <h4>{lesson.exercise}</h4>
          {lesson.sql && <DatabaseDownload />}
          <textarea
            aria-label="Your answer"
            placeholder="Write your answer here, or work it out on paper…"
            value={answers[index] ?? ''}
            onChange={(e) => setAnswers({ ...answers, [index]: e.target.value })}
          />
          <div className="section-head">
            <button
              className="primary"
              aria-expanded={visible}
              onClick={() => setShown(visible ? shown.filter((i) => i !== index) : [...shown, index])}
            >
              {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              {visible ? 'Hide' : 'Show'} solution
            </button>
            {index + 1 < lessons.length && (
              <button className="text-action" onClick={() => setIndex(index + 1)}>
                Next <ArrowRight size={16} />
              </button>
            )}
          </div>
          {visible && (
            <div className="solution">
              <h3>Solution</h3>
              <p>{lesson.solution}</p>
              {lesson.sql && <pre>{lesson.sql}</pre>}
              <p>
                <strong>Takeaway</strong> · {lesson.takeaway}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export function Methodology() {
  const llm = runs.find((r) => r.id === 'llm')
  return (
    <article className="panel page method">
      <h2>How do we know when AI is good enough to deploy?</h2>
      <p>
        Start with the consequences. A false negative keeps an urgent case out of immediate review. A
        false positive consumes staff time and can delay other requests. The decision needs both a
        tolerable miss rate and a queue people can handle.
      </p>
      <div className="note">
        <strong>Executive assessment · Retain human oversight.</strong>{' '}
        {ready
          ? 'At 50, Gemma caught all four urgent held-out requests with no false alarms. The keyword rule missed all four and generated two false alarms. Gemma also missed an open hatch on a bike path in development. Four successful detections are too few to justify unattended routing.'
          : 'This lab tests a measurement process with invented requests.'}
      </div>
      <h3>
        <BookOpen size={20} />
        What the data represents
      </h3>
      <p>
        <b>Synthetic requests.</b> Alder Bay is fictional. All 30 requests and proposed reasons were
        written for this exercise. They include negation, multiple issues and urgent-sounding deadlines.
        The sample deliberately includes hazards. Its class mix cannot estimate real demand.
      </p>
      <Guidelines />
      <p>
        <b>Simulated results.</b> The 1,000 numerical rows are an independent arithmetic check. At 50,
        exactly 50 are urgent, 70 are flagged and 40 are both. We transformed ranks within each class
        into integer scores to illustrate threshold changes. These scores use the known labels by design,
        so they cannot measure model performance.
      </p>
      <p>
        <b>Recorded outputs.</b>{' '}
        {ready
          ? 'Both runs were saved after label review. The public site reads local snapshots without calling a model.'
          : 'No classifier outputs have been recorded. The 30 labels must be approved before the local run. All interactive scores currently come from the simulation.'}
      </p>
      {llm && (
        <p className="note">
          Recorded {llm.recordedAt} · {llm.model} · Ollama {llm.ollamaVersion}
          <br />
          Model digest <code>{llm.digest}</code>
          <br />
          Approval recorded {llm.approvedAt}
        </p>
      )}
      <h3>
        <LockKeyhole size={20} />
        How the test is protected
      </h3>
      <p>
        18 development cases support exploration. The 12 held-out requests are reserved for the fixed
        decision rule. Both methods receive only one text at a time. Labels and reasons live separately
        and join to scores by ID after recording.
      </p>
      <p>
        The <strong>keyword baseline</strong> flags whole words such as “urgent”, “gas” and “flooding”
        regardless of context. A match scores 100, everything else scores 0. The{' '}
        <strong>local Gemma 3 4B model</strong> receives the policy and returns a structured integer
        urgency score from 0 to 100. A score of at least 50 triggers human review. A score of 80 is a
        judgment of urgency. Interpreting it as an 80% probability would require calibration on
        independent, representative data.
      </p>
      <p>
        The starting threshold of 50 was specified before inference. It is a demonstration choice with no
        claim of optimality. Picking the best test threshold rewards accidental patterns in those 12
        cases, introducing optimistic selection bias. Explore choices on development data, then freeze
        one and use a fresh test set if prior test results influenced a change.
      </p>
      <h3>
        <CodeXml size={21} />
        Reproduce the metrics in SQLite
      </h3>
      <DatabaseDownload />
      <p>
        Open this file in a SQLite client. It includes the numerical exercises, synthetic requests,
        reference labels and any recorded scores. The build verifies the results against a separate
        SQLite calculation, including all 101 simulation thresholds. The separate <code>priorities</code>{' '}
        table contains grouped DC 311 records. See the{' '}
        <a className="text-action" href="#city">
          DC 311 exercise
        </a>{' '}
        for source and license details.
      </p>
      <p>
        Bind one run, split and integer cutoff. For recorded results use <code>llm</code> or{' '}
        <code>baseline</code> with <code>dev</code> or <code>test</code>. Keep the test cutoff at 50. For
        the simulation use <code>validation</code>, <code>fixture</code> and <code>50</code>. The first
        query joins on ID and counts the four outcomes. Multiplication by 1.0 keeps fractional results.
        NULLIF returns NULL for a zero denominator, shown as a dash. Workload assumes one human review
        per flag.
      </p>
      {[
        ['Metrics query', sql],
        ['Case inspection query', cases],
        ['Table definitions', schema],
      ].map(([title, text]) => (
        <details key={title}>
          <summary>
            {title}
            <ChevronDown size={17} />
          </summary>
          <pre>{text}</pre>
        </details>
      ))}
      <h3>Evidence still needed</h3>
      <p>
        One missed urgent case moves held-out recall by 25 percentage points when only four cases are
        urgent. Even a system with 80% recall would catch all four about 41% of the time if the cases
        were independent with equal detection probability (0.8⁴ = 0.4096). That calculation illustrates
        uncertainty. These synthetic examples share an authoring process and lack independent
        adjudication. They cannot tell us how real language, access channels or neighborhoods affect
        errors.
      </p>
      <p>
        Before any pilot, agree on acceptable harm, miss-rate uncertainty and response time with service
        owners. Obtain representative, privacy-reviewed samples across languages, channels and seasons.
        Group related reports and reserve a later time period. Have independent reviewers adjudicate
        disagreements. Estimate uncertainty and check calibration and subgroup failures.
      </p>
      <p>
        Then run in shadow mode alongside staff, measure queue delays and investigate every miss. Define
        human overrides, fallback routing, monitoring and rollback criteria before allowing decisions to
        affect residents.
      </p>
    </article>
  )
}
