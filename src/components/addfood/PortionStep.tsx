import { useId, useMemo, useState } from 'react'
import { useFoodApi } from '../../hooks/useFoodApi'
import { parseAmount, portionFor, servingsOf, stepAmount, type DraftSource, type PortionTarget } from '../../lib/addFood'
import { savedFoodFromHit } from '../../lib/foodScale'
import { fmtInt } from '../../lib/nutritionUi'
import type { MealItemInput } from '../../types/database'
import { BackIcon, MinusIcon, PlusIcon, StarIcon } from './icons'

type Props = {
  target: PortionTarget
  onBack: () => void
  onAdd: (item: MealItemInput, source: DraftSource) => void
  /** A pin changed, so the Saved tab should re-read */
  onSavedChanged: () => void
}

const fmtAmount = (n: number) => String(Math.round(n * 100) / 100)
const fmt1 = (n: number | null | undefined) => (n == null ? '–' : String(Math.round(n * 10) / 10))

/** Step two: how much did you eat? Live numbers, a pin, and Add. */
export function PortionStep({ target, onBack, onAdd, onSavedChanged }: Props) {
  const api = useFoodApi()
  const uid = useId()
  const portion = useMemo(() => portionFor(target), [target])
  const [text, setText] = useState(() => fmtAmount(portion.defaultAmount))
  const [savedId, setSavedId] = useState<string | null>(target.kind === 'saved' ? target.food.id : null)
  const [pinned, setPinnedState] = useState(target.kind === 'saved' ? target.food.pinned : false)
  const [pinBusy, setPinBusy] = useState(false)
  const [pinError, setPinError] = useState<string | null>(null)

  const parsed = parseAmount(text)
  const amount = parsed != null && parsed > 0 ? Math.min(parsed, portion.max) : null
  const over = parsed != null && parsed > portion.max
  const item = amount != null ? portion.scale(amount) : null
  const servings = amount != null ? servingsOf(portion, amount) : null
  const canPin = target.kind !== 'recent'

  const name = target.kind === 'hit' ? target.hit.name : target.kind === 'saved' ? target.food.name : target.item.name
  const brand = target.kind === 'hit' ? target.hit.brand : target.kind === 'saved' ? target.food.brand : null
  const unitLabel = portion.unit === 'g' ? 'g' : portion.servingLabel ? `× ${portion.servingLabel}` : 'servings'
  const hasStepper = portion.unit === 'serving' || portion.servingG != null

  const step = (dir: 1 | -1) => setText(fmtAmount(stepAmount(portion, amount ?? portion.defaultAmount, dir)))

  async function togglePin() {
    if (pinBusy || !canPin) return
    setPinBusy(true)
    setPinError(null)
    try {
      if (target.kind === 'hit') {
        if (!savedId) {
          const food = await api.saveFood({ ...savedFoodFromHit(target.hit), pinned: true })
          setSavedId(food.id)
          if (!food.pinned) await api.setPinned(food.id, true)
          setPinnedState(true)
        } else {
          await api.setPinned(savedId, !pinned)
          setPinnedState(!pinned)
        }
      } else if (target.kind === 'saved') {
        await api.setPinned(target.food.id, !pinned)
        setPinnedState(!pinned)
      }
      onSavedChanged()
    } catch (e) {
      setPinError(e instanceof Error ? e.message : "Couldn't update your saved foods. Try again.")
    } finally {
      setPinBusy(false)
    }
  }

  function add() {
    if (!item) return
    if (savedId) void api.touchSavedFood(savedId).catch(() => {})
    onAdd(item, portion.source)
  }

  return (
    <div className="af-portion">
      <div className="af-portion-head">
        <button type="button" className="btn-icon af-back" onClick={onBack} aria-label="Back to results">
          <BackIcon />
        </button>
        <div className="af-portion-title">
          <h3 className="t-headline">{name}</h3>
          {brand && <span className="t-footnote af-hit-brand">{brand}</span>}
        </div>
        {canPin && (
          <button
            type="button"
            className="btn-icon af-pin"
            aria-pressed={pinned}
            aria-label={pinned ? 'Unpin from saved foods' : 'Pin to saved foods'}
            title={pinned ? 'Pinned' : 'Pin to saved foods'}
            disabled={pinBusy}
            onClick={() => void togglePin()}
          >
            <StarIcon filled={pinned} />
          </button>
        )}
      </div>
      {pinError && (
        <p className="mif-error" role="alert">
          {pinError}
        </p>
      )}

      <div className="field af-amount">
        <label htmlFor={`${uid}-amount`}>{portion.unit === 'g' ? 'Amount in grams' : 'Servings'}</label>
        <div className="af-amount-row">
          {hasStepper && (
            <button type="button" className="btn-icon af-step" onClick={() => step(-1)} aria-label="Half a serving less">
              <MinusIcon />
            </button>
          )}
          <div className="af-amount-input">
            <input
              id={`${uid}-amount`}
              className="num"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={text}
              aria-invalid={parsed != null && (parsed <= 0 || over) ? true : undefined}
              onChange={(e) => setText(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
            />
            <span className="af-amount-unit">{unitLabel}</span>
          </div>
          {hasStepper && (
            <button type="button" className="btn-icon af-step" onClick={() => step(1)} aria-label="Half a serving more">
              <PlusIcon />
            </button>
          )}
        </div>
        {portion.unit === 'g' && servings != null && portion.servingLabel && (
          <p className="t-footnote af-quiet af-servings">
            = {fmtAmount(servings)} {servings === 1 ? 'serving' : 'servings'} ({portion.servingLabel})
          </p>
        )}
        {over && <p className="mif-error">That's more than {portion.max.toLocaleString()}: using the maximum.</p>}
        {parsed != null && parsed <= 0 && <p className="mif-error">Enter an amount above 0</p>}
      </div>

      <div className="af-chips" role="group" aria-label="Quick amounts">
        {portion.chips.map((c) => (
          <button
            key={c.label}
            type="button"
            className="chip chip--button af-chip"
            aria-pressed={amount === c.amount}
            onClick={() => setText(fmtAmount(c.amount))}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="af-preview" aria-live="polite">
        <div className="af-preview-kcal">
          <span className="t-display t-display--m num">{item ? fmtInt(item.kcal) : '–'}</span>
          <span className="t-eyebrow">kcal</span>
        </div>
        <dl className="af-preview-macros num">
          <div>
            <dt>Protein</dt>
            <dd>{item ? fmt1(item.protein_g) : '–'} g</dd>
          </div>
          <div>
            <dt>Carbs</dt>
            <dd>{item ? fmt1(item.carbs_g) : '–'} g</dd>
          </div>
          <div>
            <dt>Fat</dt>
            <dd>{item ? fmt1(item.fat_g) : '–'} g</dd>
          </div>
        </dl>
      </div>

      <button type="button" className="btn btn-primary btn-lg btn-full" disabled={!item} onClick={add}>
        Add to meal
      </button>
    </div>
  )
}
