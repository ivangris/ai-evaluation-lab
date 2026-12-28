import { useEffect, useState } from 'react'
import { ArrowRight, Route, X } from 'lucide-react'
import { num, type Dataset, type Summary } from './data'
import { canPlan, type fieldOptions } from './fieldPlan'
import { WorkAreas } from './WorkAreas'
import './launch.css'

type Options = ReturnType<typeof fieldOptions>

// Below this width Top services follows the entire map. Move the same action
// above the page content so it stays reachable without a second button.
export function useFieldButtonAtTop() {
  const [query] = useState(() => window.matchMedia('(max-width: 985px)'))
  const [narrow, set] = useState(query.matches)
  useEffect(() => {
    const sync = () => set(query.matches)
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [query])
  return narrow
}

export function FieldButton({ launch, service }: { launch: () => void; service?: string }) {
  return (
    <button
      className="launch-field"
      onClick={launch}
      aria-label="Plan field visits"
      title={service ? 'Open the planner for ' + service : undefined}
    >
      <Route size={17} /> Plan field visits <ArrowRight size={15} />
    </button>
  )
}

type Props = {
  s: Summary
  history?: Dataset
  full: boolean
  onFullChange: (active: boolean) => void
  options: Options
  choose: (name: string) => void
  close: () => void
  clear: () => void
  dates: () => void
}

export function FieldLauncher({
  s,
  history,
  full,
  onFullChange,
  options,
  choose,
  close,
  clear,
  dates,
}: Props) {
  const current = options.find((o) => o.name === s.f.service)
  const blocked = !['total', 'open'].includes(s.f.status)
  return (
    <section className="panel visit-panel field-launcher" aria-label="Field visits">
      <div className="launch-header">
        <h2>
          <Route size={20} />
          Plan field visits
        </h2>
        {options.length > 0 && (
          <label>
            Service
            <select
              aria-label="Field service"
              value={current?.name || ''}
              onChange={(e) => choose(e.target.value)}
            >
              {!current && (
                <option value="" disabled>
                  Choose a service
                </option>
              )}
              {options.map(({ name, open }) => (
                <option key={name} value={name}>
                  {!full && num(open) + ' open · '}
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!full && current && current.open !== current.mapped && (
          <span>
            {num(current.mapped)} of {num(current.open)} open reports mapped
          </span>
        )}
        <button
          aria-label="Close planner"
          title="Close planner"
          className="square launch-close"
          onClick={close}
        >
          <X size={17} />
        </button>
      </div>
      {canPlan(s) ? (
        <WorkAreas s={s} history={history} embedded full={full} onFullChange={onFullChange} />
      ) : (
        <div className="launch-empty" role="status">
          <p>
            {blocked
              ? 'Field visits require open requests. The current status filter excludes them.'
              : !options.length
                ? 'No field services have mapped open requests for these dates and filters.'
                : 'Choose a field service with mapped open requests to plan visits.'}
          </p>
          {(blocked || (!options.length && s.f.group)) && (
            <button className="small" onClick={clear}>
              {blocked ? 'Show open requests' : 'View all groups'}
            </button>
          )}
          {!blocked && !options.length && (
            <button className="small" onClick={dates}>
              Change dates
            </button>
          )}
        </div>
      )}
    </section>
  )
}
