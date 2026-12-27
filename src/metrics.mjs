// The simulation has no request text or model outputs. Rank transforms provide
// illustrative, reproducible integer scores for threshold experiments.
export function fixture(routine = false) {
  return Array.from({ length: 1000 }, (_, i) => {
    const urgent = i < 50
    const rank = urgent ? (((i + 10) % 50) + 0.5) / 50 : (i - 50 + 0.5) / 950
    const score = Math.floor(100 * (urgent ? rank ** (1 / 2.32) : 1 - rank ** (1 / 5)))
    return { id: 'fixture-' + String(i).padStart(4, '0'), urgent, score: routine ? 0 : score }
  })
}

export function joinCases(requests, labels, predictions) {
  const truth = new Map(labels.map((l) => [l.id, l]))
  const scores = new Map(predictions.map((p) => [p.id, p.score]))
  if (labels.length !== requests.length || predictions.length !== requests.length) {
    throw new Error('Incomplete evaluation')
  }
  return requests.map((request) => {
    const label = truth.get(request.id)
    const score = scores.get(request.id)
    if (
      !truth.delete(request.id) ||
      !scores.delete(request.id) ||
      typeof label.urgent !== 'boolean' ||
      !Number.isInteger(score) ||
      score < 0 ||
      score > 100
    ) {
      throw new Error('Invalid or duplicate evaluation row ' + request.id)
    }
    return { ...request, ...label, score }
  })
}

export function outcome(row, threshold) {
  return row.urgent ? (row.score >= threshold ? 'tp' : 'fn') : row.score >= threshold ? 'fp' : 'tn'
}

const divide = (n, d) => (d === 0 ? null : n / d)

export function evaluate(rows, threshold) {
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 100)
    throw new RangeError('Invalid threshold')
  const counts = { tp: 0, fp: 0, fn: 0, tn: 0 }
  for (const row of rows) counts[outcome(row, threshold)]++
  const { tp, fp, fn, tn } = counts
  return {
    ...counts,
    accuracy: divide(tp + tn, rows.length),
    precision: divide(tp, tp + fp),
    recall: divide(tp, tp + fn),
    f1: divide(2 * tp, 2 * tp + fp + fn),
    workload: divide(tp + fp, rows.length),
  }
}
