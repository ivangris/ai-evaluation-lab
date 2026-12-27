import requests from '../data/requests.json'
import labels from '../data/labels.json'
import recordings from '../data/recordings.json'
import { evaluate, fixture, joinCases, outcome } from './metrics.mjs'
import { csv } from './csv.mjs'

export type Split = 'dev' | 'test' | 'fixture'
export type Method = 'llm' | 'baseline'
export type Cell = 'tp' | 'fp' | 'fn' | 'tn'
export type Row = { id: string; urgent: boolean; score: number; text?: string; rationale?: string }
export type Result = ReturnType<typeof evaluate>
export type Run = {
  id: Method
  name: string
  recordedAt: string
  approvedAt: string
  digest?: string
  ollamaVersion?: string
  model?: string
  predictions: { id: string; score: number }[]
}
export const runs = recordings.runs as Run[]
export const ready = runs.length === 2
export const references = requests.map((r) => ({ ...r, ...labels.find((l) => l.id === r.id)! }))
export const simulation = fixture()
export const allRoutine = evaluate(fixture(true), 50)
export const validation = evaluate(simulation, 50)
export function casesFor(split: Split, method: Method): Row[] {
  if (split === 'fixture') return simulation
  const run = runs.find((r) => r.id === method)
  return run
    ? joinCases(requests, labels, run.predictions).filter((r: { split: string }) => r.split === split)
    : []
}

export const cellNames = {
  tp: 'True positives',
  fp: 'False positives',
  fn: 'False negatives',
  tn: 'True negatives',
}
export const cellExplanations = {
  tp: 'Urgent requests correctly sent to a person.',
  fp: 'Routine requests sent for unnecessary urgent review.',
  fn: 'Urgent requests missed by the review queue.',
  tn: 'Routine requests correctly left in the standard queue.',
}
export const fmt = (n: number) => n.toLocaleString('en-US')
export const pct = (n: number | null) =>
  n === null ? '—' : (n * 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%'
export const label = (urgent: boolean) => (urgent ? 'Urgent' : 'Routine')
export const nameFor = (split: Split) =>
  ({ fixture: 'Validation simulation', dev: 'Development set', test: 'Held-out evaluation' })[split]

export function exportCsv(rows: Row[], threshold: number, name: string) {
  const output = [
    ['id', 'text', 'reference', 'reason', 'score', 'threshold', 'decision', 'outcome'],
    ...rows.map((r) => [
      r.id,
      r.text ?? '',
      label(r.urgent),
      r.rationale ?? '',
      r.score,
      threshold,
      label(r.score >= threshold),
      outcome(r, threshold),
    ]),
  ]
  download(csv(output), name + '.csv', 'text/csv')
}

export function download(contents: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
