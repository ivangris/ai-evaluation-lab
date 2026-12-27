import { mkdirSync, copyFileSync, readFileSync, readdirSync, lstatSync } from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const folder = 'output/pages'
const publicFiles = {
  'index.html': 'dist/index.html',
  'lab.sqlite': 'output/lab.sqlite',
  'guides/AI-Evaluation-Lab-Guide.docx': 'guides/AI-Evaluation-Lab-Guide.docx',
  'guides/AI-Evaluation-Lab-Guide.pdf': 'guides/AI-Evaluation-Lab-Guide.pdf',
}
mkdirSync(join(folder, 'guides'), { recursive: true })
for (const [dest, source] of Object.entries(publicFiles)) {
  assert.ok(lstatSync(source).isFile(), 'Missing regular input file')
  const target = join(folder, dest)
  copyFileSync(source, target)
  const content = readFileSync(target)
  if (dest.endsWith('.pdf')) assert.equal(content.subarray(0, 4).toString(), '%PDF')
  if (dest.endsWith('.docx')) assert.equal(content.subarray(0, 2).toString(), 'PK')
  if (dest.endsWith('.sqlite')) assert.equal(content.subarray(0, 15).toString(), 'SQLite format 3')
  if (dest.endsWith('.html')) {
    assert.ok(content.includes("connect-src 'none'"))
    assert.ok(content.includes(readFileSync('output/lab.sqlite').toString('base64')))
  }
}
const files = readdirSync(folder, { recursive: true, withFileTypes: true })
assert.equal(files.filter((file) => file.isDirectory()).length, 1)
assert.equal(files.filter((file) => file.isFile()).length, Object.keys(publicFiles).length)
assert.ok(files.every((file) => file.isFile() || file.isDirectory()))
console.log(
  'Pages artifact is limited to the static dashboard, SQLite database and public PDF and Word guides.',
)
