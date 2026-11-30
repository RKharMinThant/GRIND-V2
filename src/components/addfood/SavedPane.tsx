import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useFoodApi } from '../../hooks/useFoodApi'
import { blankFoodForm, parseFoodForm, type FoodForm } from '../../lib/addFood'
import type { RecentItem } from '../../lib/foods'
import { fmtInt } from '../../lib/nutritionUi'
import type { SavedFood } from '../../types/database'
import { BackIcon, StarIcon } from './icons'
import { RowMenu } from './RowMenu'

type Props = {
  /** Whether this tab is on screen: it re-reads each time it comes back */
  visible: boolean
  /** Bumped when a pin changed elsewhere */
  refreshKey: number
  onPickSaved: (food: SavedFood) => void
  onPickRecent: (item: RecentItem) => void
}

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready' }

function SavedRow({ food, onPick, onTogglePin, onDelete }: { food: SavedFood; onPick: () => void; onTogglePin: () => void; onDelete: () => void }) {
  return (
    <div className="list-row af-saved-row">
      <button
        type="button"
        className="af-saved-main"
        onClick={onPick}
        aria-label={`${food.name}${food.brand ? `, ${food.brand}` : ''}, ${fmtInt(food.kcal)} calories per ${food.serving_label}`}
      >
        <span className="af-hit-name">{food.name}</span>
        {food.brand && <span className="t-footnote af-hit-brand">{food.brand}</span>}
        <span className="t-footnote af-hit-nums num">
          {fmtInt(food.kcal)} kcal · {fmtInt(food.protein_g)} g P · {food.serving_label}
        </span>
      </button>
      <RowMenu
        label={`More for ${food.name}`}
        items={[
          { label: food.pinned ? 'Unpin' : 'Pin', onSelect: onTogglePin },
          { label: food.origin === 'custom' ? 'Delete food' : 'Remove from saved', onSelect: onDelete, danger: true },
        ]}
      />
    </div>
  )
}

