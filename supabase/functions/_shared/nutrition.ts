// Pure calorie and protein maths for GRIND. No Deno or browser APIs and no imports, so the Edge
// Functions import it directly and the Vite app re-exports it from src/lib/nutrition.ts.
// All dates are YYYY-MM-DD strings.

export type Sex = 'male' | 'female'
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active'
export type NutritionGoal = 'lose' | 'maintain' | 'gain'
export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export const ACTIVITY: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
}

/** Used when the profile has no protein_per_kg yet. */
export const DEFAULT_PROTEIN_PER_KG = 2.0

export type Targets = {
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number
}

const round1 = (n: number) => Math.round(n * 10) / 10
const round10 = (n: number) => Math.round(n / 10) * 10
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** Whole years from birth date to a day. */
function wholeYears(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  let age = ty - by
  if (tm < bm || (tm === bm && td < bd)) age -= 1
  return age
}

/** Mifflin-St Jeor resting energy, kcal/day. */
export function bmrMifflin(p: { sex: Sex; weightKg: number; heightCm: number; age: number }): number {
  return 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161)
}

/** Daily kcal change for a goal: 7700 kcal per kg, spread over a week. Negative to lose. */
export function goalDeltaKcal(goal: NutritionGoal, rateKg: number): number {
  if (goal === 'maintain') return 0
  const magnitude = Math.round((rateKg * 7700) / 7)
  return goal === 'lose' ? -magnitude : magnitude
}

export type AutoInputs = {
  sex: Sex | null | undefined
  birthDate: string | null | undefined
  heightCm: number | null | undefined
  weightKg: number | null | undefined
  activity: ActivityLevel | null | undefined
  goal: NutritionGoal | null | undefined
  rateKg: number | null | undefined
  proteinPerKg: number | null | undefined
}

/** Missing-field names are the profile's column names (weight_kg is the latest body measurement). */
export type MissingField = 'sex' | 'birth_date' | 'height_cm' | 'weight_kg' | 'activity_level' | 'nutrition_goal' | 'goal_rate_kg'

/**
 * Protein (capped at 40% of calories), fat (25% of calories) and carbs for a calorie target.
 * If protein and fat would leave no room for carbs, fat shrinks to fit, to a floor of 20% of calories.
 */
function splitMacros(kcal: number, protein: number): Targets {
  const p = Math.min(protein, Math.floor((0.4 * kcal) / 4))
  let fat = Math.round((0.25 * kcal) / 9)
  if (kcal - p * 4 - fat * 9 < 0) fat = Math.max(Math.floor((0.2 * kcal) / 9), Math.floor((kcal - p * 4) / 9))
  const carbs = Math.max(0, Math.round((kcal - p * 4 - fat * 9) / 4))
  return { kcal, protein_g: p, carbs_g: carbs, fat_g: fat, fiber_g: Math.round((14 * kcal) / 1000) }
}

export function autoTargets(i: AutoInputs, today: string): Targets | { missing: MissingField[] } {
  const missing: MissingField[] = []
  if (!i.sex) missing.push('sex')
  if (!i.birthDate) missing.push('birth_date')
  if (!finite(i.heightCm)) missing.push('height_cm')
  if (!finite(i.weightKg)) missing.push('weight_kg')
  if (!i.activity) missing.push('activity_level')
  if (!i.goal) missing.push('nutrition_goal')
  else if (i.goal !== 'maintain' && !finite(i.rateKg)) missing.push('goal_rate_kg')
  if (missing.length > 0) return { missing }

  const age = Math.max(0, wholeYears(i.birthDate as string, today))
  const bmr = bmrMifflin({ sex: i.sex as Sex, weightKg: i.weightKg as number, heightCm: i.heightCm as number, age })
  const delta = goalDeltaKcal(i.goal as NutritionGoal, i.rateKg ?? 0)
  const floor = i.sex === 'male' ? 1500 : 1200
  const kcal = Math.max(floor, round10(bmr * ACTIVITY[i.activity as ActivityLevel] + delta))
  const protein = Math.round((i.weightKg as number) * (i.proteinPerKg ?? DEFAULT_PROTEIN_PER_KG))
  return splitMacros(kcal, protein) // caps protein at 40% of kcal
}

/** The nutrition columns of a profile row, plus sex and birth date. */
export type NutritionProfile = {
  sex?: Sex | null
  birth_date?: string | null
  height_cm?: number | string | null
  nutrition_goal?: NutritionGoal | null
  goal_rate_kg?: number | string | null
  activity_level?: ActivityLevel | null
  protein_per_kg?: number | string | null
  target_mode?: 'auto' | 'custom' | null
  custom_kcal?: number | null
  custom_protein_g?: number | null
  custom_carbs_g?: number | null
  custom_fat_g?: number | null
}

const numOrNull = (v: unknown): number | null => (v == null || v === '' ? null : finite(Number(v)) ? Number(v) : null)

export type ResolvedTargets = {
  targets: Targets | null
  mode: 'auto' | 'custom'
  /** Inputs that stop the auto targets from being computed (empty in custom mode with a calorie target). */
  missing: MissingField[]
}

/**
 * Custom mode with custom_kcal uses the custom numbers, filling missing macros by the auto split.
 * Otherwise the targets are computed from the profile and the latest weight.
 */
