import { adjustRest, formatClock, REST_STEP_SEC, restRemainingMs, skipRest, type SessionDraft, type SessionRest } from '../../lib/session'

type Props = {
  rest: SessionRest
  now: number
  liftName?: string
  onUpdate: (fn: (d: SessionDraft) => SessionDraft) => void
}

/** Sticky rest timer. Reads the end timestamp, so it is right after the app was in the background. */
export function RestBar({ rest, now, liftName, onUpdate }: Props) {
  const remaining = restRemainingMs(rest, now)
  const over = remaining <= 0
  const progress = over ? 0 : Math.min(1, remaining / (rest.total * 1000))
  return (
    <div className="session-rest" data-over={over} role="group" aria-label="Rest timer">
      <div className="session-rest-track" aria-hidden>
        <div className="session-rest-fill" style={{ transform: `scaleX(${progress})` }} />
      </div>
      <div className="session-rest-row">
        <div className="session-rest-main">
          <span className="label">{over ? 'Rest over' : 'Rest'}</span>
          <span className="session-rest-clock num">{formatClock(remaining, 'down')}</span>
          {liftName && <span className="session-rest-lift">{liftName}</span>}
        </div>
        <div className="session-rest-actions">
          <button
            type="button"
            className="session-rest-btn num"
            aria-label={`Take off ${REST_STEP_SEC} seconds`}
            onClick={() => onUpdate((d) => adjustRest(d, -REST_STEP_SEC, Date.now()))}
          >
            −{REST_STEP_SEC}
          </button>
          <button
            type="button"
            className="session-rest-btn num"
            aria-label={`Add ${REST_STEP_SEC} seconds`}
            onClick={() => onUpdate((d) => adjustRest(d, REST_STEP_SEC, Date.now()))}
          >
            +{REST_STEP_SEC}
          </button>
          <button type="button" className="session-rest-btn session-rest-skip" onClick={() => onUpdate((d) => skipRest(d, Date.now()))}>
            {over ? 'Dismiss' : 'Skip'}
          </button>
        </div>
      </div>
    </div>
  )
}
