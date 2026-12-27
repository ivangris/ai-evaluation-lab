import test from 'node:test'
import assert from 'node:assert/strict'
import { joinCases, outcome, evaluate } from '../src/metrics.mjs'
import {
  readJson,
  keywordScore,
  threshold,
  requireApproval,
  loadExperiment,
} from '../scripts/workflow.mjs'

const requests = readJson('data/requests.json')
const labels = readJson('data/labels.json')
const { runs } = readJson('data/recordings.json')

function rows(id, split) {
  return joinCases(requests, labels, runs.find((r) => r.id === id).predictions).filter(
    (row) => row.split === split,
  )
}

test('reviewed inputs are frozen and every deterministic score is reproducible', () => {
  const approval = requireApproval(loadExperiment().hashes)
  assert.equal(runs.length, 2)
  for (const run of runs) {
    assert.equal(approval, run.approvedAt)
    assert.equal(run.threshold, threshold)
    assert.ok(Date.parse(run.recordedAt) >= Date.parse(approval))
  }
  for (const split of ['dev', 'test']) {
    for (const row of rows('baseline', split)) assert.equal(row.score, keywordScore(row.text))
  }
})

test('recorded run regression check at the predeclared cutoff', () => {
  // Preserve observed counts behind the published interpretation. Never refit when this fails.
  for (const [run, split, expected] of [
    ['baseline', 'dev', [1, 2, 5, 10]],
    ['baseline', 'test', [0, 2, 4, 6]],
    ['llm', 'dev', [5, 0, 1, 12]],
    ['llm', 'test', [4, 0, 0, 8]],
  ]) {
    const { tp, fp, fn, tn } = evaluate(rows(run, split), 50)
    assert.deepEqual([tp, fp, fn, tn], expected)
  }
  const misses = rows('llm', 'dev').filter((row) => outcome(row, 50) === 'fn')
  assert.deepEqual(
    misses.map((r) => [r.id, r.score]),
    [['AB-016', 30]],
  )
  const falseAlarms = rows('baseline', 'test').filter((row) => outcome(row, 50) === 'fp')
  assert.deepEqual(
    falseAlarms.map((r) => r.id),
    ['AB-021', 'AB-027'],
  )
})

test('on development data a threshold tie at 30 catches the missed request', () => {
  const dev = rows('llm', 'dev')
  assert.equal(evaluate(dev, 31).fn, 1)
  assert.equal(evaluate(dev, 30).fn, 0)
  assert.equal(evaluate(dev, 30).workload, 6 / 18)
})
