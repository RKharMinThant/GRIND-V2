import { useEffect, useMemo, useState } from 'react'
import { dayTotals } from '../../lib/nutrition'
import { blankDraft, draftIssues, draftToInput, fmtInt, isDraftBlank, type Draft } from '../../lib/nutritionUi'
import type { MealItemInput } from '../../types/database'
import { MealItemFields } from '../MealItemFields'

type Props = {
  onAdd: (items: MealItemInput[]) => void
  onStatus: (s: { dirty: boolean }) => void
}

/** Type the numbers in yourself, as before. */
export function ManualPane({ onAdd, onStatus }: Props) {
  const [drafts, setDrafts] = useState<Draft[]>(() => [blankDraft()])

  const filled = useMemo(() => drafts.filter((d) => !isDraftBlank(d)), [drafts])
  const valid = useMemo(() => filled.filter((d) => draftIssues(d).length === 0), [filled])
  const totals = useMemo(
    () =>
      dayTotals(
        valid.map((d) => {
          const i = draftToInput(d) as MealItemInput
          return { kcal: i.kcal, protein_g: i.protein_g ?? 0, carbs_g: i.carbs_g ?? 0, fat_g: i.fat_g ?? 0, fiber_g: null }
        }),
      ),
    [valid],
  )

  let blocker: string | null = null
  if (filled.length === 0) blocker = 'Add at least one item'
  else if (filled.some((d) => !d.name.trim())) blocker = 'Every item needs a name'
  else if (valid.length !== filled.length) blocker = 'Check the highlighted numbers'

  useEffect(() => {
    onStatus({ dirty: filled.length > 0 })
  }, [filled.length, onStatus])

  function add() {
    if (blocker) return
    onAdd(valid.map((d) => draftToInput(d) as MealItemInput))
    setDrafts([blankDraft()])
  }

  return (
    <div className="sheet-pane af-manual">
      <div className="meal-items">
        {drafts.map((d, idx) => (
          <MealItemFields
            key={d.key}
            draft={d}
            label={`Item ${idx + 1}`}
            onChange={(next) => setDrafts((list) => list.map((x) => (x.key === d.key ? next : x)))}
            onRemove={drafts.length > 1 ? () => setDrafts((list) => list.filter((x) => x.key !== d.key)) : undefined}
          />
        ))}
      </div>
      <button type="button" className="btn btn-ghost btn-sm meal-add-item" onClick={() => setDrafts((list) => [...list, blankDraft()])}>
        Add another item
      </button>

      <div className="meal-totals" aria-label="Item totals">
        <span className="t-eyebrow">Total</span>
        <span className="num">
          {fmtInt(totals.kcal)} kcal · {fmtInt(totals.protein_g)} g protein · {fmtInt(totals.carbs_g)} g carbs · {fmtInt(totals.fat_g)} g fat
        </span>
      </div>
      {blocker && filled.length > 0 && <p className="sheet-hint">{blocker}</p>}

      <div className="af-pane-actions">
        <button type="button" className="btn btn-primary btn-lg af-pane-main" onClick={add} disabled={Boolean(blocker)}>
          Add to meal
        </button>
      </div>
    </div>
  )
}
