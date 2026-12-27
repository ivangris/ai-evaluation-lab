import { parse } from 'csv-parse/browser/esm/sync'
import { evaluate, joinCases } from '../metrics.mjs'
import { csv } from '../csv.mjs'

const columns = ['id', 'text', 'split', 'urgent', 'rationale']
const labels = new Map([
  ['', null],
  ['0', false],
  ['1', true],
  ['true', true],
  ['false', false],
  ['urgent', true],
  ['routine', false],
])

export function readRequests(contents) {
  let records
  try {
    records = parse(contents, { bom: true, trim: true, skip_empty_lines: true, max_record_size: 32000 })
  } catch (e) {
    throw new Error('Malformed CSV near line ' + (e.lines ?? 1) + '. Check quotes and column counts.')
  }
  const keys = (records.shift() ?? []).map((s) => s.toLowerCase())
  if (
    new Set(keys).size !== keys.length ||
    keys.some((k) => !columns.includes(k)) ||
    !columns.slice(0, 3).every((k) => keys.includes(k))
  ) {
    throw new Error(
      'Use id, text and split columns, with optional urgent and rationale. Remove other columns.',
    )
  }
  if (!records.length || records.length > 10000) throw new Error('Use a dataset with 2 to 10,000 rows.')
  const ids = new Set(),
    seen = new Set()
  const items = records.map((fields, i) => {
    const get = (k) => (fields[keys.indexOf(k)] ?? '').trim()
    const id = get('id'),
      text = get('text'),
      split = get('split').toLowerCase()
    const urgent = labels.get(get('urgent').toLowerCase())
    const rationale = get('rationale')
    const message = (reason) => new Error('Data row ' + (i + 1) + ' · ' + reason)
    if (!id || id.length > 128 || /[\r\n]/.test(id) || ids.has(id))
      throw message('IDs must be unique, nonempty and at most 128 characters.')
    ids.add(id)
    if (!text || text.length > 12000 || rationale.length > 4000)
      throw message('Use 1–12,000 characters of text and at most 4,000 characters for the reason.')
    const dedup = text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
    if (seen.has(dedup))
      throw message('Duplicate request text. Remove repeats and keep related reports together.')
    seen.add(dedup)
    if (split !== 'dev' && split !== 'test') throw message('Split must be dev or test.')
    if (urgent === undefined) throw message('Use 1, 0 or an empty urgent label for review.')
    return { id, text, split, urgent, rationale }
  })
  if (new Set(items.map((r) => r.split)).size !== 2)
    throw new Error('Include both dev and test rows in this file.')
  return items
}

export function labelSheet(items) {
  return csv([
    columns,
    ...items.map((r) => [r.id, r.text, r.split, r.urgent == null ? '' : Number(r.urgent), r.rationale]),
  ])
}

export function snapshot(items, scores, model, version, approvedAt) {
  if (
    items.some((r) => typeof r.urgent !== 'boolean') ||
    scores.length !== items.length ||
    scores.some(
      (p, i) =>
        p.id !== items[i].id ||
        ![0, 100].includes(p.baseline) ||
        !Number.isInteger(p.score) ||
        p.score < 0 ||
        p.score > 100,
    )
  ) {
    throw new Error('A complete run needs an approved label and two valid scores for every row.')
  }
  const result = {
    format: 'municipal-triage-v1',
    threshold: 50,
    model,
    ollamaVersion: version,
    approvedAt,
    completedAt: new Date().toISOString(),
    requests: items.map(({ id, text, split }) => ({ id, text, split })),
    labels: items.map(({ id, urgent, rationale }) => ({ id, urgent, rationale })),
    runs: ['baseline', 'llm'].map((method) => ({
      id: method,
      predictions: scores.map((p) => ({ id: p.id, score: method === 'llm' ? p.score : p.baseline })),
    })),
  }
  const metrics = Object.fromEntries(
    ['dev', 'test'].map((split) => [
      split,
      Object.fromEntries(
        result.runs.map((run) => [
          run.id,
          evaluate(
            joinCases(result.requests, result.labels, run.predictions).filter((r) => r.split === split),
            50,
          ),
        ]),
      ),
    ]),
  )
  return { ...result, metrics }
}
