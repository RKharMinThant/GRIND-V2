// Dev-only demo data and a network-free FoodApi for the add-food preview screens.
import type { FoodApi } from '../hooks/useFoodApi'
import type { DraftEntry } from '../lib/addFood'
import { FoodSearchError } from '../lib/foods'
import type { FoodHit, NutrientHit, SavedFood } from '../types/database'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const demoHits: FoodHit[] = [
  { origin: 'usda', origin_ref: '1102653', name: 'Banana, raw', brand: null, per100g: { kcal: 89, protein_g: 1.1, carbs_g: 22.8, fat_g: 0.3, fiber_g: 2.6 }, serving: { label: '1 medium (118 g)', grams: 118 } },
  { origin: 'usda', origin_ref: '1102654', name: 'Banana, dehydrated, or banana powder', brand: null, per100g: { kcal: 346, protein_g: 3.9, carbs_g: 88.3, fat_g: 1.8, fiber_g: 9.9 }, serving: null },
  { origin: 'off', origin_ref: '5000168001234', name: 'Banana & Oat Breakfast Bar', brand: 'Nature Valley', per100g: { kcal: 432, protein_g: 7.1, carbs_g: 63, fat_g: 16, fiber_g: 5.4 }, serving: { label: '1 bar (42 g)', grams: 42 } },
  { origin: 'off', origin_ref: '3017620422003', name: 'Banana Chips', brand: 'Holland & Barrett', per100g: null, serving: null },
  { origin: 'off', origin_ref: '8000500082379', name: 'Banana Protein Shake', brand: 'Optimum', per100g: null, serving: { label: '1 bottle (330 ml)', grams: 330 } },
  { origin: 'off', origin_ref: '5012345678900', name: 'Banana Yogurt Pot', brand: 'Local Dairy', per100g: null, serving: null },
]

/** What lookupBarcode returns for the nutrient-less hits above (the last one is unknown on purpose) */
const demoLookups: Record<string, NutrientHit> = {
  '3017620422003': { origin: 'off', origin_ref: '3017620422003', name: 'Banana Chips', brand: 'Holland & Barrett', per100g: { kcal: 519, protein_g: 2.3, carbs_g: 58, fat_g: 33.6, fiber_g: 6.1 }, serving: null },
  '8000500082379': { origin: 'off', origin_ref: '8000500082379', name: 'Banana Protein Shake', brand: 'Optimum', per100g: { kcal: 62, protein_g: 7.5, carbs_g: 5.1, fat_g: 1.2, fiber_g: null }, serving: { label: '1 bottle (330 ml)', grams: 330 } },
}

/** A hit with nutrition, for the portion preview screen */
export const demoPortionHit: NutrientHit = {
  origin: 'off', origin_ref: '5000168001234', name: 'Banana & Oat Breakfast Bar', brand: 'Nature Valley', per100g: { kcal: 432, protein_g: 7.1, carbs_g: 63, fat_g: 16, fiber_g: 5.4 }, serving: { label: '1 bar (42 g)', grams: 42 },
}

const base = { user_id: 'demo', last_used_at: null, created_at: '', updated_at: '' }
export const demoSaved: SavedFood[] = [
  { ...base, id: 's1', name: 'Whey protein shake', brand: 'MyProtein', origin: 'custom', origin_ref: null, serving_label: '1 scoop', serving_g: 30, kcal: 120, protein_g: 24, carbs_g: 3, fat_g: 1.5, fiber_g: 1, pinned: true },
  { ...base, id: 's2', name: 'Greek yogurt, 0%', brand: 'Fage', origin: 'off', origin_ref: '5201054000', serving_label: '1 pot (170 g)', serving_g: 170, kcal: 100, protein_g: 17, carbs_g: 6, fat_g: 0, fiber_g: 0, pinned: true },
  { ...base, id: 's3', name: 'Overnight oats', brand: null, origin: 'custom', origin_ref: null, serving_label: '1 bowl', serving_g: null, kcal: 410, protein_g: 22, carbs_g: 56, fat_g: 11, fiber_g: 8, pinned: false },
  { ...base, id: 's4', name: 'Sourdough toast', brand: null, origin: 'custom', origin_ref: null, serving_label: '1 slice', serving_g: 45, kcal: 115, protein_g: 4, carbs_g: 22, fat_g: 1, fiber_g: 1.5, pinned: false },
]

export const demoRecent = [
  { name: 'Chicken breast, grilled', grams: 200, kcal: 330, protein_g: 62, carbs_g: 0, fat_g: 7, fiber_g: 0 },
  { name: 'Jasmine rice', grams: 250, kcal: 325, protein_g: 7, carbs_g: 71, fat_g: 1, fiber_g: 1 },
  { name: 'Scrambled eggs', grams: 150, kcal: 225, protein_g: 15, carbs_g: 2, fat_g: 17, fiber_g: 0 },
]

export const demoDraft: DraftEntry[] = [
  { id: 'd1', source: 'search', item: { name: 'Banana, raw', grams: 118, kcal: 105, protein_g: 1.3, carbs_g: 26.9, fat_g: 0.4, fiber_g: 3.1 } },
  { id: 'd2', source: 'saved', item: { name: 'Whey protein shake', grams: 30, kcal: 120, protein_g: 24, carbs_g: 3, fat_g: 1.5, fiber_g: 1 } },
]

/** A FoodApi that answers from the demo data above. `cameraDenied` makes the Scan tab show its permission-denied state. */
export function demoFoodApi(opts: { cameraDenied?: boolean } = {}): FoodApi {
  let saved = demoSaved
  return {
    searchFoods: async (q) => {
      await wait(450)
      const t = q.trim().toLowerCase()
      return { hits: demoHits.filter((h) => `${h.name} ${h.brand ?? ''}`.toLowerCase().includes(t)), partial: true }
    },
    lookupBarcode: async (code) => {
      await wait(300)
      const looked = demoLookups[code]
      if (looked) return looked
      const hit = demoHits.find((h) => h.origin === 'off' && h.origin_ref === code)
      if (!hit || !hit.per100g) throw new FoodSearchError('not_found')
      return hit as NutrientHit
    },
    listSavedFoods: async () => {
      await wait(150)
      return saved
    },
    saveFood: async (input) => {
      const food: SavedFood = {
        ...base,
        id: `s${Date.now()}`,
        name: input.name,
        brand: input.brand ?? null,
        origin: input.origin ?? 'custom',
        origin_ref: input.origin_ref ?? null,
        serving_label: input.serving_label ?? '1 serving',
        serving_g: input.serving_g ?? null,
        kcal: input.kcal,
        protein_g: input.protein_g ?? 0,
        carbs_g: input.carbs_g ?? 0,
        fat_g: input.fat_g ?? 0,
        fiber_g: input.fiber_g ?? null,
        pinned: input.pinned ?? false,
      }
      saved = [food, ...saved]
      return food
    },
    setPinned: async (id, pinned) => {
      saved = saved.map((f) => (f.id === id ? { ...f, pinned } : f))
    },
    deleteSavedFood: async (id) => {
      saved = saved.filter((f) => f.id !== id)
    },
    touchSavedFood: async () => {},
    fetchRecentItems: async () => demoRecent,
    copyMeals: async () => 4,
    fetchMealsOn: async () => [],
    openCamera: async () => {
      if (opts.cameraDenied) throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' })
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
    },
  }
}
