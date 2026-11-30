// Pure helpers for the add-food flow: the meal draft, portion defaults and the create-food form.
import { clampNum } from './mealClamp'
import { scaleHit, scaleSaved } from './foodScale'
import type { RecentItem } from './foods'
import type { FoodHit, NutrientHit, MealItemInput, MealSource, SavedFood, SavedFoodInput } from '../types/database'

/** Where a draft item came from. The first one decides the meal's source. */
export type DraftSource = 'search' | 'barcode' | 'saved' | 'quick' | 'photo'
export type DraftEntry = { id: string; item: MealItemInput; source: DraftSource }

const r1 = (n: number) => Math.round(n * 10) / 10

export function draftTotals(entries: Pick<DraftEntry, 'item'>[]) {
  let kcal = 0
  let protein_g = 0
  let carbs_g = 0
  let fat_g = 0
  for (const { item } of entries) {
    kcal += item.kcal || 0
    protein_g += item.protein_g ?? 0
    carbs_g += item.carbs_g ?? 0
    fat_g += item.fat_g ?? 0
  }
  return { kcal: r1(kcal), protein_g: r1(protein_g), carbs_g: r1(carbs_g), fat_g: r1(fat_g) }
}

/** The meal's source is where its first item came from. */
export function mealSourceFor(entries: Pick<DraftEntry, 'source'>[]): MealSource {
  return entries[0]?.source ?? 'quick'
}

// ---------------------------------------------------------------- portions

/** What a portion step is about to add. */
export type PortionTarget =
  | { kind: 'hit'; hit: NutrientHit; source: 'search' | 'barcode' }
  | { kind: 'saved'; food: SavedFood }
  | { kind: 'recent'; item: RecentItem }

export type Portion = {
  /** What the amount box counts */
  unit: 'g' | 'serving'
  defaultAmount: number
  /** Grams in one serving, when known (enables the servings stepper and a serving chip) */
  servingG: number | null
  servingLabel: string | null
  max: number
  chips: { label: string; amount: number }[]
  scale: (amount: number) => MealItemInput
  source: DraftSource
}

export const MAX_GRAMS = 5000
export const MAX_SERVINGS = 100

