import { Sheet, SheetCancel, SheetHeader } from '../Sheet'

type Props = {
  open: boolean
  /** Name of the template a live workout would start from, if any */
  nextName: string | null
  nextLiftCount: number
  /** A workout is already running */
  resuming: boolean
  hasTemplates: boolean
  onLive: () => void
  onQuick: () => void
  onTemplates: () => void
  onClose: () => void
}

/** "Log workout" opens this: run it live, or log a finished one on a single screen. */
export function StartChooserSheet({ open, nextName, nextLiftCount, resuming, hasTemplates, onLive, onQuick, onTemplates, onClose }: Props) {
  const titleId = 'start-chooser-title'
  const liveSub = resuming
    ? 'Pick up where you left off'
    : nextName
      ? `Next up: ${nextName} · ${nextLiftCount} ${nextLiftCount === 1 ? 'lift' : 'lifts'}`
      : 'Add lifts as you go and tick off sets'
  return (
    <Sheet open={open} onClose={onClose} labelledBy={titleId} header={<SheetHeader title="Log workout" titleId={titleId} leading={<SheetCancel>Close</SheetCancel>} />}>
      <div className="list-group chooser">
        <button type="button" className="list-row list-row--nav chooser-row" onClick={onLive}>
          <span className="chooser-copy">
            <span className="chooser-title">{resuming ? 'Resume live workout' : 'Start live workout'}</span>
            <span className="chooser-sub">{liveSub}</span>
          </span>
        </button>
        <button type="button" className="list-row list-row--nav chooser-row" onClick={onQuick}>
          <span className="chooser-copy">
            <span className="chooser-title">Quick log</span>
            <span className="chooser-sub">Log a finished workout on one screen</span>
          </span>
        </button>
        {hasTemplates && (
          <button type="button" className="list-row list-row--nav chooser-row" onClick={onTemplates}>
            <span className="chooser-copy">
              <span className="chooser-title">Start from a template</span>
              <span className="chooser-sub">Choose a saved workout</span>
            </span>
          </button>
        )}
      </div>
    </Sheet>
  )
}
