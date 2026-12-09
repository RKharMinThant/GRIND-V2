import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { useFoodApi } from '../hooks/useFoodApi'
import { useIsWideFood } from '../hooks/useWideFood'
import { useToday } from '../hooks/useToday'
import type { AddMealInput, useMeals } from '../hooks/useMeals'
import type { NutritionTargetsState } from '../hooks/useNutritionTargets'
import { addDays, friendlyDate, friendlyDateShort, parseLocalDate } from '../lib/dates'
import { windowDays } from '../lib/foodWeek'
import { dayTotals, defaultSlotFor, type Targets } from '../lib/nutrition'
import { BONUS_RULE, draftFromItem, draftIssues, draftToInput, fmtInt, blankDraft, missingSummary, type Draft } from '../lib/nutritionUi'
import { MEAL_SLOTS, type Meal, type MealItem, type MealSlot } from '../types/database'
import { AddFood } from './AddFood'
import { RowMenu } from './addfood/RowMenu'
import { CountUp } from './CountUp'
import { MealItemFields } from './MealItemFields'
import { useAnySheetOpen } from '../hooks/useAnySheetOpen'
import { Sheet, SheetCancel, SheetHeader } from './Sheet'

type MealsApi = Pick<ReturnType<typeof useMeals>, 'meals' | 'loading' | 'error' | 'refresh' | 'updateItem' | 'deleteItem' | 'deleteMeal' | 'getMealPhotoUrl'>

type Props = {
  /** The day on show */
  date: string
  onDateChange: (date: string) => void
  /** The 7 days the meals cover (see weekWindow); the week strip shows exactly these */
  range: { from: string; to: string }
  meals: MealsApi
  nutrition: NutritionTargetsState
  /** Opens the log sheet, preset to a slot when the "+" of one is used */
  onLogMeal: (slot?: MealSlot) => void
  onOpenTargets: () => void
  onNotify: (message: string, variant?: 'ok' | 'error') => void
  /** Signed-in user, for reading yesterday's meals when they're outside the loaded week */
  userId?: string
  /** Saves a meal from the inline "Add food" panel (wide screens) */
  onSaveMeal: (input: AddMealInput) => Promise<{ warning?: string } | void>
  onOpenSettings?: () => void
  /** The log sheet is open over the page: the panel's camera must be off */
  sheetOpen?: boolean
  /** Meals were copied: refresh every list that shows meals */
  onMealsChanged?: () => void
  /** Design preview only: what the inline panel opens on */
  panelInit?: Pick<ComponentProps<typeof AddFood>, 'startMode' | 'initialQuery' | 'initialPortion' | 'initialDraft'>
}

const SLOT_LABEL: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks',
}
const SLOT_ADD: Record<MealSlot, string> = {
  breakfast: 'Add breakfast',
  lunch: 'Add lunch',
  dinner: 'Add dinner',
  snack: 'Add a snack',
}

const errMessage = (e: unknown, fallback: string) => (e instanceof Error ? e.message : (e as { message?: string })?.message || fallback)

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
      header={
        <SheetHeader title="Edit item" titleId={titleId} leading={<SheetCancel disabled={busy} confirm={dirty ? 'Discard your changes?' : undefined} />} />
      }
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
      <button type="button" className="btn btn-ghost btn-full food-delete" disabled={busy} onClick={() => void run(() => onDelete(t as EditTarget))}>
        {t && t.meal.items.length <= 1 ? 'Delete item and meal' : 'Delete item'}
      </button>
    </Sheet>
  )
}

/** False for the first frame, then true: lets bars and arcs mount empty and grow to their value. */
function useReady(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(id)
  }, [])
  return ready
}

const RING_R = 84
const RING_W = 20

