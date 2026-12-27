import { iso } from './data.ts'
import { holidays, type Station } from './findings.ts'

export const thresholds = [0.1, 0.25, 0.5]
export const lags = [-1, 0, 1, 2, 3]
export const minimumPairs = 5
export const maxWeeks = 8
type Day = { date: string; n: number }
type Pair = { wet: Day[]; dry: Day[]; precipitation: number }

function aggregate(pairs: Pair[], i: number) {
  if (pairs.length < minimumPairs) return null
  const wet = pairs.reduce((sum, x) => sum + x.wet[i].n, 0) / pairs.length
  const dry = pairs.reduce((sum, x) => sum + x.dry[i].n, 0) / pairs.length
  const gaps = pairs.map((x) => x.wet[i].n - x.dry[i].n).sort((a, b) => a - b)
  const middle = Math.floor(gaps.length / 2)
  const median = (gaps[middle] + gaps[Math.floor((gaps.length - 1) / 2)]) / 2
  return { wet, dry, median, higher: gaps.filter((n) => n > 0).length }
}

// Pair on calendar and weather only. Request values cannot affect inclusion or assignment.
export function weatherLag(days: Day[], observations: Station['observations'], threshold: number) {
  if (!(threshold > 0 && Number.isFinite(threshold)))
    throw Error('Precipitation threshold must be positive')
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
  // The four-day separation keeps all five-day windows (day -1 to +3) disjoint.
  // Look back on both sides of each pair to avoid assigning a post-storm day as dry.
  function eligible(index: number) {
    if (index < 4 || index + 3 >= days.length) return 'incomplete'
    for (let k = index - 4; k <= index + 3; k++) {
      if (amounts[k] === null || days[k].date !== iso(days[index].date, k - index)) return 'incomplete'
    }
    for (let k = index - 4; k < index; k++) if (qualifies(k)) return 'repeat'
    if (lags.some((offset) => calendar[days[index + offset].date])) return 'holiday'
    return null
  }
  const pairs: Pair[] = []
  const excluded = { incomplete: 0, repeat: 0, holiday: 0, unmatched: 0 }
  const used = new Set<number>()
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
    for (let week = 1; week <= maxWeeks; week++) {
      const j = i - 7 * week
      if (j < 4) break
      if (days[j].date !== iso(days[i].date, -7 * week) || eligible(j)) continue
      // A trace is evidence of precipitation, never an observed zero.
      if (lags.some((k) => amounts[j + k] !== 0 || used.has(j + k))) continue
      for (const k of lags) {
        used.add(i + k)
        used.add(j + k)
      }
      pairs.push({
        wet: days.slice(i - 1, i + 4),
        dry: days.slice(j - 1, j + 4),
        precipitation: amounts[i] as number,
      })
      paired = true
      break
    }
    if (!paired) excluded.unmatched++
  }
  return {
    pairs,
    candidates,
    excluded,
    missing: amounts.filter((x) => x === null).length,
    series: lags.map((lag, i) => ({ lag, average: aggregate(pairs, i) })),
  }
}
