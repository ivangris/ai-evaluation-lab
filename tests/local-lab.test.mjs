import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { createLabServer } from '../scripts/local-lab.mjs'
import { chatBody } from '../scripts/workflow.mjs'

const model = 'campus/triage:small'
const digest = 'a'.repeat(64)
const details = { format: 'gguf' }
const localModel = { name: model, digest, details }
const input = { model, digest, text: 'The fire alarm is sounding.' }
const answer = {
  model,
  done: true,
  done_reason: 'stop',
  message: { role: 'assistant', content: '{"urgency":72}' },
}

// Real ephemeral loopback server, injected Ollama responses. No model downloads or inference.
async function fixture(t, overrides = {}) {
  const calls = []
  const upstream = {
    tags: { models: [localModel] },
    version: { version: '1.2.3' },
    show: { details, capabilities: ['completion'] },
    chat: answer,
    ...overrides,
  }
  const assets = new Map([['/', { type: 'text/html', body: 'Test page' }]])
  const server = createLabServer(assets, async (url, options) => {
    const route = url.split('/').at(-1)
    const body = options.body && JSON.parse(options.body)
    calls.push({ url, route, body, options })
    const result = typeof upstream[route] === 'function' ? upstream[route](body) : upstream[route]
    return result instanceof Response ? result : Response.json(result)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const port = server.address().port
  const origin = 'http://127.0.0.1:' + port
  function send(path, data, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port,
          path,
          agent: false,
          method: data === undefined ? 'GET' : 'POST',
          headers,
        },
        (res) => {
          let content = ''
          res.setEncoding('utf8')
          res.on('data', (part) => {
            content += part
          })
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: res.headers['content-type'].startsWith('application/json')
                ? JSON.parse(content)
                : content,
            }),
          )
        },
      )
      req.on('error', reject)
      req.end(data)
    })
  }
  const post = (data = input) =>
    send('/api/score', JSON.stringify(data), { origin, 'Content-Type': 'application/json' })
  return { send, post, calls, origin }
}

test('local UI uses only preloaded static routes and same-origin API calls', async (t) => {
  const { send, calls, origin } = await fixture(t)
  const index = await send('/')
  assert.equal(index.body, 'Test page')
  assert.match(index.headers['content-security-policy'], /connect-src 'self'/)
  assert.equal(index.headers['cache-control'], 'no-store')
  for (const route of [
    '/data/labels.json',
    '/../scripts/local-lab.mjs',
    '/api/score',
    '/api/models?target=elsewhere',
  ]) {
    assert.equal((await send(route)).status, 404)
  }
  for (const headers of [
    { Host: 'localhost' },
    { Origin: 'null' },
    { Origin: 'https://example.org' },
    { 'Sec-Fetch-Site': 'same-site' },
  ]) {
    const res = await send('/api/models', undefined, headers)
    assert.equal(res.status, 403)
    assert.equal(res.headers['access-control-allow-origin'], undefined)
  }
  assert.equal(
    (await send('/api/score', JSON.stringify(input), { 'Content-Type': 'application/json' })).status,
    403,
  )
  assert.equal((await send('/api/score', '{}', { origin, 'Content-Type': 'text/plain' })).status, 415)
  assert.deepEqual(calls, [])
})

test('local list hides cloud aliases, embedding-only models, invalid digests and upstream metadata', async (t) => {
  const { send, calls } = await fixture(t, {
    tags: {
      models: [
        localModel,
        { ...localModel, name: 'embed:latest' },
        { ...localModel, name: 'remote-show:latest' },
        { ...localModel, name: 'model:cloud' },
        { ...localModel, name: 'bigger:100b-cloud' },
        { ...localModel, name: 'remote', remote_host: 'elsewhere' },
        { ...localModel, name: 'alias', remote_model: 'other' },
        { ...localModel, name: 'invalid', digest: '' },
        { ...localModel, name: 'unknown', details: {} },
      ],
    },
    show: ({ model: name }) => ({
      details,
      capabilities: [name.startsWith('embed') ? 'embedding' : 'completion'],
      remote_host: name.startsWith('remote') ? 'elsewhere' : undefined,
      template: 'sensitive configuration',
    }),
  })
  const res = await send('/api/models')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { models: [{ name: model, digest }], version: '1.2.3' })
  assert.deepEqual(
    calls.filter((c) => c.route === 'show').map((c) => c.body.model),
    [model, 'embed:latest', 'remote-show:latest'],
  )
})

test('local scoring sends one text to the selected tag, checks the digest twice and returns two scores', async (t) => {
  const { post, calls } = await fixture(t)
  const response = await post()
  assert.equal(response.status, 200)
  assert.deepEqual(response.body, { score: 72, baseline: 100 })
  assert.deepEqual(
    calls.map((c) => c.route),
    ['tags', 'show', 'chat', 'tags'],
  )
  assert.deepEqual(calls.find((c) => c.route === 'chat').body, { ...chatBody(input.text), model })
  for (const { url, route, options } of calls) {
    assert.equal(url, 'http://127.0.0.1:11434/api/' + route)
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal instanceof AbortSignal)
  }
  assert.deepEqual((await post({ ...input, text: 'I need a new bin.' })).body, {
    score: 72,
    baseline: 0,
  })
})

test('invalid, oversized or labeled inputs never reach Ollama', async (t) => {
  const { send, origin, post, calls } = await fixture(t)
  for (const data of [
    null,
    [],
    {},
    { ...input, urgent: true },
    { ...input, options: {} },
    { ...input, digest: null },
    { ...input, model: 'bad:cloud' },
    { ...input, text: 3 },
    { ...input, text: ' ' },
    { ...input, text: 'x'.repeat(12001) },
  ]) {
    assert.equal((await post(data)).status, 400)
  }
  assert.equal((await post({ ...input, text: 'x'.repeat(90_000) })).status, 413)
  assert.equal(
    (await send('/api/score', '{', { origin, 'content-type': 'application/json' })).status,
    400,
  )
  assert.deepEqual(calls, [])
})

test('stale tags, remote aliases and embedding models cannot trigger a chat request', async (t) => {
  for (const overrides of [
    { tags: { models: [{ ...localModel, digest: 'b'.repeat(64) }] } },
    { tags: { models: [{ ...localModel, remote_model: 'remote' }] } },
    { show: { details, capabilities: ['embedding'] } },
    { show: { details, capabilities: ['completion'], remote_host: 'elsewhere' } },
  ]) {
    const { post, calls } = await fixture(t, overrides)
    assert.equal((await post()).status, 409)
    assert.ok(!calls.some((c) => c.route === 'chat'))
  }
})

test('local scores fail closed on model drift, incomplete output or upstream failures', async (t) => {
  let changed = false
  for (const [overrides, status] of [
    [
      {
        tags: () => ({ models: changed ? [] : [localModel] }),
        chat: () => {
          changed = true
          return answer
        },
      },
      409,
    ],
    [{ chat: { ...answer, model: 'other' } }, 409],
    [{ chat: { ...answer, done_reason: 'length' } }, 502],
    [{ chat: { ...answer, message: { role: 'assistant', content: '{"urgency":101}' } } }, 502],
    [{ chat: new Response('private detail', { status: 500 }) }, 502],
    [
      {
        tags: () => {
          throw new Error('private detail')
        },
      },
      503,
    ],
  ]) {
    const { post } = await fixture(t, overrides)
    const res = await post()
    assert.equal(res.status, status)
    assert.deepEqual(Object.keys(res.body), ['error'])
    assert.ok(!res.body.error.includes('private detail'))
  }
})
