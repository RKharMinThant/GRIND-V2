import { useMemo, useState } from 'react'
import { MUSCLE_GROUPS, type TrackedLift } from '../../types/database'
import { Sheet, SheetCancel, SheetHeader } from '../Sheet'

type Props = {
  open: boolean
  lifts: TrackedLift[]
  /** Lift ids to leave out (already in the session or template) */
  exclude?: string[]
  title?: string
  onPick: (lift: TrackedLift) => void
  onClose: () => void
}

/** Pick one of the user's tracked lifts, grouped by muscle, with a filter. */
export function AddLiftSheet({ open, lifts, exclude = [], title = 'Add lift', onPick, onClose }: Props) {
  const [query, setQuery] = useState('')
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const skip = new Set(exclude)
    const list = lifts.filter((l) => !skip.has(l.id) && (!q || l.exercise_name.toLowerCase().includes(q)))
    const order: string[] = [...MUSCLE_GROUPS]
    for (const l of list) if (!order.includes(l.muscle_group)) order.push(l.muscle_group)
    return order
      .map((group) => ({ group, lifts: list.filter((l) => l.muscle_group === group) }))
      .filter((g) => g.lifts.length)
  }, [lifts, exclude, query])

  const titleId = 'add-lift-title'
  return (
    <Sheet
      open={open}
      onClose={() => {
        setQuery('')
        onClose()
      }}
      labelledBy={titleId}
      header={<SheetHeader title={title} titleId={titleId} leading={<SheetCancel>Close</SheetCancel>} />}
    >
      {lifts.length > 6 && (
        <div className="field">
          <label htmlFor="add-lift-q">Filter</label>
          <input id="add-lift-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your lifts" autoComplete="off" />
        </div>
      )}
      {groups.length === 0 ? (
        <p className="sheet-hint">{lifts.length === 0 ? 'No tracked lifts yet. Add one from Train, then Lifts.' : 'No lifts to add.'}</p>
      ) : (
        groups.map(({ group, lifts: items }) => (
          <div className="sheet-section" key={group}>
            <div className="sheet-label">{group}</div>
            <div className="list-group">
              {items.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className="list-row list-row--nav"
                  onClick={() => {
                    onPick(l)
                    setQuery('')
                    onClose()
                  }}
                >
                  <span className="list-row-label">{l.exercise_name}</span>
                  <span className="list-row-value num">{l.unit}</span>
                </button>
              ))}
            </div>
          </div>
        ))
      )}
    </Sheet>
  )
}
