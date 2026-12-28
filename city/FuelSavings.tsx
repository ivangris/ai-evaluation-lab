import { useState, useEffect } from 'react'
import { Fuel } from 'lucide-react'
import { type Summary, dateLabel } from './data'
import {
  fuelEstimate,
  fuelCsv,
  activeQuote,
  type Settings,
  type FuelPrices,
  type FuelType,
} from './fuel'

export function useFuel(s: Summary, meters?: number) {
  const [prices, receive] = useState<FuelPrices>()
  const key = 'cityscope-fuel:' + s.d.city + ':' + s.f.service
  const [settings, edit] = useState<Settings>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) || 'null')
      if (stored && ['gasoline', 'diesel'].includes(stored.type) && typeof stored.mpg === 'string')
        return { type: stored.type, mpg: stored.mpg, price: '' }
    } catch {}
    return { type: 'gasoline', mpg: '15', price: '' }
  })
  useEffect(() => {
    if (meters === undefined || prices) return
    const controller = new AbortController()
    fetch('./context/fuel.json', { signal: controller.signal, cache: 'no-cache' })
      .then((x) => (x.ok ? x.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && data?.cities) receive(data)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [meters === undefined, prices])
  function update(change: Partial<Settings>) {
    const next = { ...settings, ...change }
    edit(next)
    try {
      if (+next.mpg >= 1 && +next.mpg <= 200)
        localStorage.setItem(key, JSON.stringify({ type: next.type, mpg: next.mpg }))
    } catch {}
  }
  const { type, mpg } = settings
  const quote = activeQuote(prices?.cities[s.d.city]?.[type], Date.now())
  const [manual, setManual] = useState(false)
  const value = manual ? settings.price : quote?.price.toFixed(3) || ''
  const price = Number(value)
  const diff = meters === undefined ? undefined : fuelEstimate(meters, Number(mpg), price)
  const mode =
    !diff || Math.abs(diff.gallons) < 0.0005
      ? 'Estimated fuel change'
      : diff.gallons > 0
        ? 'Estimated fuel saved'
        : 'Estimated extra fuel'
  const amount = diff?.dollars == null ? undefined : Math.abs(diff.dollars)
  const source = manual
    ? 'Entered price'
    : quote
      ? 'EIA ' + quote.area.replaceAll(',', ' ') + ' ' + quote.date
      : 'No price'
  const card =
    meters === undefined ? null : (
      <div className="fuel-strip">
        <div className="fuel-title">
          <Fuel size={18} />
          <div>
            <span>{mode}</span>
            <b aria-live="polite">
              {diff ? (
                <>
                  {Math.abs(diff.gallons).toFixed(3)} gal
                  {amount != null && (
                    <> · {amount > 0 && amount < 0.005 ? '< $0.01' : '$' + amount.toFixed(2)}</>
                  )}
                </>
              ) : (
                'Enter 1–200 MPG'
              )}
            </b>
          </div>
        </div>
        <div className="fuel-adjust">
          <label>
            Fuel
            <select
              aria-label="Fuel type"
              value={type}
              onChange={(e) => {
                setManual(false)
                update({ type: e.target.value as FuelType, price: '' })
              }}
            >
              <option value="gasoline">Regular</option>
              <option value="diesel">Diesel</option>
            </select>
          </label>
          <label>
            Assumed MPG
            <input
              type="number"
              aria-label="Assumed MPG"
              min="1"
              max="200"
              step="any"
              value={mpg}
              onChange={(e) => update({ mpg: e.target.value })}
            />
          </label>
          <label>
            $/gal
            <input
              aria-label="Price per gallon"
              type="number"
              inputMode="decimal"
              value={value}
              step="0.001"
              min="0.001"
              max="100"
              placeholder="Price"
              onChange={(e) => {
                setManual(true)
                update({ price: e.target.value })
              }}
            />
          </label>
        </div>
        <div className="fuel-origin">
          {manual && (!price || price > 100 || price < 0)
            ? 'Enter a price above $0 and up to $100. '
            : manual
              ? 'Custom price · '
              : null}
          {manual && quote ? (
            <button onClick={() => setManual(false)}>Use EIA rate</button>
          ) : !manual && quote ? (
            <>
              <a href="https://www.eia.gov/petroleum/gasdiesel/" rel="noreferrer" target="_blank">
                EIA · {quote.area}
              </a>
              <span>{dateLabel(quote.date, true)} · Weekly average</span>
            </>
          ) : !manual ? (
            'Enter a local price for cost estimates.'
          ) : null}
        </div>
      </div>
    )
  return {
    card,
    exportCsv: (csv: string) =>
      meters === undefined ? csv : fuelCsv(csv, meters, { type, mpg: Number(mpg), price, source }),
  }
}
