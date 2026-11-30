import { describe, expect, it } from 'vitest'
import {
  blankDraft,
  draftFromItem,
  draftIssues,
  draftToInput,
  effectiveKcal,
  missingSummary,
  nearestRate,
  rateOptions,
  setField,
  setGrams,
} from './nutritionUi'

const chicken = draftFromItem({ name: 'Chicken', grams: 100, kcal: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6, fiber_g: 0 })

describe('drafts', () => {
  it('scales the other numbers when grams change', () => {
    const d = setGrams(chicken, '200')
    expect(d.kcal).toBe('330')
    expect(d.protein).toBe('62')
  })
  it('scales from the last direct edit, not from the previous scale', () => {
    const d = setGrams(setGrams(chicken, '50'), '100')
    expect(d.kcal).toBe('165')
  })
  it('keeps typed numbers when a macro is edited directly, and rebases later gram edits', () => {
    const edited = setField(chicken, 'protein', '40')
    expect(edited.kcal).toBe('165')
    expect(setGrams(edited, '200').protein).toBe('80')
  })
  it('fills calories from macros when the box is empty', () => {
    const d = { ...blankDraft(), name: 'Shake', protein: '25', carbs: '10', fat: '5' }
    expect(effectiveKcal(d)).toBe(185)
    expect(draftToInput(d)?.kcal).toBe(185)
  })
  it('flags bad numbers and missing names', () => {
    expect(draftIssues({ ...blankDraft(), name: 'x', kcal: '-5' }).map((i) => i.field)).toContain('kcal')
    expect(draftIssues({ ...blankDraft(), name: 'x', protein: '9999' })[0].message).toMatch(/over/)
    expect(draftIssues(blankDraft()).some((i) => i.field === 'name' && i.required)).toBe(true)
    expect(draftToInput({ ...blankDraft(), name: 'x' })).toBeNull()
  })
})

describe('labels', () => {
  it('joins missing fields in plain words', () => {
    expect(missingSummary(['height_cm', 'sex', 'weight_kg'])).toBe('height, sex and a body weight entry')
    expect(missingSummary(['sex'])).toBe('sex')
  })
  it('offers tidy lb paces that map to exact kg', () => {
    expect(rateOptions('lb').map((o) => o.label)).toEqual(['0.5 lb', '1 lb', '1.5 lb'])
    expect(rateOptions('lb')[0].kg).toBeCloseTo(0.2268, 4)
    expect(rateOptions('kg').map((o) => o.kg)).toEqual([0.25, 0.5, 0.75])
    expect(nearestRate(0.5, 'lb')).toBeCloseTo(0.4536, 4)
  })
})