/** Pinned, recent and your own foods. */
export function SavedPane({ visible, refreshKey, onPickSaved, onPickRecent }: Props) {
  const api = useFoodApi()
  const [saved, setSaved] = useState<SavedFood[]>([])
  const [recent, setRecent] = useState<RecentItem[]>([])
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [creating, setCreating] = useState(false)
  const [rowError, setRowError] = useState<string | null>(null)
  const run = useRef(0)
  const loadedOnce = useRef(false)

  const reload = useCallback(async () => {
    const mine = ++run.current
    if (!loadedOnce.current) setLoad({ state: 'loading' })
    try {
      const [s, r] = await Promise.all([api.listSavedFoods(), api.fetchRecentItems().catch(() => [] as RecentItem[])])
      if (mine !== run.current) return
      setSaved(s)
      setRecent(r)
      loadedOnce.current = true
      setLoad({ state: 'ready' })
    } catch (e) {
      if (mine !== run.current) return
      setLoad({ state: 'error', message: e instanceof Error ? e.message : "Couldn't load your saved foods." })
    }
  }, [api])

  useEffect(() => {
    if (visible) void reload()
    else run.current += 1
  }, [visible, refreshKey, reload])

  async function togglePin(f: SavedFood) {
    setRowError(null)
    setSaved((list) => list.map((x) => (x.id === f.id ? { ...x, pinned: !f.pinned } : x)))
    try {
      await api.setPinned(f.id, !f.pinned)
    } catch {
      setSaved((list) => list.map((x) => (x.id === f.id ? { ...x, pinned: f.pinned } : x)))
      setRowError("Couldn't update that food. Try again.")
    }
  }

  async function remove(f: SavedFood) {
    const ask = f.origin === 'custom' ? `Delete ${f.name}? It stays in meals you already logged.` : `Remove ${f.name} from your saved foods?`
    if (!window.confirm(ask)) return
    setRowError(null)
    try {
      await api.deleteSavedFood(f.id)
      setSaved((list) => list.filter((x) => x.id !== f.id))
    } catch {
      setRowError("Couldn't delete that food. Try again.")
    }
  }

  if (creating) {
    return (
      <CreateFood
        onCancel={() => setCreating(false)}
        onCreated={(food) => {
          setCreating(false)
          setSaved((list) => [food, ...list.filter((x) => x.id !== food.id)])
          onPickSaved(food)
        }}
      />
    )
  }

  const pinned = saved.filter((f) => f.pinned)
  const mine = saved.filter((f) => !f.pinned)
  const nothing = load.state === 'ready' && saved.length === 0 && recent.length === 0

  return (
    <div className="af-saved">
      <button type="button" className="btn btn-ghost btn-full af-create-btn" onClick={() => setCreating(true)}>
        Create food
      </button>

      {rowError && (
        <p className="mif-error" role="alert">
          {rowError}
        </p>
      )}

      {load.state === 'loading' && (
        <div className="af-results" role="status" aria-busy="true">
          <div className="list-group af-skeleton">
            {[0, 1, 2, 3].map((i) => (
              <div className="list-row af-skel-row" key={i} aria-hidden>
                <span className="af-skel-lines">
                  <span className="af-skel" style={{ width: `${58 - i * 8}%` }} />
                  <span className="af-skel af-skel--sm" style={{ width: '44%' }} />
                </span>
              </div>
            ))}
          </div>
          <span className="sr-only">Loading saved foods</span>
        </div>
      )}

      {load.state === 'error' && (
        <div className="af-note af-note--error" role="alert">
          <p>{load.message}</p>
          <div className="af-note-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reload()}>
              Try again
            </button>
          </div>
        </div>
      )}

      {nothing && (
        <div className="af-note">
          <p className="t-headline">Nothing saved yet</p>
          <p className="t-subhead">
            Tap the <span className="af-inline-star" aria-hidden><StarIcon size={14} filled /></span> star on a food to pin it here, or create your own foods and meals you eat often.
          </p>
        </div>
      )}

      {load.state === 'ready' && pinned.length > 0 && (
        <section aria-label="Pinned">
          <h3 className="t-eyebrow af-section">Pinned</h3>
          <div className="list-group">
            {pinned.map((f) => (
              <SavedRow key={f.id} food={f} onPick={() => onPickSaved(f)} onTogglePin={() => void togglePin(f)} onDelete={() => void remove(f)} />
            ))}
          </div>
        </section>
      )}

      {load.state === 'ready' && recent.length > 0 && (
        <section aria-label="Recent">
          <h3 className="t-eyebrow af-section">Recent</h3>
          <div className="list-group">
            {recent.map((r) => (
              <button
                key={r.name}
                type="button"
                className="list-row list-row--nav af-hit"
                onClick={() => onPickRecent(r)}
                aria-label={`${r.name}${r.grams != null ? `, ${fmtInt(r.grams)} grams` : ''}, ${fmtInt(r.kcal)} calories`}
              >
                <span className="af-hit-main">
                  <span className="af-hit-name">{r.name}</span>
                  <span className="t-footnote af-hit-nums num">
                    {r.grams != null && `${fmtInt(r.grams)} g · `}
                    {fmtInt(r.kcal)} kcal · {fmtInt(r.protein_g ?? 0)} g P
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {load.state === 'ready' && mine.length > 0 && (
        <section aria-label="My foods">
          <h3 className="t-eyebrow af-section">My foods</h3>
          <div className="list-group">
            {mine.map((f) => (
              <SavedRow key={f.id} food={f} onPick={() => onPickSaved(f)} onTogglePin={() => void togglePin(f)} onDelete={() => void remove(f)} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

const FIELDS: { key: keyof FoodForm; label: string; unit?: string; numeric?: boolean; wide?: boolean }[] = [
  { key: 'kcal', label: 'Calories', unit: 'kcal', numeric: true },
  { key: 'protein', label: 'Protein', unit: 'g', numeric: true },
  { key: 'carbs', label: 'Carbs', unit: 'g', numeric: true },
  { key: 'fat', label: 'Fat', unit: 'g', numeric: true },
  { key: 'fiber', label: 'Fiber', unit: 'g', numeric: true },
]

function CreateFood({ onCancel, onCreated }: { onCancel: () => void; onCreated: (f: SavedFood) => void }) {
  const api = useFoodApi()
  const uid = useId()
  const [form, setForm] = useState<FoodForm>(blankFoodForm)
  const [pin, setPin] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof FoodForm) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    const r = parseFoodForm(form)
    if (!r.ok) {
      setError(r.error)
      return
    }
    setBusy(true)
    setError(null)
    try {
      onCreated(await api.saveFood({ ...r.input, pinned: pin }))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that food. Try again.")
      setBusy(false)
    }
  }

  return (
    <form className="af-create" onSubmit={(e) => void submit(e)} noValidate>
      <div className="af-portion-head">
        <button type="button" className="btn-icon af-back" onClick={onCancel} aria-label="Back to saved foods">
          <BackIcon />
        </button>
        <h3 className="t-headline af-portion-title">Create food</h3>
      </div>

      <div className="field">
        <label htmlFor={`${uid}-name`}>Name</label>
        <input id={`${uid}-name`} type="text" maxLength={120} autoComplete="off" value={form.name} onChange={set('name')} placeholder="e.g. Protein shake" />
      </div>
      <div className="field">
        <label htmlFor={`${uid}-brand`}>Brand (optional)</label>
        <input id={`${uid}-brand`} type="text" maxLength={80} autoComplete="off" value={form.brand} onChange={set('brand')} />
      </div>
      <div className="af-create-grid">
        <div className="field">
          <label htmlFor={`${uid}-label`}>Serving</label>
          <input id={`${uid}-label`} type="text" maxLength={40} autoComplete="off" value={form.serving_label} onChange={set('serving_label')} placeholder="1 scoop" />
        </div>
        <div className="field">
          <label htmlFor={`${uid}-sg`}>
            Serving grams <span className="mif-unit">(optional)</span>
          </label>
          <input id={`${uid}-sg`} className="num" type="text" inputMode="decimal" autoComplete="off" value={form.serving_g} onChange={set('serving_g')} placeholder="30" />
        </div>
      </div>
      <p className="t-footnote af-quiet">Numbers below are for one serving.</p>
      <div className="af-create-grid af-create-grid--nums">
        {FIELDS.map((f) => (
          <div className="field" key={f.key}>
            <label htmlFor={`${uid}-${f.key}`}>
              {f.label} <span className="mif-unit">({f.unit})</span>
            </label>
            <input id={`${uid}-${f.key}`} className="num" type="text" inputMode="decimal" autoComplete="off" value={form[f.key]} onChange={set(f.key)} placeholder="0" />
          </div>
        ))}
      </div>

      <label className="af-check">
        <input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} />
        <span>Pin to my saved foods</span>
      </label>

      {error && (
        <p className="mif-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary btn-lg btn-full" disabled={busy} aria-busy={busy}>
        {busy ? 'Saving…' : 'Save and add'}
      </button>
    </form>
  )
}
