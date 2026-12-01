import { useEffect, useId, useRef } from 'react'
import {
  durationLabel,
  sessionDurationMin,
  sessionTitle,
  sessionTotals,
  type SessionDraft,
  type SessionPr,
} from '../../lib/session'
import type { WeightUnit } from '../../lib/strength'

export type SaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'error'; message: string }
  | { status: 'partial'; failed: string[] }
  | { status: 'saved'; partial?: false }

type Props = {
  draft: SessionDraft
  now: number
  weightUnit: WeightUnit
  /** null while history loads */
  prs: SessionPr[] | null
  save: SaveState
  /** Lifts that were deleted mid-session and so were not updated */
  skipped?: string[]
  /** The log row exists: the session can only finish saving its lifts, not be edited or discarded */
  logSaved?: boolean
  /** Save is unavailable for now (tracked lifts still loading) */
  saveDisabled?: boolean
  unticked: number
  onNotes: (v: string) => void
  onBack: () => void
  onSave: () => void
  onDiscard: () => void
  onShare: () => void
  onDone: () => void
}

function Tile({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="session-tile">
      <p className="label">{label}</p>
      <p className="session-tile-value num">
        {value}
        {unit && <span className="unit"> {unit}</span>}
      </p>
    </div>
  )
}

/** Finish screen: the numbers, PRs, optional notes, then Save. After saving: share or done. */
export function SessionSummary({ draft, now, weightUnit, prs, save, skipped = [], logSaved = false, saveDisabled = false, unticked, onNotes, onBack, onSave, onDiscard, onShare, onDone }: Props) {
  const titleId = useId()
  const ref = useRef<HTMLDivElement>(null)
  const saved = save.status === 'saved'
  const locked = logSaved && !saved
  const busy = save.status === 'saving'
  const min = sessionDurationMin(draft, now)
  const totals = sessionTotals(draft, weightUnit)
  const nothing = totals.sets === 0

  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    const shell = document.querySelector('.app-shell')
    shell?.setAttribute('inert', '')
    return () => shell?.removeAttribute('inert')
  }, [])

  const hours = Math.floor(min / 60)
  const duration = hours > 0 ? `${hours}:${String(min % 60).padStart(2, '0')}` : String(min)

  return (
    <div className="session" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="session-head">
        {!saved && !locked ? (
          <button type="button" className="session-icon-btn" aria-label="Back to workout" onClick={onBack} disabled={busy}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="m15 6-6 6 6 6" />
            </svg>
          </button>
        ) : (
          <span className="session-icon-spacer" aria-hidden />
        )}
        <div className="session-head-main">
          <h2 id={titleId} className="session-title">
            {saved ? 'Workout saved' : 'Finish workout'}
          </h2>
          <p className="session-sub">{sessionTitle(draft)}</p>
        </div>
        <span className="session-icon-spacer" aria-hidden />
      </header>

      <div className="session-body" ref={ref} tabIndex={-1}>
        <div className="session-col session-col--summary">
          <div className="session-tiles">
            <Tile label="Duration" value={duration} unit={hours > 0 ? 'h:mm' : 'min'} />
            <Tile label="Volume" value={totals.volume.toLocaleString('en-US')} unit={weightUnit} />
            <Tile label="Sets done" value={String(totals.sets)} />
          </div>

          <section className="session-prs" aria-label="Personal records" aria-busy={prs === null}>
            <h3 className="label">Personal records</h3>
            {prs === null ? (
              <p className="session-note">Checking your history.</p>
            ) : prs.length === 0 ? (
              <p className="session-note">{nothing ? 'Tick some sets to log a session.' : 'No new records this time. The work still counts.'}</p>
            ) : (
              <ul className="session-pr-list">
                {prs.map((p) => (
                  <li key={p.liftKey} className="session-pr">
                    <span className="session-pr-badge">PR</span>
                    <span className="session-pr-main">
                      <span className="session-pr-name">{p.liftName}</span>
                      <span className="session-pr-detail num">{p.labels.join(' · ')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {!saved && !locked && unticked > 0 && !nothing && (
            <p className="session-note">
              {unticked} {unticked === 1 ? 'set is' : 'sets are'} not ticked and will not be saved.
            </p>
          )}

          {!saved && !locked && (
            <div className="field session-notes">
              <label htmlFor="session-notes">Notes (optional)</label>
              <textarea
                id="session-notes"
                value={draft.notes}
                onChange={(e) => onNotes(e.target.value)}
                placeholder="How it felt, what to change next time"
                disabled={busy}
              />
            </div>
          )}

          {save.status === 'error' && (
            <div className="sheet-error" role="alert">
              {save.message}
            </div>
          )}
          {saved && skipped.length > 0 && (
            <p className="session-note">
              {skipped.join(', ')} {skipped.length === 1 ? 'was' : 'were'} removed from your lifts, so {skipped.length === 1 ? 'it was' : 'they were'} not updated.
            </p>
          )}
          {save.status === 'partial' && (
            <div className="sheet-error" role="alert">
              The workout was saved, but {save.failed.join(', ')} could not be updated. Try again.
            </div>
          )}

          <div className="session-actions">
            {saved ? (
              <>
                <button type="button" className="btn btn-primary btn-lg btn-full" onClick={onDone}>
                  Done
                </button>
                <button type="button" className="btn btn-ghost btn-lg btn-full" onClick={onShare}>
                  Share workout
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-primary btn-lg btn-full" onClick={onSave} disabled={busy || nothing || saveDisabled}>
                  {busy ? 'Saving…' : locked ? 'Retry lifts' : 'Save workout'}
                </button>
                {locked ? (
                  <button type="button" className="btn btn-ghost btn-lg btn-full" onClick={onDone} disabled={busy}>
                    Done
                  </button>
                ) : (
                  <>
                    <button type="button" className="btn btn-ghost btn-lg btn-full" onClick={onBack} disabled={busy}>
                      Keep training
                    </button>
                    <button type="button" className="session-discard" onClick={onDiscard} disabled={busy}>
                      Discard workout
                    </button>
                  </>
                )}
              </>
            )}
          </div>
          {!saved && !locked && !nothing && durationLabel(min) && (
            <p className="session-note session-note--center">Logged as {durationLabel(min)}.</p>
          )}
        </div>
      </div>
    </div>
  )
}
