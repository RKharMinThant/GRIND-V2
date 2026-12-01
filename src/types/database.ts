import type { NotificationPrefs } from '../lib/push'
import type { DistanceUnit, WeekStart, WeightUnit } from '../lib/units'
import type { LogHealthFields } from '../health/types'

export type Profile = {
  id: string
  display_name: string | null
  weekly_goal?: number | null
  /** Steps ring goal (migration 015) */
  daily_step_goal?: number | null
  /** Notification toggles (migration 017); a missing key means off */
  notification_prefs?: NotificationPrefs | null
  /** Display preferences (migration 016) */
  distance_unit?: DistanceUnit | null
  weight_unit?: WeightUnit | null
  week_start?: WeekStart | null
  /** Used for GRIND Age (migration 019) */
  birth_date?: string | null
  sex?: 'male' | 'female' | null
  /** Nutrition targets inputs (migration 024) */
  height_cm?: number | null
  nutrition_goal?: NutritionGoal | null
  /** kg per week, 0–1 */
  goal_rate_kg?: number | null
  activity_level?: ActivityLevel | null
  /** Protein grams per kg of body weight, 1.0–3.0 */
  protein_per_kg?: number | null
  target_mode?: 'auto' | 'custom' | null
  custom_kcal?: number | null
  custom_protein_g?: number | null
  custom_carbs_g?: number | null
  custom_fat_g?: number | null
  burn_bonus_enabled?: boolean | null
  created_at: string
}

export type NutritionGoal = 'lose' | 'maintain' | 'gain'
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active'
export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export type MealSource = 'photo' | 'quick' | 'agent' | 'search' | 'barcode' | 'saved' | 'copy'

export const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const satisfies readonly MealSlot[]

/** One food or drink in a meal (migration 024). Numbers are for the portion eaten. */
export type MealItem = {
  id: string
  meal_id: string
  user_id: string
  name: string
  grams: number | null
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number | null
  sort_order: number
  created_at: string
}

export type MealItemInput = {
  name: string
  grams?: number | null
  kcal: number
  protein_g?: number
  carbs_g?: number
  fat_g?: number
  fiber_g?: number | null
}

export type Meal = {
  id: string
  user_id: string
  /** Local calendar date, YYYY-MM-DD */
  eaten_on: string
  slot: MealSlot
  source: MealSource
  note: string | null
  photo_path: string | null
  created_at: string
  updated_at: string
  items: MealItem[]
}

/** A food from USDA or Open Food Facts (mirrors FoodHit in supabase/functions/_shared/foodSources.ts). Numbers per 100 g. */
export type FoodHit = {
  origin: 'usda' | 'off'
  origin_ref: string
  name: string
  brand: string | null
  /** Null for Open Food Facts search hits: they come without nutrients, so look the barcode up (lookupBarcode) first */
  per100g: Per100g | null
  serving: { label: string; grams: number } | null
}

export type Per100g = { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number | null }

/** A hit that carries its nutrition, ready to portion */
export type NutrientHit = FoodHit & { per100g: Per100g }

export type SavedFoodOrigin = 'custom' | 'usda' | 'off'

/** A food in the user's library (migration 025). Numbers are per serving. */
export type SavedFood = {
  id: string
  user_id: string
  name: string
  brand: string | null
  origin: SavedFoodOrigin
  origin_ref: string | null
  serving_label: string
  serving_g: number | null
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number | null
  pinned: boolean
  last_used_at: string | null
  created_at: string
  updated_at: string
}

export type SavedFoodInput = {
  name: string
  brand?: string | null
  origin?: SavedFoodOrigin
  origin_ref?: string | null
  serving_label?: string
  serving_g?: number | null
  kcal: number
  protein_g?: number
  carbs_g?: number
  fat_g?: number
  fiber_g?: number | null
  pinned?: boolean
}

export type Log = {
  id: string
  user_id: string
  log_date: string
  workout: string
  workout_type: string | null
  /** Comma-separated focus areas, e.g. "Chest,Triceps,Abs" */
  focus_areas: string | null
  duration: string | null
  meal: string | null
  notes: string | null
  /** Protein intake in grams for this session / day */
  protein_g: number | null
  /** Creatine intake in grams for this session / day */
  creatine_g: number | null
  photo_path: string | null
  created_at: string
  updated_at: string
} & LogHealthFields

export type LogInsert = {
  log_date: string
  workout: string
  workout_type?: string | null
  focus_areas?: string | null
  duration?: string | null
  meal?: string | null
  notes?: string | null
  protein_g?: number | null
  creatine_g?: number | null
  photo_path?: string | null
} & Partial<LogHealthFields>

export type LogUpdate = Partial<LogInsert>

/** One working set (reps + load) */
export type LiftSet = {
  reps: number
  weight: number
}

