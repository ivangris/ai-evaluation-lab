import { createServer } from 'node:http'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chatBody, keywordScore, model as originalTag, parseScore } from './workflow.mjs'

const host = '127.0.0.1'
const port = 4175
const maxBody = 80 * 1024
const validDigest = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/i.test(s)
const localTag = (s) =>
  typeof s === 'string' &&
  /^[a-z0-9][a-z0-9_./:-]{0,254}$/i.test(s) &&
  !/(^|[-_./:])cloud($|[-_./:])/i.test(s)

class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function isLocal(entry) {
  return entry?.details?.format === 'gguf' && !entry.remote_host && !entry.remote_model
}

// Only these four fixed Ollama routes are used. No endpoint, prompt or options come from the browser.
function ollama(send, cancelled) {
  async function call(route, body) {
    const timeout = AbortSignal.timeout(route === 'chat' ? 180_000 : 10_000)
    try {
      const result = await send('http://127.0.0.1:11434/api/' + route, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.any([cancelled, timeout]),
      })
      if (!result.ok) {
        // Never relay upstream errors, which may include private inputs or model configuration.
        await result.body?.cancel()
        throw new Problem(
          502,
          'Ollama declined the request. Check that the installed model supports structured chat.',
        )
      }
      return await result.json()
    } catch (error) {
      if (error instanceof Problem) throw error
      if (timeout.aborted) throw new Problem(504, 'Ollama timed out. Try a smaller local model.')
      throw new Problem(503, 'Cannot reach a compatible local Ollama service. Start Ollama and retry.')
    }
  }

  async function inventory() {
    const tags = await call('tags')
    if (!Array.isArray(tags?.models)) throw new Problem(502, 'Unexpected Ollama model list.')
    return tags.models.filter(
      (entry) => isLocal(entry) && localTag(entry.name) && validDigest(entry.digest),
    )
  }

  async function canChat(model) {
    const info = await call('show', { model })
    return isLocal(info) && Array.isArray(info.capabilities) && info.capabilities.includes('completion')
  }

  async function list() {
    const [entries, info] = await Promise.all([inventory(), call('version')])
    if (typeof info?.version !== 'string' || !info.version)
      throw new Problem(502, 'Missing Ollama version.')
    const available = await Promise.all(entries.map(({ name }) => canChat(name)))
    const models = entries.filter((_, i) => available[i]).map(({ name, digest }) => ({ name, digest }))
    return { models, version: info.version }
  }

  async function score({ model, digest, text }) {
    const installed = async () =>
      (await inventory()).some((entry) => entry.name === model && entry.digest === digest)
    if (!(await installed()) || !(await canChat(model))) {
      throw new Problem(409, 'Selected model is unavailable or changed. Refresh the model list.')
    }
    const reply = await call('chat', { ...chatBody(text), model })
    if (reply?.model !== model || !(await installed())) {
      throw new Problem(409, 'Model changed while scoring. Refresh the model list and start a new run.')
    }
    try {
      // The frozen parser expects the original tag. Check the real tag above before adapting
      // only that field so all other schema and completion checks stay identical.
      return { score: parseScore({ ...reply, model: originalTag }), baseline: keywordScore(text) }
    } catch {
      throw new Problem(
        502,
        'Incomplete or invalid urgency score. Try a model that supports structured JSON.',
      )
    }
  }
  return { list, score }
}

async function readInput(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new Problem(415, 'Send a JSON request.')
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > maxBody) throw new Problem(413, 'Request body is too large.')
    chunks.push(chunk)
  }
  let data
  try {
    data = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    throw new Problem(400, 'Invalid JSON request.')
  }
  if (
    !localTag(data?.model) ||
    !validDigest(data.digest) ||
    Object.keys(data).length !== 3 ||
    typeof data.text !== 'string' ||
    !data.text.trim() ||
    data.text.length > 12_000
  ) {
    throw new Problem(
      400,
      'Provide only an installed model, its digest and one request of 1–12,000 characters.',
    )
  }
  return data
}

// Preload only the known entry point and Vite assets. Never resolve a URL to a file path.
export function loadAssets(directory = fileURLToPath(new URL('../local-dist/', import.meta.url))) {
  const assets = new Map()
  const types = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
  }
  if (!lstatSync(directory).isDirectory()) throw new Error('Missing local build')
  const entry = join(directory, 'local.html')
  if (!lstatSync(entry).isFile()) throw new Error('Missing local.html')
  const page = { type: 'text/html; charset=utf-8', body: readFileSync(entry) }
  for (const route of ['/', '/local.html', '/index.html']) assets.set(route, page)
  for (const prefix of ['', 'assets/']) {
    const folder = join(directory, prefix)
    if (!existsSync(folder) || !lstatSync(folder).isDirectory()) continue
    for (const file of readdirSync(folder, { withFileTypes: true })) {
      const type = types[extname(file.name)]
      if (!file.isFile() || !type || file.name.startsWith('.')) continue
      assets.set('/' + prefix + file.name, { type, body: readFileSync(join(folder, file.name)) })
    }
  }
  return assets
}

export function createLabServer(assets, send = fetch) {
  return createServer({ requestTimeout: 15_000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Referrer-Policy', 'no-referrer')
    function json(status, value) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    const stop = new AbortController()
    res.once('close', () => stop.abort())
    try {
      const authority = host + ':' + req.socket.localPort
      const origin = req.headers.origin
      const site = req.headers['sec-fetch-site']
      if (
        req.socket.remoteAddress !== host ||
        req.headers.host !== authority ||
        ((origin !== undefined || req.method === 'POST') && origin !== 'http://' + authority) ||
        (site && !['none', 'same-origin'].includes(site))
      ) {
        throw new Problem(403, 'Open the lab using the exact loopback address printed in the terminal.')
      }
      const api = ollama(send, stop.signal)
      if (req.method === 'GET' && req.url === '/api/models') return json(200, await api.list())
      if (req.method === 'POST' && req.url === '/api/score')
        return json(200, await api.score(await readInput(req)))
      const asset = assets.get(req.url.split('?')[0])
      if (!asset || !['GET', 'HEAD'].includes(req.method)) throw new Problem(404, 'Route not found.')
      res.writeHead(200, { 'Content-Type': asset.type })
      res.end(req.method === 'HEAD' ? undefined : asset.body)
    } catch (error) {
      req.resume()
      if (res.destroyed) return
      if (error instanceof Problem) json(error.status, { error: error.message })
      else json(500, { error: 'The local lab could not complete that request.' })
    }
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const server = createLabServer(loadAssets())
    server.on('error', () => {
      console.error('Could not start the local lab. Check whether port 4175 is already in use.')
      process.exitCode = 1
    })
    server.listen(port, host, () =>
      console.log('Open http://127.0.0.1:4175/ in your browser. Press Ctrl+C to stop.'),
    )
  } catch {
    console.error('Local app files unavailable. Run npm run lab from the repository root.')
    process.exitCode = 1
  }
}
