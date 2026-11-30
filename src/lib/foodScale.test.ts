import { describe, expect, it } from 'vitest'
import { savedFoodFromHit, scaleHit, scaleSaved } from './foodScale'
import type { NutrientHit, SavedFood } from '../types/database'

const hit: NutrientHit = {
  origin: 'off',
  origin_ref: '8000500082379',
  name: 'Nutella',
  brand: 'Ferrero',
  per100g: { kcal: 539, protein_g: 6.3, carbs_g: 57.5, fat_g: 30.9, fiber_g: null },
  serving: { label: '15 g', grams: 15 },
}

const saved: SavedFood = {
  id: 'a', user_id: 'u', name: 'Protein shake', brand: null, origin: 'custom', origin_ref: null,
  serving_label: '1 scoop', serving_g: 30, kcal: 120, protein_g: 24, carbs_g: 3, fat_g: 1.5, fiber_g: 1,
  pinned: false, last_used_at: null, created_at: '', updated_at: '',
}

describe('scaleHit', () => {
  it('scales per-100g numbers to the grams eaten and rounds to 0.1', () => {
    const i = scaleHit(hit, 15)
    expect(i).toEqual({ name: 'Nutella (Ferrero)', grams: 15, kcal: 80.9, protein_g: 0.9, carbs_g: 8.6, fat_g: 4.6, fiber_g: null })
  })
  it('clamps to the column ranges and survives bad grams', () => {
    expect(scaleHit(hit, 999999).grams).toBe(5000)
    expect(scaleHit(hit, NaN).kcal).toBe(0)
    expect(scaleHit(hit, -5).grams).toBe(0)
  })
})

describe('scaleSaved', () => {
  it('scales per-serving numbers', () => {
    expect(scaleSaved(saved, 2)).toEqual({ name: 'Protein shake', grams: 60, kcal: 240, protein_g: 48, carbs_g: 6, fat_g: 3, fiber_g: 2 })
  })
  it('keeps grams and fiber null when unknown', () => {
    const i = scaleSaved({ ...saved, serving_g: null, fiber_g: null }, 0.5)
    expect(i.grams).toBeNull()
    expect(i.fiber_g).toBeNull()
    expect(i.kcal).toBe(60)
  })
  it('treats a non-positive serving count as nothing eaten', () => {
    expect(scaleSaved(saved, 0).kcal).toBe(0)
    expect(scaleSaved(saved, -1).kcal).toBe(0)
  })
})

describe('savedFoodFromHit', () => {
  it('stores one serving, or 100 g when no serving is known', () => {
    expect(savedFoodFromHit(hit)).toMatchObject({ origin: 'off', origin_ref: '8000500082379', serving_label: '15 g', serving_g: 15, kcal: 80.9, brand: 'Ferrero', name: 'Nutella' })
    expect(savedFoodFromHit({ ...hit, serving: null })).toMatchObject({ serving_label: '100 g', serving_g: 100, kcal: 539 })
  })
})
