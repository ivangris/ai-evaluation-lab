import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readRequests, labelSheet, snapshot } from '../src/local/import.mjs'
import { csv } from '../src/csv.mjs'
import { readFileSync } from 'node:fs'
const sample =
  'id,text,split,urgent,rationale\na,"A, B",dev,1,"two\nlines"\nb,"A ""quoted"" note",test,0,'
test('CSV reads UTF-8 BOM, quoted newlines, escaped quotes and label sheet round trip', () => {
  const rows = readRequests('\uFEFF' + sample)
  assert.equal(rows[0].rationale, 'two\nlines')
  assert.equal(rows[1].text, 'A "quoted" note')
  assert.deepEqual(readRequests(labelSheet(rows)), rows)
  assert.match(csv([['=2+3', '   @abc']]), /"'=2\+3","'   @abc"/)
})
test('blank references require review and no partial or corrupt scoring is publishable', () => {
  const rows = readRequests('text,split,id\nOne,dev,a\nTwo,test,b')
  assert.equal(rows[0].urgent, null)
  const scores = [
    { id: 'a', score: 25, baseline: 0 },
    { id: 'b', score: 80, baseline: 100 },
  ]
  assert.throws(() => snapshot(rows, scores))
  const labeled = readRequests(sample)
  for (const bad of [
    [],
    scores.slice(1),
    scores.slice().reverse(),
    [scores[0], { ...scores[1], score: 101 }],
  ])
    assert.throws(() => snapshot(labeled, bad))
  const result = snapshot(labeled, scores)
  assert.deepEqual(Object.keys(result.requests[1]), ['id', 'text', 'split'])
  assert.deepEqual(result.runs[0].predictions[0], { id: 'a', score: 0 })
  assert.deepEqual(result.runs[1].predictions[0], { id: 'a', score: 25 })
})
test('rejects duplicate IDs or text, missing splits, extra columns and ambiguous labels', () => {
  for (const invalid of [
    '',
    'id,text,split,extra\n1,a,dev,z\n2,b,test,y',
    'id,text,text,split',
    'id,text,split\n1,"open,dev',
    ...[
      'a,two,test,0',
      'b,ONE,test,0',
      'b,two,dev,1',
      'b,two,test,yes',
      'b,two,eval,1',
      'b,,test,1',
    ].map((s) => 'id,text,split,urgent\na,one,dev,1\n' + s),
  ])
    assert.throws(() => readRequests(invalid))
})
test('real municipal sample uses blank human labels and distinct text', () => {
  const rows = readRequests(readFileSync('examples/municipal/requests.csv', 'utf8'))
  assert.ok(rows.length > 0 && rows.every((r) => r.urgent === null))
})
