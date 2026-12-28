import { mkdirSync, copyFileSync, readFileSync, readdirSync, lstatSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const folder = 'output/city'
const publicFiles = {
  'lab/index.html': 'dist/index.html',
  'lab.sqlite': 'output/lab.sqlite',
  'guides/AI-Evaluation-Lab-Guide.docx': 'guides/AI-Evaluation-Lab-Guide.docx',
  'guides/AI-Evaluation-Lab-Guide.pdf': 'guides/AI-Evaluation-Lab-Guide.pdf',
}
mkdirSync(join(folder, 'guides'), { recursive: true })
mkdirSync(join(folder, 'lab'), { recursive: true })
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
const notices = [
  'react',
  'react-dom',
  'scheduler',
  'leaflet',
  'lucide-react',
  '@fontsource-variable/inter',
  '@fontsource-variable/manrope',
]
  .map((pkg) => pkg + '\n' + readFileSync('node_modules/' + pkg + '/LICENSE', 'utf8'))
  .join('\n\n')
writeFileSync(join(folder, 'notices.txt'), notices)
const cities = ['austin', 'dc', 'elpaso', 'sf', 'houston']
const expected = new Set([
  ...Object.keys(publicFiles),
  'index.html',
  'mark.svg',
  'theme.js',
  'notices.txt',
  'data/manifest.json',
  'context/events.json',
  'context/predictions.json',
  'context/fuel.json',
  'streets/elpaso-roads.bin',
  'context/notices.json',
  'context/districts.json',
  'context/weather.json',
  'context/forecast.json',
  'context/conditions.json',
  ...cities.flatMap((city) => [
    'context/' + city + '.bin',
    'data/' + city + '.bin',
    'streets/' + city + '.bin',
  ]),
])
const allowedDirs = ['assets', 'data', 'streets', 'lab', 'guides', 'context']
for (const raw of readdirSync(folder, { recursive: true })) {
  const file = raw.replaceAll('\\', '/')
  const info = lstatSync(join(folder, file))
  if (info.isDirectory()) assert.ok(allowedDirs.includes(file), file)
  else {
    assert.ok(info.isFile(), file)
    if (!/^assets\/[\w.-]+\.(woff2|css|js)$/.test(file))
      assert.ok(expected.delete(file), 'Unexpected file: ' + file)
    if (file.endsWith('.bin')) assert.ok(info.size > 5000)
  }
}
assert.equal(expected.size, 0, 'Missing release files: ' + [...expected])
const homepage = readFileSync(join(folder, 'index.html'), 'utf8')
assert.ok(homepage.includes('CityScope') && !/localhost|127\.0\.0\.1|11434|ollama/i.test(homepage))
console.log('CityScope assets verified. The archived AI Lab has an independent entry point at /lab/.')
