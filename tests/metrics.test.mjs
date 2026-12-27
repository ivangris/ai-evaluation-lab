import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture, evaluate, joinCases, outcome } from '../src/metrics.mjs'

test('validation exercise matches the specified marginals, cells and fractions', () => {
  const rows = fixture()
  assert.equal(rows.length, 1000)
  assert.equal(new Set(rows.map((r) => r.id)).size, 1000)
  assert.equal(rows.filter((r) => r.urgent).length, 50)
  assert.equal(rows.filter((r) => r.score >= 50).length, 70)
  assert.deepEqual(evaluate(rows, 50), {
    tp: 40,
    fp: 30,
    fn: 10,
    tn: 920,
    accuracy: 0.96,
    precision: 4 / 7,
    recall: 0.8,
    f1: 2 / 3,
    workload: 0.07,
  })
})

test('all routine misses every urgent case despite 95% accuracy', () => {
  assert.deepEqual(evaluate(fixture(true), 50), {
    tp: 0,
    fp: 0,
    fn: 50,
    tn: 950,
    accuracy: 0.95,
    precision: null,
    recall: 0,
    f1: 0,
    workload: 0,
  })
})

test('empty input has no defined rates', () => {
  assert.deepEqual(evaluate([], 50), {
    tp: 0,
    fp: 0,
    fn: 0,
    tn: 0,
    accuracy: null,
    precision: null,
    recall: null,
    f1: null,
    workload: null,
  })
})

test('zero denominators are distinct from zero success', () => {
  const row = [{ urgent: false, score: 50 }]
  const above = evaluate(row, 51)
  assert.equal(above.precision, null)
  assert.equal(above.recall, null)
  assert.equal(above.f1, null)
  assert.equal(above.accuracy, 1)
  const equal = evaluate(row, 50)
  assert.equal(equal.precision, 0)
  assert.equal(equal.recall, null)
  assert.equal(equal.f1, 0)
  assert.equal(equal.workload, 1)
  assert.equal(evaluate([{ urgent: true, score: 100 }], 100).f1, 1)
  assert.equal(outcome({ urgent: false, score: 0 }, 0), 'fp')
  for (const t of [-1, 45.5, NaN, 101]) assert.throws(() => evaluate(row, t), RangeError)
})

test('every drilldown matches the displayed count and workload never rises with cutoff', () => {
  const rows = fixture()
  let previous = 1
  for (let t = 0; t <= 100; t++) {
    const m = evaluate(rows, t)
    assert.ok(m.workload <= previous)
    previous = m.workload
    for (const key of ['tp', 'tn', 'fp', 'fn'])
      assert.equal(m[key], rows.filter((r) => outcome(r, t) === key).length)
  }
})

test('join is by ID, rejecting missing, duplicated and invalid results', () => {
  const req = [{ id: 'a' }, { id: 'b' }]
  const truth = [
    { id: 'b', urgent: true },
    { id: 'a', urgent: false },
  ]
  const results = [
    { id: 'b', score: 60 },
    { id: 'a', score: 1 },
  ]
  assert.equal(evaluate(joinCases(req, truth, results), 50).accuracy, 1)
  for (const bad of [
    [],
    results.slice(1),
    [results[1], results[1]],
    [results[0], { id: 'a', score: 101 }],
  ]) {
    assert.throws(() => joinCases(req, truth, bad))
  }
  assert.throws(() => joinCases(req, [truth[0], truth[0]], results))
})
