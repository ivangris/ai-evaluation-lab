import { districtCounts, numbers, type AreaReport } from './areas.ts'
import districtCensus from './districtPopulation.json' with { type: 'json' }

export const census = districtCensus
const residents: Record<number, number> = census.population
export type Measure = 'demand' | 'closed'

/** The seven-district comparison is a pooled rate, never an average of district rates. */
export function districtRates(data: AreaReport, measure: Measure) {
  const {
    citywide: { d, f },
    selected,
  } = data
  const closed = measure === 'closed'
  const reported = closed ? districtCounts(d, { ...f, status: 'closed' }) : data.counts
  const base = closed ? districtCounts(d, { ...f, status: 'total' }) : residents
  const rate = (n: number, d: number) => (d ? ((closed ? 100 : 10000) * n) / d : null)
  const rows = numbers.map((id) => ({
    id,
    count: reported[id],
    base: base[id],
    value: rate(reported[id], base[id]),
  }))
  const local = rows[selected - 1]
  const all = rows.reduce(
    (totals, row) => ({ count: totals.count + row.count, base: totals.base + row.base }),
    { count: 0, base: 0 },
  )
  const other = rate(all.count - local.count, all.base - local.base)
  const gap = local.value == null || other == null ? null : local.value - other
  return { rows, local, other, gap, max: closed ? 100 : Math.max(...rows.map((row) => row.value ?? 0)) }
}
