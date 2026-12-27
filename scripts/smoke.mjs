// Run after both production builds. Browser requests are restricted to a mocked
// project page and an ephemeral loopback server. No Ollama installation is used.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { createLabServer, loadAssets } from './local-lab.mjs'

const problems = []
const site = 'https://pages.example/ai-evaluation-lab/'
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const slider = (page) => page.getByRole('slider', { name: 'Escalation threshold' })

async function checkPublic(page) {
  await page.goto(site)
  await button(page, /^1 False negative$/i).click()
  assert.match(await page.getByRole('dialog').innerText(), /AB-016/)
  await page.keyboard.press('Escape')
  assert.equal(await slider(page).inputValue(), '50')
  await slider(page).press('PageDown')
  await slider(page).press('PageDown')
  assert.equal(await slider(page).inputValue(), '30')
  await button(page, /^6 True positives$/i).waitFor()
  await button(page, 'Development set').click()
  await button(page, /^Held-out evaluation/).click()
  await button(page, /^4 True positives$/i).waitFor()
  await page.getByText('Fixed at 50').waitFor()
  assert.equal(await slider(page).count(), 0)
  await button(page, 'Keyword baseline').click()
  await button(page, /^4 False negatives$/i).waitFor()
  await button(page, /^2 False positives$/i).waitFor()
  await button(page, 'Explore simulation').click()
  await button(page, /^10 False negatives$/i).waitFor()
  await slider(page).press('End')
  await button(page, /^50 False negatives$/i).waitFor()
  await page.getByRole('link', { name: 'DC 311', exact: true }).click()
  await page.getByText('418', { exact: true }).waitFor()
  await page.getByLabel('Service category').selectOption('Traffic Signal Issue')
  await page.getByText('19', { exact: true }).waitFor()
  await page.getByRole('checkbox', { name: /High/ }).check()
  await page.getByText('35', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Run locally' }).click()
  await page.getByRole('link', { name: 'Download ZIP' }).waitFor()
  for (const width of [320, 390, 810, 1024, 1366]) {
    await page.setViewportSize({ width, height: 840 })
    for (const hash of ['city', 'local', 'dashboard', 'learn', 'methodology', 'cases']) {
      await page.goto(site + '#' + hash)
      await page.waitForFunction(() => document.readyState === 'complete')
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        hash + ' overflow at ' + width,
      )
    }
  }
  console.log(
    'Public build passed at a nested path. Recorded cases, fixed holdout and simulation verified.',
  )
}

const model = 'test-stub:local'
const digest = 'a'.repeat(64)
const details = { format: 'gguf' }
const texts = ['Permit copy requested', 'Fire near the playground']
const received = []
async function mockSend(url, options) {
  const route = url.split('/').pop()
  assert.equal(url, 'http://127.0.0.1:11434/api/' + route)
  if (route === 'tags') return Response.json({ models: [{ name: model, digest, details }] })
  if (route === 'show') return Response.json({ details, capabilities: ['completion'] })
  if (route === 'version') return Response.json({ version: 'test-stub' })
  assert.equal(route, 'chat')
  const { messages } = JSON.parse(options.body)
  received.push(messages[1].content)
  const urgency = messages[1].content === texts[1] ? 50 : 49
  return Response.json({
    model,
    done: true,
    done_reason: 'stop',
    message: { role: 'assistant', content: JSON.stringify({ urgency }) },
  })
}

async function checkLocal(page, origin) {
  await page.goto(origin)
  await button(page, /DC 311 categories/).click()
  await page.getByText('24 unlabeled').waitFor()
  assert.ok(await button(page, 'Run evaluation').isDisabled())
  await page.reload()
  await page.getByLabel('Import CSV', { exact: true }).setInputFiles({
    name: 'smoke.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('id,text,split,urgent\nA,' + texts[0] + ',dev,0\nB,' + texts[1] + ',test,\n'),
  })
  const approve = page.getByRole('checkbox')
  const run = button(page, 'Run evaluation')
  await page.getByRole('option', { name: model }).waitFor({ state: 'attached' })
  assert.ok((await approve.isDisabled()) && (await run.isDisabled()))
  await page.getByLabel('Label B', { exact: true }).selectOption('1')
  assert.ok((await approve.isEnabled()) && (await run.isDisabled()))
  await approve.check()
  await page.getByLabel('Reason B', { exact: true }).fill('Synthetic review note')
  assert.ok(!(await approve.isChecked()) && (await run.isDisabled()))
  assert.deepEqual(received, [])
  await approve.check()
  await run.click()
  await button(page, 'Save full run').waitFor()
  assert.deepEqual(received, texts)
  await slider(page).press('Home')
  await button(page, /^1 False positive$/i).waitFor()
  await page.getByLabel('Evaluation set').selectOption('test')
  await button(page, /^1 True positive$/i).waitFor()
  assert.equal(await slider(page).count(), 0)
  const saved = page.waitForEvent('download')
  await button(page, 'Save full run').click()
  // The browser context deletes its temporary download when closed.
  const file = await (await saved).path()
  const result = execFileSync('python', ['-B', 'scripts/check_local.py', file], { encoding: 'utf8' })
  assert.match(result, /SQLite matched all four summaries at threshold 50/)
  console.log(
    'Local build passed. CSV, review gate, mock scoring, download and SQLite verification passed.',
  )
}

const server = createLabServer(loadAssets(), mockSend)
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const page = await browser.newPage({ serviceWorkers: 'block' })
  page.setDefaultTimeout(8_000)
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text())
  })
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url === site)
      return route.fulfill({ path: 'dist/index.html', contentType: 'text/html; charset=utf-8' })
    if (new URL(url).origin === origin) return route.continue()
    problems.push('Unexpected network request: ' + url.slice(0, 120))
    return route.abort()
  })
  await checkPublic(page)
  await checkLocal(page, origin)
  assert.deepEqual(problems, [])
} finally {
  await browser.close()
  server.close()
}
