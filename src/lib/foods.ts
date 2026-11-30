import { invokeFunction, type FunctionErrorPayload } from './invokeFunction'
import { supabase } from './supabase'
import type { FoodHit, NutrientHit, MealItemInput, MealSlot, SavedFood, SavedFoodInput } from '../types/database'

export { savedFoodFromHit, scaleHit, scaleSaved } from './foodScale'

export type FoodSearchResult = { hits: FoodHit[]; degraded?: boolean; partial?: boolean }

export type FoodErrorCode = 'rate_limited' | 'not_found' | 'upstream' | 'bad_request' | 'agents_not_allowed'

export const FOOD_MESSAGES: Record<FoodErrorCode, string> = {
  rate_limited: "You've searched a lot. Try again in a little while, or add the food by hand.",
  not_found: "Couldn't find that one. Try another search or add it by hand.",
  upstream: "Food search isn't responding right now. Try again, or add the food by hand.",
  bad_request: 'Type at least 2 letters to search.',
  agents_not_allowed: 'Food search is only available in the GRIND app.',
}

export class FoodSearchError extends Error {
  readonly code: FoodErrorCode
  constructor(code: FoodErrorCode) {
    super(FOOD_MESSAGES[code])
    this.name = 'FoodSearchError'
    this.code = code
  }
}

const isCode = (v: unknown): v is FoodErrorCode => typeof v === 'string' && v in FOOD_MESSAGES

const callOptions = {
  offline: "Couldn't reach GRIND. Check your connection and try again.",
  describe: () => FOOD_MESSAGES.upstream,
  map: (_status: number, payload: FunctionErrorPayload) => (isCode(payload?.error) ? new FoodSearchError(payload.error) : null),
}

/** Searches USDA and Open Food Facts. Throws FoodSearchError (or an offline Error) with a friendly message. */
export async function searchFoods(q: string): Promise<FoodSearchResult> {
  const data = await invokeFunction<FoodSearchResult>('food-search', { action: 'search', q: q.trim() }, callOptions)
  return { hits: data.hits ?? [], degraded: data.degraded, partial: data.partial }
}

/** One packaged food by barcode. Throws FoodSearchError('not_found') when it isn't known. */
export async function lookupBarcode(code: string): Promise<NutrientHit> {
  const data = await invokeFunction<{ hit: NutrientHit }>('food-search', { action: 'barcode', code: code.trim() }, callOptions)
  if (!data?.hit) throw new FoodSearchError('not_found')
  return data.hit
}

// ---------------------------------------------------------------- saved foods

const SAVED_COLUMNS =
  'id, user_id, name, brand, origin, origin_ref, serving_label, serving_g, kcal, protein_g, carbs_g, fat_g, fiber_g, pinned, last_used_at, created_at, updated_at'

const nOrNull = (v: unknown): number | null => (v == null ? null : Number(v))

function normalizeSaved(r: Record<string, unknown>): SavedFood {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    name: String(r.name),
    brand: (r.brand as string | null) ?? null,
    origin: r.origin as SavedFood['origin'],
    origin_ref: (r.origin_ref as string | null) ?? null,
    serving_label: String(r.serving_label),
    serving_g: nOrNull(r.serving_g),
    kcal: Number(r.kcal) || 0,
    protein_g: Number(r.protein_g) || 0,
    carbs_g: Number(r.carbs_g) || 0,
    fat_g: Number(r.fat_g) || 0,
    fiber_g: nOrNull(r.fiber_g),
    pinned: r.pinned === true,
    last_used_at: (r.last_used_at as string | null) ?? null,
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  }
}

/** The user's saved foods: pinned first, then most recently used. */
export async function listSavedFoods(): Promise<SavedFood[]> {
  const { data, error } = await supabase
    .from('saved_foods')
    .select(SAVED_COLUMNS)
    .order('pinned', { ascending: false })
    .order('last_used_at', { ascending: false, nullsFirst: false })
    .order('name', { ascending: true })
    .limit(500)
  if (error) throw error
  return ((data as Record<string, unknown>[]) ?? []).map(normalizeSaved)
}

/**
 * Saves a food. A food already saved from the same source (same origin and origin_ref) is returned
 * as it is instead of failing on the unique index.
 */
export async function saveFood(input: SavedFoodInput): Promise<SavedFood> {
  const row = {
    name: input.name.trim().slice(0, 120),
    brand: input.brand?.trim().slice(0, 80) || null,
    origin: input.origin ?? 'custom',
    origin_ref: input.origin_ref ?? null,
    serving_label: input.serving_label?.trim().slice(0, 40) || '1 serving',
    serving_g: input.serving_g ?? null,
    kcal: input.kcal,
    protein_g: input.protein_g ?? 0,
    carbs_g: input.carbs_g ?? 0,
    fat_g: input.fat_g ?? 0,
    fiber_g: input.fiber_g ?? null,
    pinned: input.pinned ?? false,
  }
  const { data, error } = await supabase.from('saved_foods').insert(row).select(SAVED_COLUMNS).single()
  if (error) {
    if (error.code === '23505' && row.origin_ref) {
      const { data: existing } = await supabase
        .from('saved_foods')
        .select(SAVED_COLUMNS)
        .eq('origin', row.origin)
        .eq('origin_ref', row.origin_ref)
        .maybeSingle()
      if (existing) return normalizeSaved(existing as Record<string, unknown>)
    }
    if (error.code === '54000') throw new Error('Your saved foods are full (500). Delete some to add more.')
    throw error
  }
  return normalizeSaved(data as Record<string, unknown>)
}

export async function setPinned(id: string, pinned: boolean): Promise<void> {
  const { error } = await supabase.from('saved_foods').update({ pinned }).eq('id', id)
  if (error) throw error
}

export async function deleteSavedFood(id: string): Promise<void> {
  const { error } = await supabase.from('saved_foods').delete().eq('id', id)
  if (error) throw error
}

/** Marks a saved food as just used, so it floats to the top of the list. */
export async function touchSavedFood(id: string): Promise<void> {
  const { error } = await supabase.from('saved_foods').update({ last_used_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------- copy meals and recents

/** Copies the meals on `from` (optionally one slot) to `to`. Resolves with how many meals were copied. */
export async function copyMeals(from: string, to: string, slot?: MealSlot | null): Promise<number> {
  const { data, error } = await supabase.rpc('copy_meals', { p_from: from, p_to: to, p_slot: slot ?? null })
  if (error) {
    if (error.code === '22023') throw new Error("Can't copy these meals: pick a different day or slot.")
    throw error
  }
  return Number(data) || 0
}

export type RecentItem = MealItemInput & { grams: number | null; fiber_g: number | null }

/** Items the user logged in the last `days` days, newest first, one per distinct name (case-insensitive). */
export async function fetchRecentItems(days = 30, limit = 20): Promise<RecentItem[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const { data, error } = await supabase
    .from('meal_items')
    .select('name, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, created_at')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(400)
  if (error) throw error
  const seen = new Set<string>()
  const out: RecentItem[] = []
  for (const r of (data as Record<string, unknown>[]) ?? []) {
    const key = String(r.name).trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push({
      name: String(r.name),
      grams: nOrNull(r.grams),
      kcal: Number(r.kcal) || 0,
      protein_g: Number(r.protein_g) || 0,
      carbs_g: Number(r.carbs_g) || 0,
      fat_g: Number(r.fat_g) || 0,
      fiber_g: nOrNull(r.fiber_g),
    })
    if (out.length >= limit) break
  }
  return out
}
