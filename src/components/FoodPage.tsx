import { useEffect, useMemo, useRef, useState } from 'react'
import type { useMeals } from '../hooks/useMeals'
import type { NutritionTargetsState } from '../hooks/useNutritionTargets'
import { addDays, friendlyDate, toLocalDateString } from '../lib/dates'
import { dayTotals } from '../lib/nutrition'
import { draftFromItem, draftIssues, draftToInput, fmtInt, blankDraft, type Draft } from '../lib/nutritionUi'
import { MEAL_SLOTS, type Meal, type MealItem, type MealSlot } from '../types/database'
import { MealItemFields } from './MealItemFields'
import { BonusNote, NutritionSummary } from './NutritionCard'
import { Sheet, SheetCancel, SheetHeader } from './Sheet'

type MealsApi = Pick<
  ReturnType<typeof useMeals>,
  'meals' | 'loading' | 'error' | 'totals' | 'refresh' | 'updateItem' | 'deleteItem' | 'deleteMeal' | 'getMealPhotoUrl'
>

type Props = {
  date: string
  onDateChange: (date: string) => void
  meals: MealsApi
  nutrition: NutritionTargetsState
  onBack: () => void
  onLogMeal: () => void
  onOpenTargets: () => void
  onNotify: (message: string, variant?: 'ok' | 'error') => void
}

const SLOT_LABEL: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }

const errMessage = (e: unknown, fallback: string) =>
  e instanceof Error ? e.message : (e as { message?: string })?.message || fallback

/** Loads a meal's signed photo URL once the thumbnail scrolls near the screen. */
function MealThumb({ path, getUrl }: { path: string; getUrl: MealsApi['getMealPhotoUrl'] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    const el = ref.current
    if (visible || !el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true)
          io.disconnect()
        }
      },
      { rootMargin: '200px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    void getUrl(path).then((u) => {
      if (!cancelled) setUrl(u)
    })
    return () => {
      cancelled = true
    }
  }, [visible, path, getUrl])

  return (
    <div className="meal-thumb" ref={ref}>
      {url && <img src={url} alt="Photo of this meal" loading="lazy" onError={() => setUrl(null)} />}
    </div>
  )
}

const fingerprint = (d: Draft) => JSON.stringify([d.name, d.grams, d.kcal, d.protein, d.carbs, d.fat])

type EditTarget = { meal: Meal; item: MealItem; nonce: number }

