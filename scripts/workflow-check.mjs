import assert from 'node:assert/strict'
import {
  loadExperiment,
  model,
  readJson,
  requireApproval,
  threshold,
  verifyProgress,
} from './workflow.mjs'

const { requests, hashes } = loadExperiment()
const { runs } = readJson('data/recordings.json')
assert.ok(Array.isArray(runs), 'Recordings must have a runs array')

if (runs.length === 0) {
  console.log('Valid synthetic inputs. No recorded predictions. Municipal comparison pending.')
} else {
  const approvedAt = requireApproval(hashes)
  assert.deepEqual(runs.map((run) => run.id).sort(), ['baseline', 'llm'])
  for (const run of runs) {
    const { recordedAt, id, name } = run
    assert.ok(Date.parse(recordedAt) >= Date.parse(approvedAt), 'Recordings must follow approval')
    const expected = { id, name, recordedAt, threshold, hashes, approvedAt }
    if (id === 'llm') {
      assert.match(run.digest, /^[a-f0-9]{64}$/i)
      assert.ok(run.ollamaVersion)
      Object.assign(expected, { model, digest: run.digest, ollamaVersion: run.ollamaVersion })
    } else {
      assert.ok(
        run.predictions.every((p) => [0, 100].includes(p.score)),
        'Expected binary baseline',
      )
    }
    assert.equal(verifyProgress(run, expected, requests).length, requests.length, 'Incomplete run')
  }
  console.log('Both runs match the reviewed experiment and cover all 30 cases.')
}
