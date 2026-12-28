import assert from 'node:assert/strict'
import test from 'node:test'
import { live, livePeriod, nextLiveCheck } from '../city/data.ts'

const midnight = Date.parse('2026-12-28T07:00:00Z')

test('the same report date is labeled against the city clock, including across years', () => {
  const instant = Date.parse('2027-01-01T06:30:00Z')
  for (const city of ['elpaso', 'sf']) {
    assert.equal(livePeriod(city, '2026-12-31', instant), 'today')
    assert.equal(livePeriod(city, '2026-12-30', instant), 'yesterday')
  }
  for (const city of ['dc', 'austin', 'houston']) {
    assert.equal(livePeriod(city, '2026-12-31', instant), 'yesterday')
    assert.equal(livePeriod(city, '2026-12-30', instant), 'on Dec 30, 2026')
  }
})

test('poll no later than local midnight, including on the 23-hour and 25-hour El Paso days', () => {
  for (const boundary of [
    midnight,
    Date.parse('2026-03-09T06:00:00Z'),
    Date.parse('2026-11-02T07:00:00Z'),
  ]) {
    assert.equal(nextLiveCheck('elpaso', boundary - 300_500), 300_000)
    assert.equal(nextLiveCheck('elpaso', boundary - 112_347), 112_347)
    assert.equal(nextLiveCheck('elpaso', boundary - 1), 1)
    assert.equal(nextLiveCheck('elpaso', boundary), 300_000)
    assert.equal(nextLiveCheck('dc', boundary - 1), 300_000)
  }
})

test('a citywide check crossing midnight keeps its original reporting day and actual receipt time', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: midnight - 250 })
  t.mock.method(globalThis, 'fetch', async (url) => {
    const where = new URL(url).searchParams.get('where')
    assert.ok(where.includes("created_at >= TIMESTAMP '2026-12-27 00:00:00'"))
    assert.ok(where.includes("created_at < TIMESTAMP '2026-12-28 00:00:00'"))
    t.mock.timers.tick(750)
    return Response.json({ count: 63 })
  })
  const result = await live('elpaso', new AbortController().signal)
  assert.equal(result.day, '2026-12-27')
  assert.equal(result.at.toISOString(), '2026-12-28T07:00:00.500Z')
  assert.equal(result.period, 'yesterday')
  assert.equal(result.value, 63)
  t.mock.timers.tick(86_400_000)
  assert.equal(result.period, 'on Dec 27')
  assert.equal(result.at.getTime(), midnight + 500)
})

test('a retained daily result loses the today label when the reporting city changes days', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-07-05T06:59:59Z') })
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json([{ day: '2026-07-04T00:00:00.000', total: '13' }]),
  )
  const result = await live('sf', new AbortController().signal)
  assert.equal(result.period, 'today')
  t.mock.timers.tick(1000)
  assert.equal(result.period, 'yesterday')
  assert.equal(result.day, '2026-07-04')
})

test('an aborted count cannot replace a later request even if the old reply arrives', async (t) => {
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async () => {
    controller.abort()
    return Response.json({ count: 61 })
  })
  await assert.rejects(live('elpaso', controller.signal), { name: 'AbortError' })
  await assert.rejects(live('houston', new AbortController().signal), /Daily export only/)
})
