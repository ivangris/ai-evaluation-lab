import { iso, type City } from './data.ts'

// Append-only service index. The empty name at index 0 denotes all requests.
// Each prediction row stores the index followed by seven exact eighths of a
// report, because version 1 uses eight matching weekdays per prediction.
export type ForecastHistory = {
  schema: 1
  cities: Record<
    City,
    {
      services: string[]
      issues: {
        version: string
        issued: string
        checked: string
        day: string
        through: string
        eighths: number[][]
      }[]
      outcomes: { date: string; verified: string; counts: number[] }[]
    }
  >
}

export type ForecastRow = {
  version: string
  issued: string
  issuedDay: string
  through: string
  lead: number
  date: string
  predicted: number
  actual: number | null
  verified: string | null
}

export function forecastRows(
  history: ForecastHistory | undefined,
  city: City,
  service = '',
): ForecastRow[] {
  const data = history?.schema === 1 ? history.cities?.[city] : undefined
  if (!Array.isArray(data?.services) || !Array.isArray(data?.issues) || !Array.isArray(data?.outcomes))
    return []
  const index = data.services.indexOf(service)
  if (index < 0) return []
  const outcomes = new Map(data.outcomes.map((item) => [item.date, item]))
  const rows: ForecastRow[] = []
  for (let i = data.issues.length - 1; i >= 0; i--) {
    const { version, issued, day, through, eighths } = data.issues[i]
    const values = eighths.find((row) => row[0] === index)
    if (!values) continue
    for (let lead = 1; lead <= 7; lead++) {
      const date = iso(day, lead)
      const outcome = outcomes.get(date)
      rows.push({
        version,
        issued,
        issuedDay: day,
        through,
        lead,
        date,
        predicted: values[lead] / 8,
        actual: outcome?.counts[index] ?? null,
        verified: outcome?.verified ?? null,
      })
    }
  }
  return rows
}
