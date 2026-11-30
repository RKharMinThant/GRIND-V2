import { useEffect, useRef, useState } from 'react'
import { useFoodApi } from '../../hooks/useFoodApi'
import { FOOD_MESSAGES, FoodSearchError } from '../../lib/foods'
import type { FoodHit, NutrientHit } from '../../types/database'
import { HitRow, HitSkeleton } from './HitRow'
import { SearchIcon } from './icons'

type Props = {
  onPick: (hit: NutrientHit) => void
  onManual: () => void
  /** Design preview: opens with this query already searched */
  initialQuery?: string
}

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; term: string; hits: FoodHit[]; degraded: boolean; partial: boolean }
  | { kind: 'error'; term: string; message: string }

const DEBOUNCE_MS = 350

/** Type-ahead search over USDA and Open Food Facts. */
export function SearchPane({ onPick, onManual, initialQuery = '' }: Props) {
  const api = useFoodApi()
  const [q, setQ] = useState(initialQuery)
  const [stored, setState] = useState<State>({ kind: 'idle' })
  const [retry, setRetry] = useState(0)
  // A newer search (or leaving) invalidates the one in flight; its answer is dropped
  const run = useRef(0)

  // An Open Food Facts hit arrives without nutrients; picking it reads that one product first
  const [resolving, setResolving] = useState<string | null>(null)
  const [pickError, setPickError] = useState<string | null>(null)
  const pick = useRef(0)

  async function choose(hit: FoodHit) {
    if (hit.per100g) {
      onPick(hit as NutrientHit)
      return
    }
    const mine = ++pick.current
    const key = `${hit.origin}:${hit.origin_ref}`
    setResolving(key)
    setPickError(null)
    try {
      const full = await api.lookupBarcode(hit.origin_ref)
      if (mine !== pick.current) return
      setResolving(null)
      onPick(full)
    } catch (e) {
      if (mine !== pick.current) return
      setResolving(null)
      setPickError(
        e instanceof FoodSearchError && e.code === 'not_found'
          ? `Open Food Facts has no nutrition for “${hit.name}”. Pick another, or add it by hand.`
          : e instanceof Error
            ? e.message
            : FOOD_MESSAGES.upstream,
      )
    }
  }
  useEffect(() => () => void (pick.current += 1), [])

  const term = q.trim()
  // Results belong to the term they were fetched for: the moment the term moves on they stop
  // showing (and stop being clickable), without waiting for the debounce
  const state: State = (stored.kind === 'done' || stored.kind === 'error') && stored.term !== term ? { kind: 'idle' } : stored
  useEffect(() => {
    const mine = ++run.current
    if (term.length < 2) {
      setState({ kind: 'idle' })
      return
    }
    setState({ kind: 'loading' })
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchFoods(term)
        if (mine !== run.current) return
        setState({ kind: 'done', term, hits: res.hits, degraded: Boolean(res.degraded), partial: Boolean(res.partial) })
      } catch (e) {
        if (mine !== run.current) return
        setState({ kind: 'error', term, message: e instanceof Error ? e.message : FOOD_MESSAGES.upstream })
        if (!(e instanceof FoodSearchError)) console.warn('food search failed')
      }
    }, DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      run.current += 1
    }
  }, [term, retry, api])

  const waiting = term.length >= 2 && state.kind === 'idle'

  return (
    <div className="af-search">
      <div className="field af-searchbox">
        <SearchIcon />
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          value={q}
          maxLength={80}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Search foods, e.g. banana or Greek yogurt"
          aria-label="Search foods"
          onChange={(e) => {
            setQ(e.target.value)
            setPickError(null)
          }}
        />
      </div>

      <div className="af-results" aria-live="polite">
        {state.kind === 'idle' && !waiting && (
          <p className="af-hint t-subhead">
            {term.length === 1 ? 'Keep typing: 2 letters or more.' : 'Search generic foods from USDA and packaged ones from Open Food Facts.'}
          </p>
        )}
        {(state.kind === 'loading' || waiting) && <HitSkeleton />}

        {state.kind === 'error' && (
          <div className="af-note af-note--error" role="alert">
            <p>{state.message}</p>
            <div className="af-note-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRetry((n) => n + 1)}>
                Try again
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onManual}>
                Add by hand
              </button>
            </div>
          </div>
        )}

        {state.kind === 'done' && (
          <>
            {state.hits.length === 0 ? (
              <div className="af-note">
                <p className="t-headline">No matches for “{term}”</p>
                <p className="t-subhead">Try a shorter or simpler name, or add it by hand.</p>
                <div className="af-note-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={onManual}>
                    Add by hand
                  </button>
                </div>
              </div>
            ) : (
              <div className="list-group" aria-busy={resolving != null}>
                {state.hits.map((h) => (
                  <HitRow key={`${h.origin}:${h.origin_ref}`} hit={h} onPick={(x) => void choose(x)} busy={resolving === `${h.origin}:${h.origin_ref}`} />
                ))}
              </div>
            )}
            {pickError && (
              <div className="af-note af-note--error" role="alert">
                <p>{pickError}</p>
                <div className="af-note-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={onManual}>
                    Add by hand
                  </button>
                </div>
              </div>
            )}
            {(state.degraded || state.partial) && state.hits.length > 0 && (
              <p className="t-footnote af-quiet">
                {state.partial ? 'Some results may be missing: one food source was slow to answer.' : 'Showing a smaller list than usual right now.'}
              </p>
            )}
            {(state.degraded || state.partial) && state.hits.length === 0 && (
              <p className="t-footnote af-quiet">One of the food sources is slow right now, so this may be incomplete.</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
