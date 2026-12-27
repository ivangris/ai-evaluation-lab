import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'

// Bundle the local static resources for offline file:// use as well as static hosting.
const read = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const assets = readdirSync('dist/assets')
const only = (ext) => {
  const matches = assets.filter((file) => file.endsWith(ext))
  assert.equal(matches.length, 1, 'Expected one bundle per type')
  return read('dist/assets/' + matches[0])
}
const logo = 'data:image/svg+xml;base64,' + readFileSync('dist/flask.svg').toString('base64')
const js = only('.js')
  .replaceAll('./flask.svg', logo)
  .replace(/<\/script/gi, '<\\/script')
const css = only('.css')
const hash = createHash('sha256').update(js).digest('base64')
const csp = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`
const notices = ['react', 'react-dom', 'scheduler', 'lucide-react', '@fontsource-variable/inter']
  .map((pkg) => pkg + '\n' + read('node_modules/' + pkg + '/LICENSE'))
  .join('\n\n')
const page = read('dist/index.html')
  .replace(
    '<meta charset="UTF-8" />',
    '<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="' + csp + '">',
  )
  .replace('./flask.svg', logo)
  .replace(/<script type="module"[^>]+><\/script>/, () => '<script type="module">' + js + '</script>')
  .replace(/<link rel="stylesheet"[^>]+>/, () => '<style>' + css + '</style>')
  .replace(
    '</body>',
    () => '<!-- Third-party notices\n' + notices.replaceAll('--', '- -') + '-->\n  </body>',
  )
assert.ok(
  page.includes('<script type="module">' + js + '</script>') &&
    page.includes('<style>' + css + '</style>'),
)
assert.ok(page.includes('data:font/woff2') && page.includes("connect-src 'none'"))
const networkOrSecret =
  /127\.0\.0\.1|localhost|:11434|192\.168\.|\.local\b[/:]|sk-[a-zA-Z0-9_-]{30,}|BEGIN PRIVATE KEY|VITE_\w+|<script[^>]* src=|<link[^>]* href="(?!data:)|\burl\((?!["']?(?:data:|#))|\bfetch\s*\(|XMLHttpRequest|WebSocket\s*\(/i
assert.ok(!networkOrSecret.test(page), 'Unexpected runtime dependency or secret pattern')
assert.deepEqual(assets.map((n) => n.split('.').pop()).sort(), ['css', 'js'])
assert.deepEqual(readdirSync('dist').sort(), ['assets', 'flask.svg', 'index.html'])
writeFileSync('dist/index.html', page)
console.log('Offline dist/index.html verified. All runtime assets embedded, connections disabled.')
