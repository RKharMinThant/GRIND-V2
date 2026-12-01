import { useNow } from '../../hooks/useLiveSession'
import { formatClock, isStale, doneSets, sessionTitle, type SessionDraft } from '../../lib/session'
import { friendlyDateShort } from '../../lib/dates'

type Props = {
  draft: SessionDraft
  onResume: () => void
  onDiscard: () => void
}

/** Today's reminder of a workout that was started and not saved. */
export function ResumeBanner({ draft, onResume, onDiscard }: Props) {
  const now = useNow(true, 1000)
  const stale = isStale(draft, now)
  const sets = draft.lifts.reduce((n, l) => n + doneSets(l).length, 0)
  const title = sessionTitle(draft)
  const facts = stale
    ? `Started ${friendlyDateShort(draft.date)} · ${sets} ${sets === 1 ? 'set' : 'sets'} ticked`
    : `${formatClock(now - draft.startedAt)} · ${sets} ${sets === 1 ? 'set' : 'sets'} done`

  function discard() {
    if (sets > 0 && !window.confirm('Discard this workout? Your ticked sets will be lost.')) return
    onDiscard()
  }

  return (
    <section className="resume-banner" data-stale={stale} aria-label={stale ? 'Unfinished workout' : 'Workout in progress'}>
      <div className="resume-banner-copy">
        <p className="label">{stale ? 'Unfinished workout' : 'Workout in progress'}</p>
        <p className="resume-banner-title">{title}</p>
        <p className="resume-banner-facts num">{facts}</p>
      </div>
      <div className="resume-banner-actions">
        <button type="button" className="btn btn-primary" onClick={onResume}>
          {stale ? 'Finish' : 'Resume workout'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={discard}>
          Discard
        </button>
      </div>
    </section>
  )
}