/** User-managed lift on the Progress board (not tied to session logs) */
export type TrackedLift = {
  id: string
  user_id: string
  muscle_group: string
  exercise_name: string
  /** Derived: number of sets (length of sets_detail) */
  sets: number
  /** Derived summary (first set reps) — kept for legacy / simple queries */
  reps: number
  /** Derived summary (first set weight) */
  weight: number
  unit: 'kg' | 'lb'
  /** Per-set prescription */
  sets_detail: LiftSet[]
  prev_sets: number | null
  prev_reps: number | null
  prev_weight: number | null
  prev_sets_detail: LiftSet[] | null
  sort_order: number
  created_at: string
  updated_at: string
}

export type TrackedLiftInput = {
  muscle_group: string
  exercise_name: string
  /** Preferred: full set list. If omitted, falls back to sets/reps/weight. */
  sets_detail?: LiftSet[]
  sets?: number
  reps?: number
  weight?: number
  unit?: 'kg' | 'lb'
}

/** One lift in a workout template: which tracked lift, and the sets x reps to aim for. */
export type WorkoutTemplateItem = {
  lift_id: string
  sets: number
  reps: number
}

/** A named group of tracked lifts. 'auto' templates are learned from history until the user saves them. */
export type WorkoutTemplate = {
  id: string
  user_id: string
  name: string
  workout_type: string | null
  /** Comma-separated focus areas, same format as Log.focus_areas */
  focus_areas: string | null
  items: WorkoutTemplateItem[]
  source: 'user' | 'auto'
  position: number
  last_used_at: string | null
  created_at: string
  updated_at: string
}

/** Build a uniform set list from legacy scalars. */
export function expandUniformSets(sets: number, reps: number, weight: number): LiftSet[] {
  const n = Math.max(0, Math.floor(sets))
  if (n === 0) return []
  const r = Math.max(0, Math.floor(reps))
  const w = Math.max(0, Number(weight) || 0)
  return Array.from({ length: n }, () => ({ reps: r, weight: w }))
}

/** Normalize raw JSON / legacy rows into LiftSet[]. */
export function parseSetsDetail(
  raw: unknown,
  fallback?: { sets: number; reps: number; weight: number },
): LiftSet[] {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((item) => {
      const o = item as Record<string, unknown>
      return {
        reps: Math.max(0, Math.floor(Number(o.reps) || 0)),
        weight: Math.max(0, Number(o.weight) || 0),
      }
    })
  }
  if (fallback && fallback.sets > 0) {
    return expandUniformSets(fallback.sets, fallback.reps, fallback.weight)
  }
  return []
}

export function summarizeSets(detail: LiftSet[]): { sets: number; reps: number; weight: number } {
  if (!detail.length) return { sets: 0, reps: 0, weight: 0 }
  return {
    sets: detail.length,
    reps: detail[0].reps,
    weight: detail[0].weight,
  }
}

/**
 * Muscle groups for the Progress lift board.
 * Kept short so the picker is a clean grid (not a chip dump).
 */
export const MUSCLE_GROUPS = [
  'Chest',
  'Back',
  'Shoulders',
  'Biceps',
  'Triceps',
  'Legs',
  'Glutes',
  'Core',
  'Full Body',
] as const

export type MuscleGroup = (typeof MUSCLE_GROUPS)[number]

export const WORKOUT_TYPES = [
  'Strength',
  'Cardio',
  'HIIT',
  'Flexibility',
  'Swim',
  'Cycle',
  'Other',
] as const

export type WorkoutType = (typeof WORKOUT_TYPES)[number]

/** Body / session focus — multi-select */
export const FOCUS_AREAS = [
  'Chest',
  'Back',
  'Shoulders',
  'Biceps',
  'Triceps',
  'Arms',
  'Forearms',
  'Core',
  'Abs',
  'Legs',
  'Quads',
  'Hamstrings',
  'Glutes',
  'Calves',
  'Full Body',
  'Mobility',
] as const

export type FocusArea = (typeof FOCUS_AREAS)[number]

export const PROTEIN_PRESETS = [20, 25, 30, 40, 50] as const
export const CREATINE_PRESETS = [3, 5, 10] as const

export function parseFocusAreas(value: string | null | undefined): string[] {
  if (!value?.trim()) return []
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export function serializeFocusAreas(areas: string[]): string | null {
  if (!areas.length) return null
  return areas.join(',')
}

export function formatFocusAreas(value: string | null | undefined): string {
  return parseFocusAreas(value).join(' · ')
}

/** Canonical title for one-tap rest days (matches log wizard Rest split). */
export const REST_WORKOUT = 'Rest'

export function isRestLog(workout: string | null | undefined): boolean {
  const w = workout?.trim().toLowerCase()
  return w === 'rest' || w === 'rest day'
}

export function parseGrams(value: string): number | null {
  const t = value.trim()
  if (!t) return null
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 10) / 10
}

export function formatGrams(value: number | null | undefined, unit = 'g'): string | null {
  if (value == null || Number.isNaN(value)) return null
  const rounded = Number.isInteger(value) ? String(value) : String(value)
  return `${rounded}${unit}`
}