/** Calories as an instrument ring: eaten against the target, with any burn bonus as a lighter arc at the end. */
function CalorieHero({ eaten, base, bonus, tipId }: { eaten: number; base: number; bonus: number; tipId: string }) {
  const ready = useReady()
  const [tipOpen, setTipOpen] = useState(false)
  const target = base + bonus
  const left = Math.round(target - eaten)
  const over = left < 0
  const progress = target > 0 ? Math.min(1, eaten / target) : 0
  const bonusFrac = target > 0 ? Math.min(1, bonus / target) : 0
  const shown = ready ? progress : 0
  const summary = `${fmtInt(eaten)} eaten of ${fmtInt(target)}. ${over ? `${fmtInt(-left)} over` : `${fmtInt(left)} left`}`

  return (
    <section className="fh-hero" data-tone={over ? 'danger' : 'accent'} aria-label="Calories">
      <div className="fh-ring" data-over={over ? 'true' : 'false'} role="img" aria-label={summary}>
        <svg viewBox="0 0 200 200" aria-hidden>
          <g transform="rotate(-90 100 100)" fill="none" strokeWidth={RING_W}>
            <circle className="fh-ring-track" cx="100" cy="100" r={RING_R} />
            {bonusFrac > 0 && (
              <circle
                className="fh-ring-bonus"
                cx="100"
                cy="100"
                r={RING_R}
                pathLength={1}
                strokeDasharray={`${bonusFrac} 1`}
                strokeDashoffset={-(1 - bonusFrac)}
              />
            )}
            <circle
              className="fh-ring-arc"
              cx="100"
              cy="100"
              r={RING_R}
              pathLength={1}
              strokeLinecap="round"
              strokeDasharray={`${shown} 1`}
              style={{ opacity: shown > 0 ? 1 : 0 }}
            />
          </g>
        </svg>
        <div className="fh-center" aria-hidden>
          <CountUp className="t-display fh-num" value={Math.abs(left)} format={fmtInt} />
          <span className="fh-unit" data-over={over ? 'true' : 'false'}>
            {over ? 'over' : 'left'}
          </span>
          <span className="fh-of">
            {fmtInt(eaten)} eaten · {fmtInt(target)} target
          </span>
        </div>
      </div>

      {bonus > 0 && (
        <div className="fh-bonus">
          <button type="button" className="fh-chip" aria-expanded={tipOpen} aria-controls={tipId} onClick={() => setTipOpen((o) => !o)}>
            +{fmtInt(bonus)} burn bonus
          </button>
          {tipOpen && (
            <p id={tipId} className="fh-tip t-footnote" role="note">
              {BONUS_RULE}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function MacroRow({
  name,
  eaten,
  target,
  tone,
  heavy,
  overIsBad,
}: {
  name: string
  eaten: number
  target: number
  tone: 'protein' | 'carbs' | 'fat' | 'fiber'
  heavy?: boolean
  /** Carbs and fat past target are flagged; protein and fiber past target are just done */
  overIsBad?: boolean
}) {
  const ready = useReady()
  const pct = target > 0 ? Math.min(1, eaten / target) : 0
  const over = overIsBad && target > 0 && Math.round(eaten) > Math.round(target)
  const reached = !overIsBad && target > 0 && eaten >= target
  const text = `${name} ${fmtInt(eaten)} of ${fmtInt(target)} grams${over ? ', over target' : reached ? ', target reached' : ''}`
  return (
    <div className={`fm-row${heavy ? ' fm-row--heavy' : ''}`}>
      <div className="fm-top" aria-hidden>
        <span className="fm-name">{name}</span>
        <span className="fm-nums num">
          {over && <span className="fm-over">+{fmtInt(eaten - target)} over</span>}
          <span>
            {fmtInt(eaten)} / {fmtInt(target)} g
          </span>
        </span>
      </div>
      <div className="fm-bar" data-tone={tone} data-over={over ? 'true' : 'false'} role="img" aria-label={text}>
        <span style={{ transform: `translateX(${((ready ? pct : 0) - 1) * 100}%)` }} />
      </div>
    </div>
  )
}

type WeekDay = { date: string; kcal: number; target: number | null }

/** Seven columns: kcal eaten against that day's target, a hairline at the target, tap to pick the day. */
function WeekStrip({ days, selected, today, onSelect }: { days: WeekDay[]; selected: string; today: string; onSelect: (d: string) => void }) {
  const ready = useReady()
  const maxEaten = Math.max(1, ...days.map((d) => d.kcal))
  return (
    <div className="fw-strip" role="group" aria-label="Week">
      {days.map((d) => {
        // With a target the marker sits at 75% of the track and bars may run 33% over it
        const ref = d.target ?? maxEaten
        const rel = ref > 0 ? d.kcal / ref : 0
        const level = d.target != null ? Math.min(rel, 4 / 3) * 0.75 : Math.min(rel, 1)
        const over = d.target != null && d.kcal > d.target
        const isSel = d.date === selected
        const date = parseLocalDate(d.date)
        const label = `${date.toLocaleDateString('en-US', { weekday: 'long' })} ${friendlyDateShort(d.date)}, ${fmtInt(d.kcal)} kcal${
          d.target != null ? ` of ${fmtInt(d.target)}` : ''
        }${d.date === today ? ', today' : ''}`
        return (
          <button
            key={d.date}
            type="button"
            className="fw-day"
            data-selected={isSel ? 'true' : 'false'}
            data-over={over ? 'true' : 'false'}
            aria-pressed={isSel}
            aria-label={label}
            onClick={() => onSelect(d.date)}
          >
            <span className="fw-track" aria-hidden>
              {d.target != null && <span className="fw-marker" />}
              <span
                className="fw-fill"
                style={{
                  transform: `translateY(${(1 - (ready ? level : 0)) * 100}%)`,
                }}
              />
            </span>
            <span className="fw-dow" aria-hidden>
              {date.toLocaleDateString('en-US', { weekday: 'narrow' })}
            </span>
            <span className="fw-date num" aria-hidden>
              {date.getDate()}
            </span>
            <span className="fw-today" data-on={d.date === today ? 'true' : 'false'} aria-hidden />
          </button>
        )
      })}
    </div>
  )
}

function ChevronLeft() {
  return (
    <svg
      viewBox="0 0 12 20"
      aria-hidden
      width="10"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10 2 2 10l8 8" />
    </svg>
  )
}

/** The food diary: a header with the day stepper, calories, macros, the week, then meals by slot. */
export function FoodPage({
  date,
  onDateChange,
  range,
  meals: api,
  nutrition,
  onLogMeal,
  onOpenTargets,
  onNotify,
  userId,
  onSaveMeal,
  onOpenSettings,
  sheetOpen = false,
  onMealsChanged,
  panelInit,
}: Props) {
  const anySheetOpen = useAnySheetOpen()
  const { meals, loading, error, refresh } = api
  const { targets, bonus, missing } = nutrition
  const today = useToday()
  const isToday = date === today
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const tipId = 'food-bonus-tip'
  const foodApi = useFoodApi()
  const wide = useIsWideFood()
  const [panelSlot, setPanelSlot] = useState<MealSlot>(() => defaultSlotFor(new Date()))
  const [copying, setCopying] = useState(false)
  const panelRef = useRef<HTMLElement>(null)

  /** "+" on a slot: on a wide screen it aims the inline panel at that slot, otherwise it opens the sheet */
  function openAdd(slot: MealSlot) {
    if (!wide) {
      onLogMeal(slot)
      return
    }
    setPanelSlot(slot)
    panelRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'nearest',
    })
    panelRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus({ preventScroll: true })
  }

  // Opens at the top, whatever the previous tab's scroll was
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  // Items by day, for the selected day's totals and the week strip
  const itemsByDay = useMemo(() => {
    const map = new Map<string, MealItem[]>()
    for (const m of meals) map.set(m.eaten_on, [...(map.get(m.eaten_on) ?? []), ...m.items])
    return map
  }, [meals])

  const totals = useMemo(() => dayTotals(itemsByDay.get(date) ?? []), [itemsByDay, date])
  /** Totals are unknown, not zero, until the day has loaded */
  const totalsKnown = !loading && !error && !nutrition.loading

  const week: WeekDay[] = useMemo(
    () =>
      windowDays(range.from).map((d) => ({
        date: d,
        kcal: dayTotals(itemsByDay.get(d) ?? []).kcal,
        // Past days use the base target: a day's burn bonus isn't kept. Today's is live.
        target: targets ? targets.kcal + (d === today ? bonus : 0) : null,
      })),
    [range.from, itemsByDay, targets, bonus, today],
  )

  const bySlot = useMemo(() => {
    const out = new Map<MealSlot, Meal[]>()
    for (const slot of MEAL_SLOTS) {
      out.set(
        slot,
        meals.filter((m) => m.eaten_on === date && m.slot === slot).sort((a, b) => a.created_at.localeCompare(b.created_at)),
      )
    }
    return out
  }, [meals, date])

  // Yesterday's meals: from the loaded week when it holds that day, else one cheap read
  const yesterday = addDays(date, -1)
  const inWindow = yesterday >= range.from
  const [fetchedYesterday, setFetchedYesterday] = useState<{
    date: string
    meals: Meal[]
  } | null>(null)
  useEffect(() => {
    if (inWindow || !userId) return
    let cancelled = false
    void foodApi
      .fetchMealsOn(userId, yesterday)
      .then((m) => {
        if (!cancelled) setFetchedYesterday({ date: yesterday, meals: m })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [inWindow, userId, yesterday, foodApi])
  const yesterdayMeals: Meal[] | null =
    loading || error ? null : inWindow ? meals.filter((m) => m.eaten_on === yesterday) : fetchedYesterday?.date === yesterday ? fetchedYesterday.meals : null
  const yesterdaySlots = useMemo(() => new Set((yesterdayMeals ?? []).filter((m) => m.items.length > 0).map((m) => m.slot)), [yesterdayMeals])
  const dayHasMeals = meals.some((m) => m.eaten_on === date)
  const copyCard = useMemo(() => {
    if (!yesterdayMeals || dayHasMeals) return null
    const list = yesterdayMeals.filter((m) => m.items.length > 0)
    if (list.length === 0) return null
    return {
      count: list.length,
      kcal: dayTotals(list.flatMap((m) => m.items)).kcal,
    }
  }, [yesterdayMeals, dayHasMeals])
  const yesterdayName = date === today ? 'yesterday' : friendlyDateShort(yesterday)

  async function copyFromYesterday(slot?: MealSlot) {
    if (copying) return
    setCopying(true)
    try {
      const n = await foodApi.copyMeals(yesterday, date, slot ?? null)
      onNotify(n > 0 ? `Copied ${n} ${n === 1 ? 'meal' : 'meals'}` : 'Nothing to copy')
      void refresh()
      onMealsChanged?.()
    } catch (e) {
      onNotify(errMessage(e, "Couldn't copy those meals. Try again."), 'error')
    } finally {
      setCopying(false)
    }
  }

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

  const dateLabel = isToday
    ? 'Today'
    : date === addDays(today, -1)
      ? 'Yesterday'
      : parseLocalDate(date).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        })

  const weekTitle = range.to === today ? 'Last 7 days' : `${friendlyDateShort(range.from)} – ${friendlyDateShort(range.to)}`

  function renderHero(t: Targets | null) {
    if (nutrition.error && !t) {
      return (
        <section className="card fh-state" role="alert">
          <span className="t-subhead">Couldn’t load your food targets.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void nutrition.refreshWeight()}>
            Retry
          </button>
        </section>
      )
    }
    if (error) {
      return (
        <section className="card fh-state" role="alert">
          <span className="t-subhead">Couldn’t load your meals.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh()}>
            Retry
          </button>
        </section>
      )
    }
    if (!totalsKnown) {
      return (
        <section className="card fh-hero fh-hero--loading" aria-label="Calories" aria-busy="true">
          <div className="fh-skeleton" aria-hidden />
        </section>
      )
    }
    if (!t) {
      const need = missingSummary(missing)
      return (
        <section className="card fh-setup" aria-label="Calories">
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
          <h2 className="t-headline fh-setup-title">Set your food targets</h2>
          <p className="t-subhead nut-setup-copy">
            {need ? `To work out your calories and protein, GRIND needs your ${need}.` : 'Pick your goal and GRIND works out your calories and protein.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={onOpenTargets}>
            Set targets
          </button>
        </section>
      )
    }
    return <CalorieHero key={date} eaten={totals.kcal} base={t.kcal} bonus={isToday ? bonus : 0} tipId={tipId} />
  }

  return (
    <div className="page food-page">
      <header className="food-head">
        <h1 className="page-title food-title">Fuel</h1>

        <nav className="food-date" aria-label="Choose day">
          <button type="button" className="btn-icon" onClick={() => onDateChange(addDays(date, -1))} aria-label="Previous day">
            <ChevronLeft />
          </button>
          <div className="food-date-label">
            <span className="t-headline" aria-live="polite">
              {dateLabel}
            </span>
            {isToday ? (
              <span className="t-footnote food-date-sub">{friendlyDate(date)}</span>
            ) : (
              <button type="button" className="set-inline-btn" onClick={() => onDateChange(today)}>
                Jump to today
              </button>
            )}
          </div>
          <button type="button" className="btn-icon" onClick={() => onDateChange(addDays(date, 1))} disabled={date >= today} aria-label="Next day">
            <svg
              viewBox="0 0 12 20"
              aria-hidden
              width="10"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m2 2 8 8-8 8" />
            </svg>
          </button>
        </nav>

        <button type="button" className="food-targets-btn" onClick={onOpenTargets}>
          Targets
        </button>
      </header>

      <div className="food-layout">
        <div className="food-side">
          {targets && totalsKnown && !error && !nutrition.error ? (
            <section className="card fh-card" aria-label="Today">
              {renderHero(targets)}
              <div className="fm-card" role="group" aria-label="Macros">
                <MacroRow key={`p-${date}`} name="Protein" eaten={totals.protein_g} target={targets.protein_g} tone="protein" heavy />
                <MacroRow key={`c-${date}`} name="Carbs" eaten={totals.carbs_g} target={targets.carbs_g} tone="carbs" overIsBad />
                <MacroRow key={`f-${date}`} name="Fat" eaten={totals.fat_g} target={targets.fat_g} tone="fat" overIsBad />
                <MacroRow key={`i-${date}`} name="Fiber" eaten={totals.fiber_g} target={targets.fiber_g} tone="fiber" />
              </div>
            </section>
          ) : (
            renderHero(targets)
          )}

          <section className="card fw-card" aria-label="Week">
            <div className="fw-head">
              <h2 className="t-headline">{weekTitle}</h2>
              <span className="t-footnote fw-sub">Calories vs target</span>
            </div>
            <WeekStrip key={range.from} days={week} selected={date} today={today} onSelect={onDateChange} />
          </section>
        </div>

        <div className="food-main">
          {/* Stays mounted (hidden) below the wide breakpoint so a half-built meal isn't lost on resize */}
          <div id="food-add-panel-slot" className="food-add-panel-slot" hidden={!wide}>
            <section className="card af-panel" aria-labelledby="afPanelTitle" ref={panelRef}>
              <h2 className="t-headline af-panel-title" id="afPanelTitle">
                Add food
              </h2>
              <AddFood
                variant="panel"
                date={date}
                slot={panelSlot}
                onSlotChange={setPanelSlot}
                onSave={onSaveMeal}
                active={wide && !sheetOpen && !anySheetOpen}
                onOpenSettings={onOpenSettings}
                {...panelInit}
              />
            </section>
          </div>

          {copyCard && (
            <div className="card food-copy" role="group" aria-label="Copy meals">
              <div className="food-copy-text">
                <span className="t-headline">Copy {yesterdayName}'s meals</span>
                <span className="t-footnote food-copy-sub num">
                  {copyCard.count} {copyCard.count === 1 ? 'meal' : 'meals'} · {fmtInt(copyCard.kcal)} kcal
                </span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" disabled={copying} aria-busy={copying} onClick={() => void copyFromYesterday()}>
                {copying ? 'Copying…' : 'Copy'}
              </button>
            </div>
          )}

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
          ) : (
            MEAL_SLOTS.map((slot) => {
              const list = bySlot.get(slot) ?? []
              const slotTotals = dayTotals(list.flatMap((m) => m.items))
              return (
                <section key={slot} className="food-slot" aria-label={SLOT_LABEL[slot]}>
                  <div className="food-slot-head">
                    <h2 className="food-slot-name">{SLOT_LABEL[slot]}</h2>
                    {list.length > 0 && (
                      <span className="t-footnote num food-slot-sum">
                        {fmtInt(slotTotals.kcal)} kcal · {fmtInt(slotTotals.protein_g)} g P
                      </span>
                    )}
                    {yesterdaySlots.has(slot) && (
                      <RowMenu
                        className="food-slot-menu"
                        label={`More for ${SLOT_LABEL[slot]}`}
                        items={[
                          {
                            label: `Copy from ${yesterdayName}`,
                            onSelect: () => void copyFromYesterday(slot),
                          },
                        ]}
                      />
                    )}
                  </div>

                  {list.length === 0 ? (
                    <div className="list-group">
                      <button type="button" className="list-row food-add-row" onClick={() => openAdd(slot)}>
                        {SLOT_ADD[slot]}
                      </button>
                    </div>
                  ) : (
                    list.map((meal) => {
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
                                  <span className="t-footnote food-item-sub">
                                    {[item.grams != null ? `${fmtInt(item.grams)} g` : null, `P ${fmtInt(item.protein_g)} g`].filter(Boolean).join(' · ')}
                                  </span>
                                </span>
                                <span className="food-item-nums num">{fmtInt(item.kcal)} kcal</span>
                              </button>
                            ))}
                            <div className="list-row food-meal-total">
                              <span className="list-row-label t-footnote">
                                Meal total:{' '}
                                <span className="num">
                                  {fmtInt(t.kcal)} kcal · {fmtInt(t.protein_g)} g protein
                                </span>
                              </span>
                              <button type="button" className="set-inline-btn set-inline-btn--danger" onClick={() => void deleteMeal(meal)}>
                                Delete meal
                              </button>
                            </div>
                          </div>
                        </div>
                      )
                    })
                  )}
                  {list.length > 0 && (
                    <div className="list-group">
                      <button type="button" className="list-row food-add-row" onClick={() => openAdd(slot)}>
                        {SLOT_ADD[slot]}
                      </button>
                    </div>
                  )}
                </section>
              )
            })
          )}
        </div>
      </div>

      <ItemEditSheet target={editing} onClose={() => setEditing(null)} onSave={saveItem} onDelete={deleteItem} />
    </div>
  )
}
