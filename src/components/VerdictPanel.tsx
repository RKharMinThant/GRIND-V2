import { useId, useState, type ReactNode } from 'react'
import type { Verdict } from '../lib/verdict'

type Props = {
  verdict: Verdict
  /** Name of the template the Start button will open; shown as "Next up" and names the button */
  nextName: string | null
  onStart: () => void
  onRestDay: () => Promise<void>
  onViewLog: () => void
  /** Activity rings drawn on the right of the headline */
  rings?: ReactNode
}

const MAX_NAME = 18
/** These already have their own row under Summary, so the lead block does not repeat them */
const IN_ROWS = new Set(['Readiness', 'Sleep', 'Week'])

/** The day's call: one verdict, why, and the one action that follows. */
export function VerdictPanel({ verdict, nextName, onStart, onRestDay, onViewLog, rings }: Props) {
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const { kind } = verdict
  const startLabel = nextName && nextName.length <= MAX_NAME ? `Start ${nextName}` : 'Start workout'
  const extras = verdict.factors.filter((f) => !IN_ROWS.has(f.label))

  async function rest() {
    if (busy) return
    setBusy(true)
    try {
      await onRestDay()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="lead" data-kind={kind} aria-labelledby={titleId}>
      <div className="lead-top">
        <div className="lead-copy">
          <p className="lead-label">Today&rsquo;s call</p>
          <h2 id={titleId} className="lead-title">
            {verdict.title}
          </h2>
          <p className="lead-reason">{verdict.reason}</p>
        </div>
        {rings && <div className="lead-rings">{rings}</div>}
      </div>

      {extras.length > 0 && (
        <p className="lead-stats" aria-label="What this is based on">
          {extras.map((f) => (
            <span key={f.label}>
              {f.label} <b>{f.value}</b>
            </span>
          ))}
        </p>
      )}

      {nextName && kind !== 'done' && kind !== 'rest' && <p className="lead-stats">Next up: {nextName}</p>}

      <div className="lead-actions">
        {kind === 'done' ? (
          <button type="button" className="lead-link lead-link--accent" onClick={onViewLog}>
            View workout
          </button>
        ) : kind === 'rest' ? (
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void rest()} disabled={busy}>
              {busy ? 'Logging…' : 'Log rest day'}
            </button>
            <button type="button" className="lead-link" onClick={onStart}>
              Train anyway
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={onStart}>
              {startLabel}
            </button>
            <button type="button" className="lead-link" onClick={() => void rest()} disabled={busy}>
              {busy ? 'Logging…' : 'Log rest day'}
            </button>
          </>
        )}
      </div>
    </section>
  )
}
