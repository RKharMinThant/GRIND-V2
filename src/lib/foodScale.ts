// Pure helpers that turn a food from search or the library into a meal item for a chosen portion.
import { clampNum, cleanName } from './mealClamp'
import type { NutrientHit, MealItemInput, SavedFood } from '../types/database'

const orNull = (v: number | null | undefined, hi: number) => (v == null ? null : clampNum(v, hi))

/** A search hit (nutrition per 100 g) scaled to `grams` eaten. */
export function scaleHit(hit: NutrientHit, grams: number): MealItemInput {
  const g = clampNum(grams, 5000)
  const f = g / 100
  const p = hit.per100g
  return {
    name: cleanName(hit.brand ? `${hit.name} (${hit.brand})` : hit.name, 120) || cleanName(hit.name, 120),
    grams: g,
    kcal: clampNum(p.kcal * f, 10000),
    protein_g: clampNum(p.protein_g * f, 1000),
    carbs_g: clampNum(p.carbs_g * f, 1000),
    fat_g: clampNum(p.fat_g * f, 1000),
    fiber_g: p.fiber_g == null ? null : clampNum(p.fiber_g * f, 1000),
  }
}

/** A saved food (nutrition per serving) scaled to `servings` eaten (0.5, 1, 2 ...). */
export function scaleSaved(food: SavedFood, servings: number): MealItemInput {
  const f = Number.isFinite(servings) && servings > 0 ? servings : 0
  return {
    name: cleanName(food.name, 120),
    grams: food.serving_g == null ? null : clampNum(food.serving_g * f, 5000),
    kcal: clampNum(food.kcal * f, 10000),
    protein_g: clampNum(food.protein_g * f, 1000),
    carbs_g: clampNum(food.carbs_g * f, 1000),
    fiber_g: orNull(food.fiber_g == null ? null : food.fiber_g * f, 1000),
    fat_g: clampNum(food.fat_g * f, 1000),
  }
}

/** A saved food from a hit: one serving (or 100 g when the hit has no serving). */
export function savedFoodFromHit(hit: NutrientHit): import('../types/database').SavedFoodInput {
  const grams = hit.serving?.grams ?? 100
  const item = scaleHit({ ...hit, brand: null }, grams)
  return {
    name: cleanName(hit.name, 120),
    brand: hit.brand,
    origin: hit.origin,
    origin_ref: hit.origin_ref,
    serving_label: hit.serving?.label ?? '100 g',
    serving_g: grams,
    kcal: item.kcal,
    protein_g: item.protein_g,
    carbs_g: item.carbs_g,
    fat_g: item.fat_g,
    fiber_g: item.fiber_g ?? null,
  }
}
