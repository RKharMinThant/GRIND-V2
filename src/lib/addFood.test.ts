import { describe, expect, it } from 'vitest'
import {
  blankFoodForm,
  defaultGrams,
  digitsOnly,
  draftTotals,
  isPlausibleBarcode,
  mealSourceFor,
  parseAmount,
  parseFoodForm,
  portionFor,
  servingsOf,
  stepAmount,
  type DraftEntry,
} from './addFood'
import type { NutrientHit, SavedFood } from '../types/database'

const hit: NutrientHit = {
  origin: 'off', origin_ref: '1', name: 'Oat bar', brand: 'Acme',
  per100g: { kcal: 400, protein_g: 10, carbs_g: 60, fat_g: 12, fiber_g: 5 },
  serving: { label: '1 bar (40 g)', grams: 40 },
}
const bare: NutrientHit = { ...hit, serving: null }
const saved: SavedFood = {
  id: 'a', user_id: 'u', name: 'Shake', brand: null, origin: 'custom', origin_ref: null,
  serving_label: '1 scoop', serving_g: null, kcal: 120, protein_g: 24, carbs_g: 3, fat_g: 1.5, fiber_g: null,
  pinned: false, last_used_at: null, created_at: '', updated_at: '',
}
const entry = (source: DraftEntry['source'], kcal: number, protein = 0): DraftEntry => ({ id: source + kcal, source, item: { name: 'x', kcal, protein_g: protein } })

describe('draftTotals / mealSourceFor', () => {
  it('sums the items and tolerates missing macros', () => {
    expect(draftTotals([entry('search', 100.04, 5), entry('quick', 50.06)])).toEqual({ kcal: 150.1, protein_g: 5, carbs_g: 0, fat_g: 0 })
    expect(draftTotals([])).toEqual({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 })
  })
  it('takes the source of the first item, quick when empty', () => {
    expect(mealSourceFor([entry('barcode', 1), entry('quick', 1)])).toBe('barcode')
    expect(mealSourceFor([])).toBe('quick')
  })
})

describe('portions', () => {
  it('starts on the serving, else 100 g', () => {
    expect(defaultGrams(hit)).toBe(40)
    expect(defaultGrams(bare)).toBe(100)
  })
  it('offers a serving chip first and no duplicates', () => {
    const p = portionFor({ kind: 'hit', hit: { ...hit, serving: { label: '50 g', grams: 50 } }, source: 'search' })
    expect(p.chips.map((c) => c.amount)).toEqual([50, 100, 150, 200])
    expect(portionFor({ kind: 'hit', hit, source: 'search' }).chips.map((c) => c.amount)).toEqual([40, 50, 100, 150, 200])
    expect(portionFor({ kind: 'hit', hit: bare, source: 'search' }).chips.map((c) => c.amount)).toEqual([50, 100, 150, 200])
  })
  it('scales a hit through scaleHit', () => {
    const p = portionFor({ kind: 'hit', hit, source: 'barcode' })
    expect(p.scale(40).kcal).toBe(160)
    expect(p.source).toBe('barcode')
  })
  it('counts servings for a saved food without grams, and grams when it has them', () => {
    const a = portionFor({ kind: 'saved', food: saved })
    expect([a.unit, a.defaultAmount]).toEqual(['serving', 1])
    expect(a.scale(2).kcal).toBe(240)
    const b = portionFor({ kind: 'saved', food: { ...saved, serving_g: 30 } })
    expect([b.unit, b.defaultAmount]).toEqual(['g', 30])
    expect(b.scale(60).protein_g).toBe(48)
    expect(b.scale(60).grams).toBe(60)
  })
  it('re-adds a recent item at the same grams and scales from there', () => {
    const p = portionFor({ kind: 'recent', item: { name: 'Rice', grams: 150, kcal: 195, protein_g: 4, carbs_g: 42, fat_g: 0.4, fiber_g: null } })
    expect(p.defaultAmount).toBe(150)
    expect(p.scale(150).kcal).toBe(195)
    expect(p.scale(300).kcal).toBe(390)
    const noGrams = portionFor({ kind: 'recent', item: { name: 'Cake', grams: null, kcal: 300, protein_g: 3, carbs_g: 40, fat_g: 10, fiber_g: null } })
    expect(noGrams.unit).toBe('serving')
    expect(noGrams.scale(2).kcal).toBe(600)
  })
  it('steps by half servings on the half-serving grid', () => {
    const p = { unit: 'g' as const, servingG: 40, max: 5000 }
    expect(stepAmount(p, 40, 1)).toBe(60)
    expect(stepAmount(p, 50, 1)).toBe(60)
    expect(stepAmount(p, 50, -1)).toBe(40)
    expect(stepAmount(p, 20, -1)).toBe(20)
    expect(stepAmount({ unit: 'serving', servingG: null, max: 100 }, 1, -1)).toBe(0.5)
    expect(stepAmount({ unit: 'serving', servingG: null, max: 100 }, 100, 1)).toBe(100)
    expect(stepAmount({ unit: 'g', servingG: null, max: 5000 }, 100, 1)).toBe(100)
  })
  it('reports servings', () => {
    expect(servingsOf({ unit: 'g', servingG: 40 }, 60)).toBe(1.5)
    expect(servingsOf({ unit: 'g', servingG: null }, 60)).toBeNull()
    expect(servingsOf({ unit: 'serving', servingG: null }, 2)).toBe(2)
  })
})

describe('inputs', () => {
  it('parses amounts', () => {
    expect(parseAmount('1,5')).toBe(1.5)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
  })
  it('keeps barcode digits only', () => {
    expect(digitsOnly('50-1234 5678a')).toBe('5012345678')
    expect(isPlausibleBarcode('12345678')).toBe(true)
    expect(isPlausibleBarcode('123456789')).toBe(false)
    expect(isPlausibleBarcode('5012345678900')).toBe(true)
  })
})

describe('parseFoodForm', () => {
  const ok = { ...blankFoodForm(), name: ' Shake ', kcal: '120', protein: '24' }
  it('builds a custom food', () => {
    const r = parseFoodForm({ ...ok, serving_g: '30', serving_label: '1 scoop' })
    expect(r.ok && r.input).toMatchObject({ name: 'Shake', origin: 'custom', kcal: 120, protein_g: 24, serving_g: 30, serving_label: '1 scoop', fiber_g: null })
  })
  it('works kcal out from macros and defaults the label', () => {
    const r = parseFoodForm({ ...blankFoodForm(), name: 'x', protein: '10', carbs: '10', fat: '10' })
    expect(r.ok && r.input.kcal).toBe(170)
    expect(r.ok && r.input.serving_label).toBe('1 serving')
  })
  it('refuses a missing name, nothing to count, and out-of-range numbers', () => {
    expect(parseFoodForm(blankFoodForm()).ok).toBe(false)
    expect(parseFoodForm({ ...blankFoodForm(), name: 'x' }).ok).toBe(false)
    expect(parseFoodForm({ ...ok, kcal: '10001' }).ok).toBe(false)
    expect(parseFoodForm({ ...ok, serving_g: '0' }).ok).toBe(false)
    expect(parseFoodForm({ ...ok, protein: '-1' }).ok).toBe(false)
  })
})
