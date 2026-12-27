import { readFileSync } from 'node:fs'
import { fixture, joinCases, evaluate } from '../src/metrics.mjs'

const data = (name) => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)))
const results = []
function collect(runId, split, rows, sweep = false) {
  for (let t = sweep ? 0 : 50; t <= (sweep ? 100 : 50); t++) {
    results.push({ runId, split, threshold: t, ...evaluate(rows, t) })
  }
}

collect('validation', 'fixture', fixture(), true)
collect('routine', 'fixture', fixture(true))
for (const run of data('recordings').runs) {
  const cases = joinCases(data('requests'), data('labels'), run.predictions)
  for (const split of ['test', 'dev']) {
    collect(
      run.id,
      split,
      cases.filter((row) => row.split === split),
      run.id === 'llm' && split === 'dev',
    )
  }
}
console.log(JSON.stringify(results))
