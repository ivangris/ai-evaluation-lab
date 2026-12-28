import { iso, type City } from './data.ts'
import { holidays, type Station } from './findings.ts'

// Match published service names exactly. Billing, traffic signals, etc. aren't rain scenarios.
const vegetation = {
  elpaso: 'Overgrown Grass/Weeds/Trash',
  houston: 'Weeds/Trash/Stagnant Water on Property',
  dc: 'Grass and Weeds Mowing',
}
export const rainServices: Record<City, string[]> = {
  elpaso: ['Pothole', vegetation.elpaso],
  houston: ['Drainage', 'Flooding', 'Pothole', vegetation.houston],
  austin: [
    'TPW - Pothole Repair',
    'WPD - Storm Drain Services',
    'WPD - Flooding Current',
    'WPD - Channels/Creek/Drainage Issues',
  ],
  dc: ['Pothole', 'DC Water - Customer Flooding', vegetation.dc],
  sf: ['Street Defect', 'Sewer'],
}
export const isRainService = (city: City, service: string) => rainServices[city].includes(service)
export const thresholds = [0.1, 0.25, 0.5]
export const lags = [0, 1, 2, 3]
export const minimumPairs = 5
export const maxWeeks = 8
type Day = { date: string; n: number }
type Pair = { wet: Day[]; dry: Day[]; precipitation: number }

function aggregate(pairs: Pair[], i: number) {
  if (pairs.length < minimumPairs) return null
  const wet = pairs.reduce((sum, x) => sum + x.wet[i].n, 0) / pairs.length
  const dry = pairs.reduce((sum, x) => sum + x.dry[i].n, 0) / pairs.length
  const gaps = pairs.map((x) => x.wet[i].n - x.dry[i].n).sort((a, b) => a - b)
  return {
    wet,
    dry,
    difference: gaps.reduce((sum, n) => sum + n, 0) / pairs.length,
    higher: gaps.filter((n) => n > 0).length,
    low: gaps[0],
    high: gaps[gaps.length - 1],
  }
}

export function weatherLag(
  days: Day[],
  observations: Station['observations'],
  threshold: number,
  service = '',
) {
  if (!(threshold > 0 && Number.isFinite(threshold)))
    throw Error('Precipitation threshold must be positive')
  // Keep the same events for every displayed day. If weeklong dry comparisons
  // are too sparse for vegetation, use the standard horizon and show the shortfall.
  const week = Object.values(vegetation).includes(service)
    ? matchEvents(days, observations, threshold, 7)
    : null
  const result =
    week && week.pairs.length >= minimumPairs ? week : matchEvents(days, observations, threshold, 3)
  return { ...result, weekCount: week?.pairs.length }
}

// Pair on calendar and weather only. Request values cannot affect inclusion or assignment.
function matchEvents(
  days: Day[],
  observations: Station['observations'],
  threshold: number,
  horizon: 3 | 7,
) {
  const calendar: Record<string, string> = {}
  const years = new Set(days.map(({ date }) => Number(date.slice(0, 4))))
  for (const y of years) Object.assign(calendar, holidays(y))
  const amounts = days.map(({ date }) => {
    const x = observations[date]
    return x === 'T' || (typeof x === 'number' && Number.isFinite(x) && x >= 0) ? x : null
  })
  const qualifies = (index: number) => {
    const x = amounts[index]
    return typeof x === 'number' && x >= threshold
  }
  const offsets = horizon === 7 ? [...lags, 7] : lags
  // Include the previous day in the weather checks, even though reports start on day zero.
  const window = Array.from({ length: horizon + 2 }, (_, i) => i - 1)
  const used = new Set<number>()
  function eligible(index: number) {
    if (index < 4 || index + horizon >= days.length) return 'incomplete'
    for (let k = index - 4; k <= index + horizon; k++) {
      if (amounts[k] === null || days[k].date !== iso(days[index].date, k - index)) return 'incomplete'
    }
    for (let k = index - 4; k < index; k++) if (qualifies(k)) return 'repeat'
    if (window.some((offset) => used.has(index + offset))) return 'overlap'
    if (window.some((offset) => calendar[days[index + offset].date])) return 'holiday'
    return null
  }
  const pairs: Pair[] = []
  const excluded = { incomplete: 0, repeat: 0, overlap: 0, holiday: 0, unmatched: 0 }
  let candidates = 0
  for (let i = 0; i < days.length; i++) {
    if (!qualifies(i)) continue
    candidates++
    const reason = eligible(i)
    if (reason) {
      excluded[reason]++
      continue
    }
    let paired = false
    for (let week = Math.ceil(window.length / 7); week <= maxWeeks; week++) {
      const j = i - 7 * week
      if (j < 4) break
      if (days[j].date !== iso(days[i].date, -7 * week) || eligible(j)) continue
      // A trace is evidence of precipitation, never an observed zero.
      if (window.some((k) => amounts[j + k] !== 0)) continue
      for (const k of window) {
        used.add(i + k)
        used.add(j + k)
      }
      pairs.push({
        wet: offsets.map((k) => days[i + k]),
        dry: offsets.map((k) => days[j + k]),
        precipitation: amounts[i] as number,
      })
      paired = true
      break
    }
    if (!paired) excluded.unmatched++
  }
  return {
    pairs,
    horizon,
    candidates,
    excluded,
    missing: amounts.filter((x) => x === null).length,
    series: offsets.map((lag, i) => ({ lag, average: aggregate(pairs, i) })),
  }
}