/** Parses what was typed in an amount box: decimal comma allowed, empty or junk is null. */
export function parseAmount(s: string): number | null {
  const t = s.trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/** Grams to start on: the serving when it's known, else 100 g. */
export function defaultGrams(hit: Pick<FoodHit, 'serving'>): number {
  const g = hit.serving?.grams
  return g && g > 0 ? r1(Math.min(g, MAX_GRAMS)) : 100
}

const GRAM_CHIPS = [50, 100, 150, 200]

function gramChips(servingG: number | null) {
  const chips: { label: string; amount: number }[] = []
  if (servingG != null && servingG > 0) chips.push({ label: '1 serving', amount: r1(servingG) })
  for (const g of GRAM_CHIPS) if (!chips.some((c) => c.amount === g)) chips.push({ label: `${g} g`, amount: g })
  return chips
}

function scaleRecent(item: RecentItem, f: number): MealItemInput {
  const k = Number.isFinite(f) && f > 0 ? f : 0
  return {
    name: item.name,
    grams: item.grams == null ? null : clampNum(item.grams * k, MAX_GRAMS),
    kcal: clampNum(item.kcal * k, 10000),
    protein_g: clampNum((item.protein_g ?? 0) * k, 1000),
    carbs_g: clampNum((item.carbs_g ?? 0) * k, 1000),
    fat_g: clampNum((item.fat_g ?? 0) * k, 1000),
    fiber_g: item.fiber_g == null ? null : clampNum(item.fiber_g * k, 1000),
  }
}

export function portionFor(target: PortionTarget): Portion {
  if (target.kind === 'hit') {
    const { hit } = target
    const servingG = hit.serving && hit.serving.grams > 0 ? hit.serving.grams : null
    return {
      unit: 'g',
      defaultAmount: defaultGrams(hit),
      servingG,
      servingLabel: hit.serving?.label ?? null,
      max: MAX_GRAMS,
      chips: gramChips(servingG),
      scale: (g) => scaleHit(hit, g),
      source: target.source,
    }
  }
  if (target.kind === 'saved') {
    const { food } = target
    if (food.serving_g != null && food.serving_g > 0) {
      const sg = food.serving_g
      return {
        unit: 'g',
        defaultAmount: r1(Math.min(sg, MAX_GRAMS)),
        servingG: sg,
        servingLabel: food.serving_label,
        max: MAX_GRAMS,
        chips: gramChips(sg),
        scale: (g) => scaleSaved(food, g / sg),
        source: 'saved',
      }
    }
    return {
      unit: 'serving',
      defaultAmount: 1,
      servingG: null,
      servingLabel: food.serving_label,
      max: MAX_SERVINGS,
      chips: [0.5, 1, 1.5, 2].map((n) => ({ label: `${n}×`, amount: n })),
      scale: (n) => scaleSaved(food, n),
      source: 'saved',
    }
  }
  const { item } = target
  if (item.grams != null && item.grams > 0) {
    const base = item.grams
    return {
      unit: 'g',
      defaultAmount: r1(Math.min(base, MAX_GRAMS)),
      servingG: null,
      servingLabel: null,
      max: MAX_GRAMS,
      chips: gramChips(null),
      scale: (g) => scaleRecent(item, g / base),
      source: 'saved',
    }
  }
  return {
    unit: 'serving',
    defaultAmount: 1,
    servingG: null,
    servingLabel: null,
    max: MAX_SERVINGS,
    chips: [0.5, 1, 1.5, 2].map((n) => ({ label: `${n}×`, amount: n })),
    scale: (n) => scaleRecent(item, n),
    source: 'saved',
  }
}

/** Half-serving steps for the stepper, held to (0, max]. Works in the portion's own unit. */
export function stepAmount(p: Pick<Portion, 'unit' | 'servingG' | 'max'>, amount: number, dir: 1 | -1): number {
  const step = p.unit === 'g' ? (p.servingG ?? 0) / 2 : 0.5
  if (!(step > 0)) return amount
  // Land on the half-serving grid first, so 1.3 servings steps to 1.5 and not 1.8
  const n = Math.round((amount / step) * 1000) / 1000
  const next = dir > 0 ? Math.floor(n + 1e-9) + 1 : Math.ceil(n - 1e-9) - 1
  return r1(Math.min(p.max, Math.max(step, next * step)))
}

/** Servings shown beside the amount, when the portion has a serving size. */
export function servingsOf(p: Pick<Portion, 'unit' | 'servingG'>, amount: number): number | null {
  if (p.unit === 'serving') return amount
  return p.servingG ? Math.round((amount / p.servingG) * 100) / 100 : null
}

// ---------------------------------------------------------------- barcode input

export const digitsOnly = (s: string): string => s.replace(/\D/g, '').slice(0, 14)

/** EAN-8, UPC-A (12), EAN-13 and ITF-14 lengths, as typed by hand. */
export const isPlausibleBarcode = (s: string): boolean => /^\d{8}$|^\d{12,14}$/.test(s)

// ---------------------------------------------------------------- create-food form

export type FoodForm = {
  name: string
  brand: string
  serving_label: string
  serving_g: string
  kcal: string
  protein: string
  carbs: string
  fat: string
  fiber: string
}

export const blankFoodForm = (): FoodForm => ({
  name: '',
  brand: '',
  serving_label: '',
  serving_g: '',
  kcal: '',
  protein: '',
  carbs: '',
  fat: '',
  fiber: '',
})

/** The food to save, or what's wrong with the form. Numbers are held to what the database accepts. */
export function parseFoodForm(f: FoodForm): { ok: true; input: SavedFoodInput } | { ok: false; error: string } {
  const name = f.name.trim()
  if (!name) return { ok: false, error: 'Give the food a name' }
  const num = (s: string, max: number): number | null | 'bad' => {
    const n = parseAmount(s)
    if (s.trim() === '') return null
    if (n == null || n < 0 || n > max) return 'bad' as const
    return n
  }
  const kcal = num(f.kcal, 10000)
  if (kcal === 'bad') return { ok: false, error: 'Calories must be a number up to 10,000' }
  const protein = num(f.protein, 1000)
  const carbs = num(f.carbs, 1000)
  const fat = num(f.fat, 1000)
  const fiber = num(f.fiber, 1000)
  if ([protein, carbs, fat, fiber].includes('bad')) return { ok: false, error: 'Protein, carbs, fat and fiber must be numbers up to 1,000' }
  const servingG = num(f.serving_g, MAX_GRAMS)
  if (servingG === 'bad' || servingG === 0) return { ok: false, error: 'Serving grams must be between 0 and 5,000' }
  const p = (protein as number | null) ?? 0
  const c = (carbs as number | null) ?? 0
  const fa = (fat as number | null) ?? 0
  const k = kcal ?? Math.round(p * 4 + c * 4 + fa * 9)
  if (k <= 0) return { ok: false, error: 'Add calories or at least one macro' }
  return {
    ok: true,
    input: {
      name,
      brand: f.brand.trim() || null,
      origin: 'custom',
      serving_label: f.serving_label.trim() || (servingG ? `${servingG} g` : '1 serving'),
      serving_g: servingG as number | null,
      kcal: clampNum(k, 10000),
      protein_g: clampNum(p, 1000),
      carbs_g: clampNum(c, 1000),
      fat_g: clampNum(fa, 1000),
      fiber_g: (fiber as number | null) == null ? null : clampNum(fiber as number, 1000),
    },
  }
}
