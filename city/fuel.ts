import type { City } from './data.ts'
export type FuelType = 'gasoline' | 'diesel'
export type Quote = { area: string; date: string; price: number; checked: string; cached: boolean }
export type FuelPrices = { cities: Record<City, Record<FuelType, Quote | null>> }
export type Settings = { type: FuelType; mpg: string; price: string }
export function activeQuote(q: Quote | null | undefined, now: number) {
  if (!q || !Number.isFinite(q.price) || q.price <= 0 || !q.area || !/^\d{4}-\d\d-\d\d$/.test(q.date))
    return
  const age = now - Date.parse(q.date)
  if (age >= 0 && age < 15 * 86400000 && new Date(q.date).toISOString().slice(0, 10) === q.date) return q
}
export function fuelEstimate(meters: number, mpg: number, price?: number) {
  if (!Number.isFinite(meters) || !Number.isFinite(mpg) || mpg < 1 || mpg > 200) return
  const gallons = meters / 1609.344 / mpg
  return {
    gallons,
    dollars: price && Number.isFinite(price) && price > 0 && price <= 100 ? gallons * price : undefined,
  }
}
export type FuelInput = { type: FuelType; mpg: number; price?: number; source: string }
export function fuelCsv(csv: string, meters: number, options: FuelInput) {
  const est = fuelEstimate(meters, options.mpg, options.price)
  if (!est) return csv
  const fields = [
    options.type,
    options.mpg,
    est.dollars != null ? options.price : '',
    '"' + options.source.replace(/^\s*[=+@-]/, "'$&").replaceAll('"', '""') + '"',
    est.gallons.toFixed(5),
    est.dollars?.toFixed(4) ?? '',
  ]
  return (
    csv
      .trimEnd()
      .split(/\r?\n/)
      .map((line, i, all) =>
        i === 0
          ? line +
            ',Fuel type,Assumed US MPG,USD per gallon,Fuel price source,Estimated US gallons saved,Estimated fuel USD saved'
          : i === all.length - 1
            ? line + ',' + fields.join(',')
            : line + ',,,,,,',
      )
      .join('\r\n') + '\r\n'
  )
}
