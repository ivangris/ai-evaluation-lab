import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chatBody,
  keywordScore,
  model,
  parseScore,
  provenance,
  requireApproval,
  threshold,
  validateInputs,
  verifyProgress,
} from '../scripts/workflow.mjs'

// Small, independent fixtures only. No reference file, model service or saved runs.
test('the fixed keyword rule matches whole words and deliberately ignores negation', () => {
  assert.equal(keywordScore('Example FIRE!'), 100)
  assert.equal(keywordScore('Example firefly.'), 0)
  assert.equal(keywordScore('No fire.'), 100)
  assert.equal(threshold, 50)
})

test('input validation rejects missing and duplicate references and strips split and labels', () => {
  const requests = Array.from({ length: 30 }, (_, i) => ({
    id: `x${i}`,
    text: `Placeholder ${i}`,
    split: i < 18 ? 'dev' : 'test',
  }))
  const labels = requests.map(({ id }) => ({ id, urgent: false, rationale: 'Fixture' }))
  const inputs = validateInputs(requests, labels)
  assert.deepEqual(inputs[0], { id: 'x0', text: 'Placeholder 0' })
  assert.throws(() => validateInputs(requests, labels.slice(1)))
  assert.throws(() => validateInputs(requests, [labels[1], ...labels.slice(1)]))
  assert.throws(() => validateInputs(requests, [{ ...labels[0], urgent: 0 }, ...labels.slice(1)]))
  assert.throws(() => validateInputs([{ ...requests[0], split: 'test' }, ...requests.slice(1)], labels))
})

test('approval is required and becomes invalid when any input changes', () => {
  const hashes = { requests: 'a', labels: 'b', policy: 'c', protocol: 'd' }
  const sample = { approvedAt: '2000-01-01T00:00:00Z', hashes }
  assert.throws(() => requireApproval(hashes, null))
  assert.equal(requireApproval(hashes, sample), sample.approvedAt)
  for (const key of Object.keys(hashes)) {
    assert.throws(() => requireApproval({ ...hashes, [key]: 'other' }, sample))
  }
})

test('the chat request carries one isolated text and a constrained JSON schema', () => {
  const body = chatBody('Sample text.')
  assert.equal(body.messages.length, 2)
  assert.equal(body.messages[0].role, 'system')
  assert.deepEqual(body.messages[1], { role: 'user', content: 'Sample text.' })
  assert.equal(body.options.temperature, 0)
  assert.equal(body.stream, false)
  assert.deepEqual(body.format.required, ['urgency'])
  assert.equal(body.format.additionalProperties, false)
})

test('malformed, out-of-range and truncated outputs never become routine predictions', () => {
  const reply = (content) => ({
    model,
    done: true,
    done_reason: 'stop',
    message: { role: 'assistant', content },
  })
  for (const urgency of [0, 50, 100]) {
    assert.equal(parseScore(reply(JSON.stringify({ urgency }))), urgency)
  }
  for (const urgency of [null, false, -1, 101, 1.5, '50']) {
    assert.throws(() => parseScore(reply(JSON.stringify({ urgency }))))
  }
  for (const content of ['{', 'null', '50', '{}', '{"urgency":50,"extra":1}']) {
    assert.throws(() => parseScore(reply(content)))
  }
  assert.throws(() => parseScore({ ...reply('{"urgency":0}'), done_reason: 'length' }))
  assert.throws(() => parseScore({ ...reply('{"urgency":0}'), model: 'other' }))
})

test('local model provenance is required and a remote alias is rejected', () => {
  const installed = { name: model, digest: 'a'.repeat(64), details: { format: 'gguf' } }
  const version = { version: '0.0.0' }
  assert.deepEqual(provenance({ models: [installed] }, version), {
    model,
    digest: installed.digest,
    ollamaVersion: version.version,
  })
  assert.throws(() => provenance({ models: [] }, version))
  assert.throws(() => provenance({ models: [{ ...installed, remote_host: 'example' }] }, version))
})

test('resume requires the approved experiment, same runtime and exact scored prefix', () => {
  const identity = { hashes: { protocol: '1' }, digest: 'x', ollamaVersion: '1' }
  const requests = [{ id: 'a' }, { id: 'b' }]
  const predictions = [{ id: 'a', score: 30 }]
  const saved = { ...identity, predictions }
  assert.deepEqual(verifyProgress(saved, identity, requests), predictions)
  for (const change of [
    { digest: 'y' },
    { hashes: { protocol: '2' } },
    { ollamaVersion: '2' },
    { predictions: [{ id: 'b', score: 30 }] },
    { predictions: [{ id: 'a', score: 101 }] },
  ]) {
    assert.throws(() => verifyProgress({ ...saved, ...change }, identity, requests))
  }
})
