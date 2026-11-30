// UI-side helpers for the food screens: editable drafts of a meal item, validation, formatting.
// The maths itself lives in nutrition.ts (shared with the Edge Functions).

import { createId } from './id'
import { kcalFromMacros, scaleItem, type MissingField, type NutrientItem } from './nutrition'
import type { ActivityLevel, MealItem, MealItemInput, NutritionGoal } from '../types/database'

export const LIMITS = { grams: 5000, kcal: 5000, macro: 500, name: 120 } as const

export type DraftField = 'name' | 'grams' | 'kcal' | 'protein' | 'carbs' | 'fat'

/** An item being typed. Numbers are kept as strings so a half-typed value is never rewritten. */
export type Draft = {
  key: string
  name: string
  grams: string
  kcal: string
  protein: string
  carbs: string
  fat: string
  fiber: number | null
  /** Values at the last direct edit; editing grams scales from here so rounding never compounds. */
  base: NutrientItem | null
}

export const fmtNum = (n: number): string => String(Math.round(n * 10) / 10)

/** '' -> null (empty), a valid number -> number, anything else -> NaN. */
export function parseField(s: string): number | null {
  const t = s.trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : Number.NaN
}

export const blankDraft = (): Draft => ({
  key: createId(),
  name: '',
  grams: '',
  kcal: '',
  protein: '',
  carbs: '',
  fat: '',
  fiber: null,
  base: null,
})

type Source = Pick<MealItem, 'name' | 'grams' | 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g'>

export function draftFromItem(item: Source): Draft {
  return {
    key: createId(),
    name: item.name,
    grams: item.grams != null ? fmtNum(item.grams) : '',
    kcal: fmtNum(item.kcal),
    protein: fmtNum(item.protein_g),
    carbs: fmtNum(item.carbs_g),
    fat: fmtNum(item.fat_g),
    fiber: item.fiber_g ?? null,
    base: item.grams && item.grams > 0 ? { ...item, grams: item.grams } : null,
  }
}

const numOr = (s: string, fallback = 0): number => {
  const n = parseField(s)
  return n == null || Number.isNaN(n) ? fallback : n
}

/** Calories to use: the typed value, or the macros' worth when the box is empty. */
export function effectiveKcal(d: Draft): number {
  const typed = parseField(d.kcal)
  if (typed != null && !Number.isNaN(typed)) return typed
  return Math.round(kcalFromMacros(numOr(d.protein), numOr(d.carbs), numOr(d.fat)))
}

/** Placeholder for the calorie box while it is empty. */
export const kcalPlaceholder = (d: Draft): string => String(effectiveKcal({ ...d, kcal: '' }))

function snapshot(d: Draft): NutrientItem | null {
  const g = parseField(d.grams)
  if (g == null || Number.isNaN(g) || g <= 0) return null
  return {
    grams: g,
    kcal: effectiveKcal(d),
    protein_g: numOr(d.protein),
    carbs_g: numOr(d.carbs),
    fat_g: numOr(d.fat),
    fiber_g: d.fiber,
  }
}

/** Editing grams scales the other numbers from the last direct values (when the item has a portion). */
export function setGrams(d: Draft, value: string): Draft {
  const next = { ...d, grams: value }
  const g = parseField(value)
  if (!d.base || g == null || Number.isNaN(g) || g < 0) return next
  const s = scaleItem(d.base, g)
  return {
    ...next,
    kcal: fmtNum(s.kcal),
    protein: fmtNum(s.protein_g),
    carbs: fmtNum(s.carbs_g),
    fat: fmtNum(s.fat_g),
    fiber: s.fiber_g,
  }
}

/** Editing any other number is taken as given and becomes the new reference for later gram edits. */
export function setField(d: Draft, field: Exclude<DraftField, 'grams'>, value: string): Draft {
  const next = { ...d, [field]: value }
  return field === 'name' ? next : { ...next, base: snapshot(next) }
}

export type DraftIssue = { field: DraftField; message: string; /** Only shown once the field was left or a save was tried */ required: boolean }

function checkRange(value: string, max: number, label: string, field: DraftField): DraftIssue | null {
  const n = parseField(value)
  if (n == null) return null
  if (Number.isNaN(n)) return { field, message: `${label} must be a number`, required: false }
  if (n < 0) return { field, message: `${label} can't be negative`, required: false }
  if (n > max) return { field, message: `${label} is over ${max.toLocaleString()}`, required: false }
  return null
}

