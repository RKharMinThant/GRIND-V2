import { friendlyUpdatedAt } from '../lib/dates'
import { compareTrackedLift, formatLiftLine, formatSetsDetail, getLiftSets } from '../lib/overload'
import type { TrackedLift } from '../types/database'

type Props = {
  byMuscle: { group: string; lifts: TrackedLift[] }[]
  liftsLoading?: boolean
  onOpenAdd: (group?: string) => void
  /** Open the progress detail sheet for a lift */
  onOpenLift: (lift: TrackedLift) => void
  /** Open the templates sheet */
  onOpenTemplates?: () => void
}

/** The lift board: tracked exercises grouped by muscle, with add and open-progress actions. */
export function LiftBoard({ byMuscle, liftsLoading, onOpenAdd, onOpenLift, onOpenTemplates }: Props) {
  const totalLifts = byMuscle.reduce((n, g) => n + g.lifts.length, 0)

  return (
    <div className="progress-col progress-col--lifts">
      <div className="section-header lifts-header">
        <span>Lifts</span>
        <span className="lifts-head-right">
          {totalLifts > 0 && (
            <span className="lifts-count">
              {totalLifts} exercise{totalLifts === 1 ? '' : 's'}
            </span>
          )}
          {onOpenTemplates && (
            <button type="button" className="section-link" onClick={onOpenTemplates}>
              Templates
            </button>
          )}
          {totalLifts > 0 && (
            <button type="button" className="section-link" onClick={() => onOpenAdd()}>
              Add lift
            </button>
          )}
        </span>
      </div>

      {liftsLoading && totalLifts === 0 ? (
        <div className="progress-empty">
          <div className="spinner" />
          <p className="t-subhead">Loading…</p>
        </div>
      ) : byMuscle.length === 0 ? (
        <div className="progress-empty">
          <div className="progress-empty-icon" aria-hidden>
            <DumbbellIcon />
          </div>
          <p className="progress-empty-title t-title3">No lifts yet</p>
          <p className="progress-empty-copy t-subhead">
            Add an exercise with sets, reps, and weight. Group by muscle so you can track progressive
            overload over time.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => onOpenAdd()}>
            Add your first lift
          </button>
        </div>
      ) : (
        byMuscle.map(({ group, lifts }) => (
          <section key={group} className="muscle-group">
            <div className="section-header section-header--group">
              <h3>{group}</h3>
              <button
                type="button"
                className="muscle-group-add"
                aria-label={`Add ${group} exercise`}
                onClick={() => onOpenAdd(group)}
              >
                Add
              </button>
            </div>
            <div className="list-group">
              {lifts.map((lift) => {
                const { status, deltaLabel, arrow } = compareTrackedLift(lift)
                const updated = friendlyUpdatedAt(lift.updated_at)
                const line = getLiftSets(lift).length
                  ? formatSetsDetail(getLiftSets(lift), lift.unit)
                  : formatLiftLine(lift)
                return (
                  <button
                    type="button"
                    key={lift.id}
                    className={`list-row list-row--nav muscle-lift-row status-${status}`}
                    onClick={() => onOpenLift(lift)}
                  >
                    <span className="muscle-lift-main">
                      <span className="muscle-lift-name">{lift.exercise_name}</span>
                      <span className="muscle-lift-nums">{line}</span>
                      {updated && <span className="muscle-lift-updated">Updated {updated}</span>}
                    </span>
                    <span className={`lift-trend status-${status}`}>
                      <span className="lift-trend-arrow" aria-hidden>
                        {arrow}
                      </span>
                      <span className="lift-trend-label num">{deltaLabel}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        ))
      )}
    </div>
  )
}

function DumbbellIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
    </svg>
  )
}