function ItemEditSheet({
  target,
  onClose,
  onSave,
  onDelete,
}: {
  target: EditTarget | null
  onClose: () => void
  onSave: (t: EditTarget, d: Draft) => Promise<void>
  onDelete: (t: EditTarget) => Promise<void>
}) {
  // Keep what the sheet opened with while it slides away
  const held = useRef(target)
  if (target) held.current = target
  const t = held.current

  const [draft, setDraft] = useState<Draft>(() => (t ? draftFromItem(t.item) : blankDraft()))
  const [baseline, setBaseline] = useState(() => (t ? fingerprint(draftFromItem(t.item)) : ''))
  const [seen, setSeen] = useState(t?.nonce)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (target && target.nonce !== seen) {
    setSeen(target.nonce)
    const fresh = draftFromItem(target.item)
    setDraft(fresh)
    setBaseline(fingerprint(fresh))
    setBusy(false)
    setError(null)
  }

  const invalid = draftIssues(draft).length > 0
  const dirty = fingerprint(draft) !== baseline
  const titleId = 'food-item-sheet-title'

  async function run(fn: () => Promise<void>) {
    if (!t) return
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errMessage(e, 'Could not save. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={target != null}
      onClose={onClose}
      dismissible={!busy && !dirty}
      labelledBy={titleId}
      className="sheet--log"
      header={<SheetHeader title="Edit item" titleId={titleId} leading={<SheetCancel disabled={busy} confirm={dirty ? 'Discard your changes?' : undefined} />} />}
      footer={
        <div className="sheet-footer-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg sheet-footer-main"
            disabled={busy || invalid}
            aria-busy={busy}
            onClick={() => void run(() => onSave(t as EditTarget, draft))}
          >
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      }
    >
      {error && (
        <div className="sheet-error" role="alert">
          {error}
        </div>
      )}
      <p className="sheet-hint food-edit-hint">Change the grams and the other numbers follow. Edit a number directly to override it.</p>
      <MealItemFields key={t?.nonce} draft={draft} label="Item" onChange={setDraft} showAll />
      <button
        type="button"
        className="btn btn-ghost btn-full food-delete"
        disabled={busy}
        onClick={() => void run(() => onDelete(t as EditTarget))}
      >
        {t && t.meal.items.length <= 1 ? 'Delete item and meal' : 'Delete item'}
      </button>
    </Sheet>
  )
}

/** The food diary for one day: totals against targets, then meals by slot with editable items. */
export function FoodPage({ date, onDateChange, meals: api, nutrition, onBack, onLogMeal, onOpenTargets, onNotify }: Props) {
  const { meals, loading, error, totals, refresh } = api
  const { targets, bonus } = nutrition
  /** Totals are unknown, not zero, until the day has loaded */
  const totalsKnown = !loading && !error && !nutrition.loading
  const today = toLocalDateString()
  const isToday = date === today
  const [editing, setEditing] = useState<EditTarget | null>(null)

  // A pushed page opens at the top, whatever the previous tab's scroll was
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  const bySlot = useMemo(() => {
    const out = new Map<MealSlot, Meal[]>()
    for (const slot of MEAL_SLOTS) {
      const list = meals.filter((m) => m.slot === slot).sort((a, b) => a.created_at.localeCompare(b.created_at))
      if (list.length) out.set(slot, list)
    }
    return out
  }, [meals])

  async function deleteMeal(meal: Meal) {
    if (!window.confirm('Delete this meal and everything in it?')) return
    try {
      await api.deleteMeal(meal.id)
      onNotify('Meal deleted')
    } catch (e) {
      onNotify(errMessage(e, 'Could not delete the meal'), 'error')
    }
  }

  async function saveItem(t: EditTarget, draft: Draft) {
    const input = draftToInput(draft)
    if (!input) throw new Error('Check the highlighted fields')
    await api.updateItem(t.item.id, {
      name: input.name,
      grams: input.grams ?? null,
      kcal: input.kcal,
      protein_g: input.protein_g ?? 0,
      carbs_g: input.carbs_g ?? 0,
      fat_g: input.fat_g ?? 0,
      fiber_g: input.fiber_g ?? null,
    })
    setEditing(null)
    onNotify('Item updated')
  }

  async function deleteItem(t: EditTarget) {
    const last = t.meal.items.length <= 1
    const ask = last ? 'This is the last item, so the whole meal will be deleted. Continue?' : `Delete ${t.item.name}?`
    if (!window.confirm(ask)) return
    if (last) await api.deleteMeal(t.meal.id)
    else await api.deleteItem(t.item.id)
    setEditing(null)
    onNotify(last ? 'Meal deleted' : 'Item deleted')
  }

  return (
    <div className="page food-page">
      <div className="set-head ga-head">
        <button type="button" className="set-back" onClick={onBack} aria-label="Back">
          <svg viewBox="0 0 12 20" aria-hidden>
            <path d="M10 2 2 10l8 8" />
          </svg>
          Back
        </button>
        <h1 className="page-title">Food</h1>
      </div>

      <nav className="food-date" aria-label="Choose day">
        <button type="button" className="btn-icon" onClick={() => onDateChange(addDays(date, -1))} aria-label="Previous day">
          <svg viewBox="0 0 12 20" aria-hidden width="10" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 2 2 10l8 8" />
          </svg>
        </button>
        <div className="food-date-label">
          <span className="t-headline" aria-live="polite">
            {isToday ? 'Today' : friendlyDate(date)}
          </span>
          {isToday ? (
            <span className="t-footnote food-date-sub">{friendlyDate(date)}</span>
          ) : (
            <button type="button" className="set-inline-btn" onClick={() => onDateChange(today)}>
              Jump to today
            </button>
          )}
        </div>
        <button
          type="button"
          className="btn-icon"
          onClick={() => onDateChange(addDays(date, 1))}
          disabled={date >= today}
          aria-label="Next day"
        >
          <svg viewBox="0 0 12 20" aria-hidden width="10" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="m2 2 8 8-8 8" />
          </svg>
        </button>
      </nav>

      {!totalsKnown && !error ? (
        <section className="card nutrition-card" aria-label="Day totals" aria-busy="true">
          <div className="grind-age-skeleton" aria-hidden>
            <span />
            <span />
          </div>
        </section>
      ) : error ? null : targets ? (
        <section className="card instrument nutrition-card" data-tone="accent" aria-label="Day totals">
          <NutritionSummary targets={targets} totals={totals} bonus={isToday ? bonus : 0} />
          {isToday && <BonusNote bonus={bonus} />}
        </section>
      ) : (
        <section className="card nutrition-card" aria-label="Day totals">
          <div className="food-plain-totals">
            <div>
              <span className="t-eyebrow">Calories</span>
              <span className="t-display t-display--m">{fmtInt(totals.kcal)}</span>
            </div>
            <div>
              <span className="t-eyebrow">Protein</span>
              <span className="t-display t-display--m">{fmtInt(totals.protein_g)} g</span>
            </div>
          </div>
          <p className="t-subhead nut-setup-copy">Set your food targets to see how the day measures up.</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenTargets}>
            Set targets
          </button>
        </section>
      )}

      <button type="button" className="btn btn-primary btn-lg btn-full food-log" onClick={onLogMeal}>
        Log meal
      </button>

      {error ? (
        <div className="card food-error" role="alert">
          <span className="t-subhead">Couldn’t load your meals.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      ) : loading && meals.length === 0 ? (
        <div className="food-loading" role="status" aria-busy="true">
          <div className="spinner" />
          <span className="sr-only">Loading meals</span>
        </div>
      ) : meals.length === 0 ? (
        <div className="empty">
          <div className="empty-mark" aria-hidden>
            <svg viewBox="0 0 24 24">
              <path d="M6 3v7a2 2 0 0 0 2 2v9M10 3v7M6 7h4M17 3c-2 1-3 3.5-3 6s1 3 3 3v9" />
            </svg>
          </div>
          <h3>{isToday ? 'Nothing logged yet' : 'Nothing logged this day'}</h3>
          <p>Snap a photo of your plate and GRIND estimates it, or add the numbers by hand.</p>
          <div className="empty-actions">
            <button type="button" className="btn btn-primary" onClick={onLogMeal}>
              Log a meal
            </button>
          </div>
        </div>
      ) : (
        [...bySlot].map(([slot, list]) => {
          const slotKcal = dayTotals(list.flatMap((m) => m.items)).kcal
          return (
            <section key={slot} className="food-slot" aria-label={SLOT_LABEL[slot]}>
              <div className="section-header">
                <h2>{SLOT_LABEL[slot]}</h2>
                <span className="t-footnote num">{fmtInt(slotKcal)} kcal</span>
              </div>
              {list.map((meal) => {
                const t = dayTotals(meal.items)
                return (
                  <div className="food-meal" key={meal.id}>
                    <div className="list-group">
                      {meal.photo_path && (
                        <div className="food-meal-photo">
                          <MealThumb path={meal.photo_path} getUrl={api.getMealPhotoUrl} />
                          {meal.note && <p className="t-footnote food-meal-note">{meal.note}</p>}
                        </div>
                      )}
                      {meal.items.length === 0 && (
                        <div className="list-row">
                          <span className="list-row-label set-muted">No items left in this meal</span>
                        </div>
                      )}
                      {meal.items.map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          className="list-row list-row--nav food-item"
                          onClick={() => setEditing({ meal, item, nonce: Date.now() })}
                          aria-label={`Edit ${item.name}, ${fmtInt(item.kcal)} calories, ${fmtInt(item.protein_g)} grams protein`}
                        >
                          <span className="food-item-main">
                            <span className="food-item-name">{item.name}</span>
                            {item.grams != null && <span className="t-footnote food-item-sub">{fmtInt(item.grams)} g</span>}
                          </span>
                          <span className="food-item-nums num">
                            <span>{fmtInt(item.kcal)} kcal</span>
                            <span className="t-footnote">{fmtInt(item.protein_g)} g protein</span>
                          </span>
                        </button>
                      ))}
                      <div className="list-row food-meal-total">
                        <span className="list-row-label t-footnote">
                          Meal total: <span className="num">{fmtInt(t.kcal)} kcal · {fmtInt(t.protein_g)} g protein</span>
                        </span>
                        <button type="button" className="set-inline-btn set-inline-btn--danger" onClick={() => void deleteMeal(meal)}>
                          Delete meal
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </section>
          )
        })
      )}

      <ItemEditSheet target={editing} onClose={() => setEditing(null)} onSave={saveItem} onDelete={deleteItem} />
    </div>
  )
}