export function draftIssues(d: Draft): DraftIssue[] {
  const out: DraftIssue[] = []
  if (!d.name.trim()) out.push({ field: 'name', message: 'Give it a name', required: true })
  else if (d.name.trim().length > LIMITS.name) out.push({ field: 'name', message: `Keep the name under ${LIMITS.name} characters`, required: false })
  const ranges: [string, number, string, DraftField][] = [
    [d.grams, LIMITS.grams, 'Grams', 'grams'],
    [d.kcal, LIMITS.kcal, 'Calories', 'kcal'],
    [d.protein, LIMITS.macro, 'Protein', 'protein'],
    [d.carbs, LIMITS.macro, 'Carbs', 'carbs'],
    [d.fat, LIMITS.macro, 'Fat', 'fat'],
  ]
  for (const [v, max, label, field] of ranges) {
    const issue = checkRange(v, max, label, field)
    if (issue) out.push(issue)
  }
  if (!out.some((i) => i.field !== 'name') && effectiveKcal(d) <= 0) {
    out.push({ field: 'kcal', message: 'Add calories or at least one macro', required: true })
  }
  return out
}

export const isDraftValid = (d: Draft): boolean => draftIssues(d).length === 0

/** The item to save, or null when the draft isn't valid yet. */
export function draftToInput(d: Draft): MealItemInput | null {
  if (!isDraftValid(d)) return null
  const g = parseField(d.grams)
  return {
    name: d.name.trim(),
    grams: g == null || Number.isNaN(g) ? null : g,
    kcal: effectiveKcal(d),
    protein_g: numOr(d.protein),
    carbs_g: numOr(d.carbs),
    fat_g: numOr(d.fat),
    fiber_g: d.fiber,
  }
}

/** True when a draft has nothing typed in it (a spare blank row). */
export const isDraftBlank = (d: Draft): boolean =>
  !d.name.trim() && !d.grams && !d.kcal && !d.protein && !d.carbs && !d.fat

// ── Targets ──────────────────────────────────────────────────────────────────

const MISSING_WORDS: Record<MissingField, string> = {
  sex: 'sex',
  birth_date: 'birth date',
  height_cm: 'height',
  weight_kg: 'a body weight entry',
  activity_level: 'activity level',
  nutrition_goal: 'goal',
  goal_rate_kg: 'weekly pace',
}

/** "height, sex and a body weight entry" */
export function missingSummary(missing: MissingField[]): string {
  const words = missing.map((m) => MISSING_WORDS[m])
  if (words.length <= 1) return words[0] ?? ''
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

export const KG_PER_LB = 0.45359237
export const kgToLb = (kg: number): number => kg / KG_PER_LB

const round4 = (n: number) => Math.round(n * 10000) / 10000

/** Weekly pace choices in the user's unit. `kg` is what gets stored; the label is a tidy number of that unit. */
export function rateOptions(unit: 'kg' | 'lb'): { kg: number; label: string }[] {
  return unit === 'lb'
    ? [0.5, 1, 1.5].map((lb) => ({ kg: round4(lb * KG_PER_LB), label: `${lb} lb` }))
    : [0.25, 0.5, 0.75].map((kg) => ({ kg, label: `${kg} kg` }))
}

/** The option closest to a stored rate (so 0.5 kg still highlights something after switching to lb). */
export function nearestRate(kg: number, unit: 'kg' | 'lb'): number {
  return rateOptions(unit).reduce((best, o) => (Math.abs(o.kg - kg) < Math.abs(best - kg) ? o.kg : best), rateOptions(unit)[0].kg)
}

export const ACTIVITY_OPTIONS = [
  { value: 'sedentary', label: 'Sedentary', hint: 'Desk job, little exercise' },
  { value: 'light', label: 'Light', hint: 'Light exercise 1 to 3 days a week' },
  { value: 'moderate', label: 'Moderate', hint: 'Training 3 to 5 days a week' },
  { value: 'active', label: 'Active', hint: 'Hard training 6 to 7 days a week' },
  { value: 'very_active', label: 'Very active', hint: 'Physical job plus daily training' },
] as const

/** Why the calorie target can be higher on a big burn day */
export const BONUS_RULE = "Today's Fitbit burn is well above your usual, so GRIND adds half the extra."

export const fmtInt = (n: number): string => Math.round(n).toLocaleString()

/** Profile columns the food targets editor writes (migration 024, plus sex and birth date). */
export type NutritionPatch = {
  sex?: 'male' | 'female'
  birth_date?: string | null
  height_cm?: number | null
  nutrition_goal?: NutritionGoal | null
  goal_rate_kg?: number | null
  activity_level?: ActivityLevel | null
  protein_per_kg?: number | null
  target_mode?: 'auto' | 'custom'
  custom_kcal?: number | null
  custom_protein_g?: number | null
  custom_carbs_g?: number | null
  custom_fat_g?: number | null
  burn_bonus_enabled?: boolean
}
