import { useId, useState } from 'react'
import type { Verdict } from '../lib/verdict'

type Props = {
  verdict: Verdict
  /** Name of the template the Start button will open; shown as "Next up" and names the button */
  nextName: string | null
  onStart: () => void
  onRestDay: () => Promise<void>
  onViewLog: () => void
}

const MAX_NAME = 18

/** The day's call: one verdict, the numbers behind it, and the one action that follows. */
export function VerdictPanel({ verdict, nextName, onStart, onRestDay, onViewLog }: Props) {
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const { kind } = verdict
  const startLabel = nextName && nextName.length <= MAX_NAME ? `Start ${nextName}` : 'Start workout'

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
    <section className="verdict" data-kind={kind} aria-labelledby={titleId}>
      <p className="label verdict-label">Today&rsquo;s call</p>
      <h2 id={titleId} className="verdict-title">
        {verdict.title}
      </h2>
      <p className="verdict-reason">{verdict.reason}</p>

      {verdict.factors.length > 0 && (
        <ul className="verdict-factors" aria-label="What this is based on">
          {verdict.factors.map((f) => (
            <li key={f.label} className="verdict-chip" data-tone={f.tone}>
              <span className="verdict-chip-label">{f.label}</span>
              <span className="verdict-chip-value">{f.value}</span>
            </li>
          ))}
        </ul>
      )}

      {nextName && kind !== 'done' && kind !== 'rest' && <p className="verdict-next">Next up: {nextName}</p>}

      <div className="verdict-actions">
        {kind === 'done' ? (
          <button type="button" className="btn btn-primary" onClick={onViewLog}>
            View log
          </button>
        ) : kind === 'rest' ? (
          <>
            <button type="button" className="btn btn-primary" onClick={() => void rest()} disabled={busy}>
              {busy ? 'Logging…' : 'Log rest day'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onStart}>
              Train anyway
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-primary" onClick={onStart}>
              {startLabel}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void rest()} disabled={busy}>
              {busy ? 'Logging\u2026' : 'Log rest day'}
            </button>
          </>
        )}
      </div>
    </section>
  )
}
