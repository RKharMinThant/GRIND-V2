import { useId } from 'react'
import {
  addSet,
  formatLastTime,
  fmtNum,
  removeLastSet,
  removeLiftFromDraft,
  toggleSet,
  updateSet,
  weightStep,
  canTick,
  type SessionDraft,
  type SessionLift,
  type SessionSet,
} from '../../lib/session'
import { Stepper } from './Stepper'

type Props = {
  lift: SessionLift
  onUpdate: (fn: (d: SessionDraft) => SessionDraft) => void
}

function TickIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  )
}

function SetRow({ n, set, prev, lift, onUpdate }: { n: number; set: SessionSet; prev?: { reps: number; weight: number }; lift: SessionLift; onUpdate: Props['onUpdate'] }) {
  const step = weightStep(lift.unit, lift.name)
  const prevText = prev ? (prev.weight > 0 ? `${fmtNum(prev.weight)} × ${prev.reps}` : `${prev.reps} reps`) : '—'
  return (
    <li className="session-set" data-done={set.done}>
      <div className="session-set-meta">
        <span className="session-set-n num" aria-hidden>
          {n}
        </span>
        <span className="session-set-prev num" title="Last time">
          <span className="session-set-prev-label">Prev </span>
          {prevText}
        </span>
      </div>
      <div className="session-set-w">
        <Stepper
          label={`Set ${n} weight, ${lift.unit}`}
          value={set.weight}
          step={step}
          decimal
          onChange={(v) => onUpdate((d) => updateSet(d, lift.key, set.id, { weight: v }, Date.now()))}
        />
      </div>
      <div className="session-set-r">
        <Stepper
          label={`Set ${n} reps`}
          value={set.reps}
          step={1}
          onChange={(v) => onUpdate((d) => updateSet(d, lift.key, set.id, { reps: v }, Date.now()))}
        />
      </div>
      <button
        type="button"
        className="session-tick"
        aria-pressed={set.done}
        aria-label={`Set ${n} done`}
        disabled={!canTick(set)}
        onClick={() => onUpdate((d) => toggleSet(d, lift.key, set.id, Date.now()))}
      >
        <TickIcon />
      </button>
    </li>
  )
}

/** One lift: last time, today's target and why, then the set rows. */
export function LiftBlock({ lift, onUpdate }: Props) {
  const titleId = useId()
  const doneCount = lift.sets.filter((s) => s.done).length
  const target = formatLastTime(lift.suggestion.sets)
  const hasHistory = lift.last.length > 0

  function remove() {
    if (doneCount > 0 && !window.confirm(`Remove ${lift.name}? Its ticked sets will not be saved.`)) return
    onUpdate((d) => removeLiftFromDraft(d, lift.key, Date.now()))
  }

  return (
    <section className="session-lift" aria-labelledby={titleId}>
      <header className="session-lift-head">
        <div className="session-lift-titles">
          <h3 id={titleId} className="session-lift-name">
            {lift.name}
          </h3>
          <p className="label">
            {lift.muscleGroup} · {lift.unit}
          </p>
        </div>
        <span className="session-lift-count num" aria-label={`${doneCount} of ${lift.sets.length} sets done`}>
          {doneCount}/{lift.sets.length}
        </span>
        <button type="button" className="session-icon-btn" aria-label={`Remove ${lift.name}`} onClick={remove}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </header>

      <div className="session-hints">
        <p className="session-last">
          {hasHistory ? (
            <>
              Last time: <span className="num">{formatLastTime(lift.last)}</span>
            </>
          ) : (
            'No history for this lift yet'
          )}
        </p>
        {hasHistory && target && (
          <p className="session-target">
            Today: <span className="num">{target}</span>
          </p>
        )}
        {lift.suggestion.reason && (
          <p className="session-reason" data-up={lift.suggestion.progressed}>
            {lift.suggestion.reason}
          </p>
        )}
      </div>

      <ol className="session-sets">
        {lift.sets.map((s, i) => (
          <SetRow key={s.id} n={i + 1} set={s} prev={lift.last[Math.min(i, lift.last.length - 1)]} lift={lift} onUpdate={onUpdate} />
        ))}
      </ol>

      <div className="session-lift-actions">
        <button type="button" className="session-text-btn" onClick={() => onUpdate((d) => addSet(d, lift.key, Date.now()))}>
          Add set
        </button>
        <button
          type="button"
          className="session-text-btn"
          disabled={lift.sets.length <= 1}
          onClick={() => onUpdate((d) => removeLastSet(d, lift.key, Date.now()))}
        >
          Remove set
        </button>
      </div>
    </section>
  )
}
