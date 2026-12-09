import { useEffect, useId, useRef, useState } from 'react'
import { LiftBlock } from './LiftBlock'
import { RestBar } from './RestBar'
import { AddLiftSheet } from './AddLiftSheet'
import {
  addLiftToDraft,
  formatClock,
  isRestOver,
  type SessionDraft,
} from '../../lib/session'
import type { LiftHistoryPoint } from '../../lib/overload'
import type { TrackedLift } from '../../types/database'

type Props = {
  draft: SessionDraft
  now: number
  lifts: TrackedLift[]
  history?: LiftHistoryPoint[]
  onUpdate: (fn: (d: SessionDraft) => SessionDraft) => void
  onFinish: () => void
  onMinimize: () => void
  onDiscard: () => void
}

/** Full-screen live workout: one block per lift, a timer, and a sticky rest bar. */
export function LiveSession({ draft, now, lifts, history, onUpdate, onFinish, onMinimize, onDiscard }: Props) {
  const titleId = useId()
  const [adding, setAdding] = useState(false)
  const [announce, setAnnounce] = useState('')
  const overSeen = useRef<{ id: string; over: boolean } | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  const totalSets = draft.lifts.reduce((n, l) => n + l.sets.length, 0)
  const doneSets = draft.lifts.reduce((n, l) => n + l.sets.filter((s) => s.done).length, 0)
  const title = draft.name.trim() || (draft.lifts.length === 1 ? draft.lifts[0].name : 'Workout')

  // Rest announcements: only when a rest starts and when it ends. Vibrate on the way out.
  const rest = draft.rest
  useEffect(() => {
    if (!rest) {
      overSeen.current = null
      return
    }
    const over = isRestOver(rest, now)
    const seen = overSeen.current
    if (!seen || seen.id !== rest.id) {
      overSeen.current = { id: rest.id, over }
      if (!over) setAnnounce(`Rest started, ${formatClock(rest.total * 1000)}`)
      return
    }
    if (over && !seen.over) {
      seen.over = true
      setAnnounce('Rest over')
      try {
        navigator.vibrate?.([200, 100, 200])
      } catch {
        /* not supported */
      }
    } else if (!over && seen.over) {
      seen.over = false
    }
  }, [rest, now])

  // Keep the page behind out of the tab order and away from screen readers while this is open
  useEffect(() => {
    const shell = document.querySelector('.app-shell')
    shell?.setAttribute('inert', '')
    return () => shell?.removeAttribute('inert')
  }, [])

  useEffect(() => {
    bodyRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // A sheet on top (add lift, share) owns Escape
      if (document.querySelector('.sheet')) return
      onMinimize()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onMinimize])

  const restLift = rest ? draft.lifts.find((l) => l.key === rest.liftKey) : undefined

  return (
    <div className="session" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="session-head">
        <button type="button" className="session-icon-btn" aria-label="Minimise workout. It keeps running" onClick={onMinimize}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        <div className="session-head-main">
          <h2 id={titleId} className="session-title">
            {title}
          </h2>
          <p className="session-sub">
            <span className="session-clock num" role="timer" aria-label="Elapsed time">
              {formatClock(now - draft.startedAt)}
            </span>
            <span className="session-sets-count">
              {doneSets}/{totalSets} sets
            </span>
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm session-finish" onClick={onFinish}>
          Finish
        </button>
      </header>

      <div className="session-body" ref={bodyRef} tabIndex={-1}>
        <div className="session-col" data-rest={rest ? 'true' : 'false'}>
          {draft.lifts.length === 0 && (
            <div className="session-empty">
              <p className="session-empty-title">No lifts yet</p>
              <p className="sheet-hint">Add a lift to start logging sets.</p>
            </div>
          )}
          {draft.lifts.map((l) => (
            <LiftBlock key={l.key} lift={l} onUpdate={onUpdate} />
          ))}
          <button type="button" className="btn btn-ghost btn-full session-add-lift" onClick={() => setAdding(true)}>
            Add lift
          </button>
          <button type="button" className="session-discard" onClick={onDiscard}>
            Discard workout
          </button>
        </div>
      </div>

      {rest && <RestBar rest={rest} now={now} liftName={restLift?.name} onUpdate={onUpdate} />}

      <div className="sr-only" aria-live="polite" role="status">
        {announce}
      </div>

      <AddLiftSheet
        open={adding}
        lifts={lifts}
        exclude={draft.lifts.map((l) => l.liftId)}
        onPick={(l) => onUpdate((d) => addLiftToDraft(d, l, history, Date.now()))}
        onClose={() => setAdding(false)}
      />
    </div>
  )
}
