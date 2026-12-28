import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { ids, initial, summarize } from '../city/data.ts'
import { fieldOptions, canPlan } from '../city/fieldPlan.ts'

test('field picker follows dates, group and status and excludes services with only unmapped open records', () => {
  const d = {
    city: 'elpaso',
    start: '2026-01-01',
    grid: [31, -106, 0.0045, 0.0053],
    types: [
      ['Pothole', 'Street'],
      ['Graffiti', 'Grounds'],
      ['Noise Complaint', 'Other'],
      ['Traffic Signal', 'Street'],
    ],
    days: [
      [0, 1, 1, 3, 1, 5, 0, -1, -1, 0, 6, 0, 1, 3, 5, 4, 2, 0, 2, 1, 1, 0, 40, 0, 3, -1, -1, 0, 12, 0],
      [3, 1, 1, 0, 4, 1],
    ],
  }
  const options = (f) => fieldOptions(summarize(d, { ...initial, start: 0, end: 0, ...f }))
  const pothole = { name: 'Pothole', open: 7, mapped: 1 }
  const graffiti = { name: 'Graffiti', open: 2, mapped: 2 }
  assert.deepEqual(options({ service: 'Pothole' }), [graffiti, pothole])
  assert.deepEqual(options({ status: 'open', group: 'Street' }), [pothole])
  assert.deepEqual(options({ start: 1, end: 1 }), [{ name: 'Traffic Signal', open: 4, mapped: 4 }])
  assert.deepEqual(options({ group: 'Other' }), [])
  for (const status of ['closed', 'other']) assert.deepEqual(options({ status }), [])
})

test('all published picker choices and counts match the actual mapped open records used by the planner', () => {
  for (const id of ids) {
    const d = JSON.parse(gunzipSync(readFileSync('city/public/data/' + id + '.bin')))
    const options = fieldOptions(summarize(d, initial))
    for (const [i, choice] of options.entries()) {
      const s = summarize(d, { ...initial, service: choice.name })
      assert.ok(canPlan(s))
      assert.equal(choice.open, s.total.open)
      assert.equal(
        choice.mapped,
        s.cells.reduce((sum, cell) => sum + cell.open, 0),
      )
      if (i) assert.ok(options[i - 1].mapped >= choice.mapped)
    }
  }
})
