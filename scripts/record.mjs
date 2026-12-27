import { existsSync, unlinkSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import {
  chatBody,
  keywordScore,
  loadExperiment,
  parseScore,
  preventOverwrite,
  provenance,
  readJson,
  requireApproval,
  threshold,
  verifyProgress,
  writeJson,
} from './workflow.mjs'

async function ollama(endpoint, body) {
  const response = await fetch(`http://127.0.0.1:11434/api/${endpoint}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(180_000),
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Ollama ${endpoint} returned HTTP ${response.status}`)
  return response.json()
}

async function identifyModel() {
  return provenance(await ollama('tags'), await ollama('version'))
}

async function record() {
  preventOverwrite()
  const { hashes, requests } = loadExperiment()
  const approvedAt = requireApproval(hashes)
  const metadata = await identifyModel()
  const identity = { hashes, approvedAt, ...metadata }
  const checkpoint = '.recording-progress.json'
  const predictions = existsSync(checkpoint)
    ? verifyProgress(readJson(checkpoint), identity, requests)
    : []

  for (const { id, text } of requests.slice(predictions.length)) {
    const score = parseScore(await ollama('chat', chatBody(text)))
    predictions.push({ id, score })
    writeJson(checkpoint, { ...identity, predictions })
    console.log(`Saved ${predictions.length}/${requests.length}`)
  }

  if (
    !isDeepStrictEqual(metadata, await identifyModel()) ||
    !isDeepStrictEqual(hashes, loadExperiment().hashes) ||
    requireApproval(hashes) !== approvedAt
  ) {
    throw new Error('Experiment or runtime changed during recording. No results published.')
  }
  preventOverwrite()
  const common = { recordedAt: new Date().toISOString(), threshold, hashes, approvedAt }
  writeJson('data/recordings.json', {
    runs: [
      {
        id: 'baseline',
        name: 'Keyword baseline',
        ...common,
        predictions: requests.map(({ id, text }) => ({ id, score: keywordScore(text) })),
      },
      { id: 'llm', name: 'Gemma 3 4B', ...common, ...metadata, predictions },
    ],
  })
  unlinkSync(checkpoint)
  console.log('Both complete runs saved to data/recordings.json. Verify metrics before building.')
}

record().catch((error) => {
  console.error(`Recording stopped. ${error.message}`)
  process.exitCode = 1
})
