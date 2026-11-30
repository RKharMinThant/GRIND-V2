import { useId, useState } from 'react'
import {
  draftIssues,
  kcalPlaceholder,
  setField,
  setGrams,
  type Draft,
  type DraftField,
} from '../lib/nutritionUi'

type Props = {
  draft: Draft
  onChange: (next: Draft) => void
  onRemove?: () => void
  /** Show required-field errors straight away (after a failed save attempt) */
  showAll?: boolean
  /** "Item 2" for screen readers when several rows are on screen */
  label: string
}

const NUMBER_FIELDS: { field: Exclude<DraftField, 'name'>; label: string; unit: string }[] = [
  { field: 'grams', label: 'Grams', unit: 'g' },
  { field: 'kcal', label: 'Calories', unit: 'kcal' },
  { field: 'protein', label: 'Protein', unit: 'g' },
  { field: 'carbs', label: 'Carbs', unit: 'g' },
  { field: 'fat', label: 'Fat', unit: 'g' },
]

/** One food item as a small form. Editing grams scales the other numbers; editing them directly doesn't. */
export function MealItemFields({ draft, onChange, onRemove, showAll = false, label }: Props) {
  const uid = useId()
  const [touched, setTouched] = useState<Set<DraftField>>(() => new Set())
  const issues = draftIssues(draft)
  const errorFor = (field: DraftField) =>
    issues.find((i) => i.field === field && (!i.required || showAll || touched.has(field)))?.message

  const touch = (field: DraftField) => setTouched((s) => (s.has(field) ? s : new Set(s).add(field)))
  const nameError = errorFor('name')

  return (
    <div className="meal-item-fields" role="group" aria-label={label}>
      <div className="mif-head">
        <div className="field mif-name">
          <label htmlFor={`${uid}-name`}>Name</label>
          <input
            id={`${uid}-name`}
            type="text"
            value={draft.name}
            maxLength={120}
            placeholder="e.g. Grilled chicken"
            autoComplete="off"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${uid}-name-err` : undefined}
            onChange={(e) => onChange(setField(draft, 'name', e.target.value))}
            onBlur={() => touch('name')}
          />
          {nameError && (
            <p id={`${uid}-name-err`} className="mif-error" role="alert">
              {nameError}
            </p>
          )}
        </div>
        {onRemove && (
          <button type="button" className="mif-remove" onClick={onRemove} aria-label={`Remove ${draft.name.trim() || label}`}>
            <span aria-hidden>×</span>
          </button>
        )}
      </div>

      <div className="mif-grid">
        {NUMBER_FIELDS.map(({ field, label: text, unit }) => {
          const err = errorFor(field)
          const id = `${uid}-${field}`
          return (
            <div className="field mif-num" key={field}>
              <label htmlFor={id}>
                {text} <span className="mif-unit">({unit})</span>
              </label>
              <input
                id={id}
                className="num"
                type="text"
                inputMode="decimal"
                value={draft[field]}
                placeholder={field === 'kcal' ? kcalPlaceholder(draft) : '0'}
                autoComplete="off"
                aria-invalid={err ? true : undefined}
                aria-describedby={err ? `${id}-err` : undefined}
                onChange={(e) => onChange(field === 'grams' ? setGrams(draft, e.target.value) : setField(draft, field, e.target.value))}
                onBlur={() => touch(field)}
              />
              {err && (
                <p id={`${id}-err`} className="mif-error" role="alert">
                  {err}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
