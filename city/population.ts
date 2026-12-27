import type { City } from './data.ts'

// Census Population Estimates Program, Vintage 2025, July 1 resident estimates.
// SUMLEV 162, POPESTIMATE2025 in sub-est2025.csv (state + place FIPS below).
// https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/cities/totals/sub-est2025.csv
export const populationYear = 2025
export function rankFlip(a: City, n: number, b: City, m: number) {
  const delta = per10k(n, a) - per10k(m, b)
  if ((n - m) * delta >= 0 || Math.abs(delta) < 0.01) return null
  return n > m ? { volume: a, rate: b } : { volume: b, rate: a }
}
export const per10k = (n: number, city: City) => (10000 * n) / population[city]
export const rateLabel = (n: number, city: City) => {
  const rate = per10k(n, city)
  return rate > 0 && rate < 0.01
    ? '<0.01'
    : rate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
export const populationUrl =
  'https://www.census.gov/data/datasets/time-series/demo/popest/2020s-total-cities-and-towns.html'
export const population: Record<City, number> = {
  dc: 693_645, // 11-50000
  elpaso: 683_012, // 48-24000
  houston: 2_397_315, // 48-35000
  austin: 1_002_632, // 48-05000
  sf: 826_079, // 06-67000
}