export function resolveTargets(profile: NutritionProfile, latestWeightKg: number | null | undefined, today: string): ResolvedTargets {
  const weight = numOrNull(latestWeightKg)
  const ppk = numOrNull(profile.protein_per_kg) ?? DEFAULT_PROTEIN_PER_KG

  if (profile.target_mode === 'custom' && profile.custom_kcal != null) {
    const kcal = profile.custom_kcal
    // The user's own numbers are used as given; only blanks are filled, so the macros add up to kcal
    const protein = profile.custom_protein_g ??
      (weight != null ? Math.min(Math.round(weight * ppk), Math.floor((0.4 * kcal) / 4)) : Math.round((0.3 * kcal) / 4))
    const fat = profile.custom_fat_g ?? Math.round((0.25 * kcal) / 9)
    const carbs = profile.custom_carbs_g ?? Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4))
    return {
      mode: 'custom',
      missing: [],
      targets: { kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, fiber_g: Math.round((14 * kcal) / 1000) },
    }
  }

  const auto = autoTargets(
    {
      sex: profile.sex,
      birthDate: profile.birth_date,
      heightCm: numOrNull(profile.height_cm),
      weightKg: weight,
      activity: profile.activity_level,
      goal: profile.nutrition_goal,
      rateKg: numOrNull(profile.goal_rate_kg),
      proteinPerKg: ppk,
    },
    today,
  )
  if ('missing' in auto) return { targets: null, mode: 'auto', missing: auto.missing }
  return { targets: auto, mode: 'auto', missing: [] }
}

export type BurnBonus =
  | { bonus: 0; reason: 'not_enough_history' | 'no_data_today' }
  | { bonus: number; median: number; threshold: number }

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/**
 * Extra calories earned by a day clearly more active than the user's own norm.
 * `pastDailyBurns` are full days, oldest first, excluding today. Fitbit's absolute numbers are
 * unreliable, so only the change from the user's own median counts.
 */
export function burnBonus(todayBurnKcal: number | null | undefined, pastDailyBurns: number[]): BurnBonus {
  const valid = pastDailyBurns.filter((n) => finite(n) && n > 0)
  if (valid.length < 14) return { bonus: 0, reason: 'not_enough_history' }
  if (!finite(todayBurnKcal) || todayBurnKcal <= 0) return { bonus: 0, reason: 'no_data_today' }
  const med = median(valid.slice(-28))
  const threshold = Math.max(300, 0.15 * med)
  const diff = todayBurnKcal - med
  if (diff < threshold) return { bonus: 0, median: med, threshold }
  return { bonus: Math.min(500, round10(0.5 * diff)), median: med, threshold }
}

/**
 * Splits a Fitbit 'activity' section (30 days ending on `date`) for burnBonus: today's total, and
 * the earlier days with a positive total, oldest first.
 */
export function splitBurns(
  days: { date: string; calories: number | null }[],
  date: string,
): { todayKcal: number | null; past: number[] } {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date))
  const today = sorted.find((d) => d.date === date)
  return {
    todayKcal: today?.calories ?? null,
    past: sorted.filter((d) => d.date < date && d.calories != null && d.calories > 0).map((d) => d.calories as number),
  }
}

export const kcalFromMacros = (protein: number, carbs: number, fat: number): number => 4 * protein + 4 * carbs + 9 * fat

export type NutrientItem = {
  grams: number | null
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number | null
}

/** Scales every number in an item to a new portion. An item with no grams can't be scaled and is returned as is. */
export function scaleItem<T extends NutrientItem>(item: T, newGrams: number): T {
  if (!item.grams || item.grams <= 0 || !finite(newGrams) || newGrams < 0) return item
  const r = newGrams / item.grams
  return {
    ...item,
    grams: round1(newGrams),
    kcal: round1(item.kcal * r),
    protein_g: round1(item.protein_g * r),
    carbs_g: round1(item.carbs_g * r),
    fat_g: round1(item.fat_g * r),
    fiber_g: item.fiber_g == null ? null : round1(item.fiber_g * r),
  }
}

export type Totals = { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number }

export function dayTotals(items: Pick<NutrientItem, 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g'>[]): Totals {
  const t = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 }
  for (const i of items) {
    t.kcal += Number(i.kcal) || 0
    t.protein_g += Number(i.protein_g) || 0
    t.carbs_g += Number(i.carbs_g) || 0
    t.fat_g += Number(i.fat_g) || 0
    t.fiber_g += Number(i.fiber_g) || 0
  }
  return {
    kcal: round1(t.kcal),
    protein_g: round1(t.protein_g),
    carbs_g: round1(t.carbs_g),
    fat_g: round1(t.fat_g),
    fiber_g: round1(t.fiber_g),
  }
}

export type Remaining = Totals & { over: boolean }

/** Target plus burn bonus minus eaten. Values go negative when over; `over` is for the calorie line. */
export function remaining(targets: Targets, totals: Totals, bonus = 0): Remaining {
  const kcal = round1(targets.kcal + bonus - totals.kcal)
  return {
    kcal,
    protein_g: round1(targets.protein_g - totals.protein_g),
    carbs_g: round1(targets.carbs_g - totals.carbs_g),
    fat_g: round1(targets.fat_g - totals.fat_g),
    fiber_g: round1(targets.fiber_g - totals.fiber_g),
    over: kcal < 0,
  }
}

/** Slot for a time of day, in minutes after local midnight. */
export function defaultSlotForMinutes(minutes: number): MealSlot {
  if (minutes < 10 * 60 + 30) return 'breakfast'
  if (minutes < 15 * 60) return 'lunch'
  if (minutes <= 17 * 60) return 'snack'
  return 'dinner'
}

/** Slot for a Date, read in the runtime's local time (the phone's, in the app). */
export function defaultSlotFor(date: Date): MealSlot {
  return defaultSlotForMinutes(date.getHours() * 60 + date.getMinutes())
}
