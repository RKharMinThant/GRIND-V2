// Dev-only demo data for the /preview design page. Never imported by production code.
// Dates are relative to "today" so the screens always look current.

import { currentWeekStart, type GrindAgeFactor, type GrindAgeOk } from '../health/grindAge'
import type { PushState } from '../hooks/usePush'
import { addDays, toLocalDateString } from '../lib/dates'
import type { LiftHistoryPoint } from '../lib/overload'
import { volumeOf } from '../lib/overload'
import type { NotificationPrefs } from '../lib/push'
import { calcStreakStats } from '../lib/streaks'
import type { DistanceUnit, WeekStart, WeightUnit } from '../lib/units'
import { EMPTY_HEALTH_FIELDS } from '../health/types'
import { createDraft, finishDraft, toggleSet, updateSet, type SessionDraft } from '../lib/session'
import { MUSCLE_GROUPS, type LiftSet, type Log, type TrackedLift, type WorkoutTemplate } from '../types/database'

/** Marker so a production bundle can be grepped for leaked preview code. */
export const __preview_fixture = true

export const PREVIEW_USER_ID = 'preview-user'

export const profile = {
  displayName: 'Andy',
  email: 'andy@example.com',
  weeklyGoal: 4,
  dailyStepGoal: 10000,
  distanceUnit: 'km' as DistanceUnit,
  weightUnit: 'kg' as WeightUnit,
  weekStart: 1 as WeekStart,
  birthDate: '1996-03-14',
  sex: 'male' as const,
  notificationPrefs: {
    readiness: true,
    workout_done: true,
    rest_day: true,
    weekly_report: true,
    streak_risk: true,
    step_goal: false,
    inactivity: false,
    recovery_milestone: false,
    fitbit_expired: true,
  } satisfies NotificationPrefs,
}

export const pushState: PushState = {
  support: 'supported',
  configured: true,
  permission: 'granted',
  subscribed: true,
  busy: false,
  error: null,
  enable: async () => {},
  disable: async () => {},
  sendTest: async () => {},
}

// ── Logs: ~10 weeks, 3 days on / 1 rest, evenings ─────────────────────────────

/** ~6 months of training so the Trends charts have a real shape */
const WEEKS = 26
const DAYS = WEEKS * 7

type Session = {
  workout: string
  type: string
  focus: string
  durations: string[]
  meals: string[]
  notes: (string | null)[]
}

const SESSIONS: Session[] = [
  {
    workout: 'Push Day',
    type: 'Strength',
    focus: 'Chest,Shoulders,Triceps',
    durations: ['1h 10m', '1h 5m', '1h 15m', '1h'],
    meals: ['Chicken rice bowl, eggs', 'Greek yogurt and oats', 'Salmon, sweet potato'],
    notes: ['Bench felt strong. Added a rep on the last set.', null, 'Shoulders a bit tight, warmed up longer.'],
  },
  {
    workout: 'Pull Day',
    type: 'Strength',
    focus: 'Back,Biceps,Forearms',
    durations: ['1h 10m', '1h', '55m', '1h 5m'],
    meals: ['Beef stir fry', 'Tuna wrap, banana', 'Chicken pasta'],
    notes: [null, 'Rows moved well. Grip gave out before the back did.', null],
  },
  {
    workout: 'Leg Day',
    type: 'Strength',
    focus: 'Quads,Hamstrings,Glutes,Calves',
    durations: ['1h 20m', '1h 15m', '1h 10m', '1h 25m'],
    meals: ['Big pasta dinner', 'Rice, chicken, veg', 'Burrito bowl'],
    notes: ['Squats were heavy. Walked out wobbly.', null, 'New squat PR on the top set.'],
  },
]

function logAt(date: string, fields: Partial<Log> & Pick<Log, 'workout'>, seed: number): Log {
  // Evening sessions: logged around 19:30–21:00 local
  const created = new Date(`${date}T${19 + (seed % 2)}:${seed % 2 ? '45' : '15'}:00`)
  return {
    id: `demo-log-${date}`,
    user_id: PREVIEW_USER_ID,
    log_date: date,
    workout_type: null,
    focus_areas: null,
    duration: null,
    meal: null,
    notes: null,
    protein_g: null,
    creatine_g: null,
    photo_path: null,
    created_at: created.toISOString(),
    updated_at: created.toISOString(),
    ...EMPTY_HEALTH_FIELDS,
    ...fields,
  }
}

function buildLogs(): Log[] {
  const today = toLocalDateString()
  const out: Log[] = []
  // Rest days that were not logged (so the streak is realistic rather than 70 days)
  const unloggedRest = new Set([1, 4, 6])
  for (let k = 0; k < DAYS; k++) {
    const date = addDays(today, -k)
    const pos = k % 4 // 0,1,2 = train · 3 = rest
    if (pos === 3) {
      if (unloggedRest.has(Math.floor(k / 4))) continue
      out.push(logAt(date, { workout: 'Rest' }, k))
      continue
    }
    // Walk the push → pull → legs rotation backwards in time
    const cycle = Math.floor(k / 4)
    const session = SESSIONS[(((cycle * 3 + (2 - pos)) % 3) + 3) % 3]
    out.push(
      logAt(
        date,
        {
          workout: session.workout,
          workout_type: session.type,
          focus_areas: session.focus,
          duration: session.durations[k % session.durations.length],
          meal: session.meals[k % session.meals.length],
          notes: session.notes[k % session.notes.length],
          protein_g: [140, 155, 165, 150][k % 4],
          creatine_g: k % 5 === 0 ? null : 5,
        },
        k,
      ),
    )
  }
  return out.sort((a, b) => (a.log_date < b.log_date ? 1 : -1))
}

export const logs: Log[] = buildLogs()
export const stats = calcStreakStats(logs.map((l) => l.log_date))
export const photoUrls: Record<string, string> = {}

// ── Tracked lifts with ~26 weekly snapshots each ─────────────────────────────

type LiftSpec = {
  group: (typeof MUSCLE_GROUPS)[number]
  name: string
  start: number
  step: number
  reps: [number, number, number]
}

const LIFT_SPECS: LiftSpec[] = [
  { group: 'Chest', name: 'Bench Press', start: 70, step: 2.5, reps: [8, 8, 6] },
  { group: 'Chest', name: 'Incline Dumbbell Press', start: 24, step: 1, reps: [10, 9, 8] },
  { group: 'Back', name: 'Barbell Row', start: 65, step: 2.5, reps: [8, 8, 8] },
  { group: 'Back', name: 'Lat Pulldown', start: 55, step: 2.5, reps: [10, 10, 8] },
  { group: 'Shoulders', name: 'Overhead Press', start: 42.5, step: 1.25, reps: [8, 7, 6] },
  { group: 'Legs', name: 'Back Squat', start: 90, step: 5, reps: [6, 6, 5] },
  { group: 'Legs', name: 'Romanian Deadlift', start: 80, step: 5, reps: [8, 8, 8] },
  { group: 'Biceps', name: 'EZ-Bar Curl', start: 30, step: 1.25, reps: [10, 9, 8] },
]

const SNAPSHOTS = 26

function snapshotSets(spec: LiftSpec, i: number): LiftSet[] {
  // Weight climbs most weeks with two plateaus; reps dip a little right after a jump. Half the nominal
  // step per jump keeps six months of progress believable.
  const jumps = Math.max(0, Math.floor(i * 0.5) - (i > 5 ? 1 : 0) - (i > 16 ? 1 : 0))
  const weight = Math.round((spec.start + spec.step * 0.8 * jumps) / 0.25) * 0.25
  const dip = i > 0 && i !== 5 && i % 3 === 0 ? 1 : 0
  return spec.reps.map((reps) => ({ reps: Math.max(3, reps - dip), weight }))
}

function buildLifts(): { lifts: TrackedLift[]; history: LiftHistoryPoint[] } {
  const today = toLocalDateString()
  const lifts: TrackedLift[] = []
  const history: LiftHistoryPoint[] = []
  LIFT_SPECS.forEach((spec, n) => {
    const id = `demo-lift-${n + 1}`
    const snaps = Array.from({ length: SNAPSHOTS }, (_, i) => {
      const date = addDays(today, -(SNAPSHOTS - 1 - i) * 7 - (n % 3))
      const sets = snapshotSets(spec, i)
      const recorded = new Date(`${date}T20:${String(10 + n * 3).padStart(2, '0')}:00`).toISOString()
      return { sets, recorded }
    })
    snaps.forEach((s, i) =>
      history.push({
        id: `${id}-h${i + 1}`,
        lift_id: id,
        sets_detail: s.sets,
        unit: 'kg',
        volume: volumeOf(s.sets),
        recorded_at: s.recorded,
      }),
    )
    const cur = snaps[SNAPSHOTS - 1].sets
    const prev = snaps[SNAPSHOTS - 2].sets
    const sameGroupBefore = LIFT_SPECS.slice(0, n).filter((x) => x.group === spec.group).length
    lifts.push({
      id,
      user_id: PREVIEW_USER_ID,
      muscle_group: spec.group,
      exercise_name: spec.name,
      sets: cur.length,
      reps: cur[0].reps,
      weight: cur[0].weight,
      unit: 'kg',
      sets_detail: cur,
      prev_sets: prev.length,
      prev_reps: prev[0].reps,
      prev_weight: prev[0].weight,
      prev_sets_detail: prev,
      sort_order: sameGroupBefore,
      created_at: snaps[0].recorded,
      updated_at: snaps[SNAPSHOTS - 1].recorded,
    })
  })
  return { lifts, history }
}

const built = buildLifts()
export const lifts: TrackedLift[] = built.lifts
export const liftHistory: LiftHistoryPoint[] = built.history

/** Same grouping the app builds in useTrackedLifts. */
export const byMuscle: { group: string; lifts: TrackedLift[] }[] = MUSCLE_GROUPS.flatMap((group) => {
  const list = lifts.filter((l) => l.muscle_group === group)
  return list.length ? [{ group, lifts: list }] : []
})

export async function fetchHistory(liftId: string, limit = 24): Promise<LiftHistoryPoint[]> {
  return liftHistory.filter((h) => h.lift_id === liftId).slice(-limit)
}

export async function fetchAllHistory(): Promise<LiftHistoryPoint[]> {
  return [...liftHistory].sort((a, b) => (a.recorded_at < b.recorded_at ? -1 : 1))
}

// ── GRIND Age ─────────────────────────────────────────────────────────────────

const factors: GrindAgeFactor[] = [
  { id: 'sleep_hours', label: 'Sleep', value: 6.4, unit: 'h', target: '7–8 h', years: 1.2 },
  { id: 'sleep_consistency', label: 'Sleep consistency', value: 42, unit: 'min', target: '≤ 30 min drift', years: 0.6 },
  { id: 'steps', label: 'Daily steps', value: 9840, unit: 'steps', target: '8,000+ steps', years: -0.4 },
  { id: 'lower_zones', label: 'Easy cardio (zones 1–3)', value: 118, unit: 'min/wk', target: '150+ min/wk', years: 0.3 },
  { id: 'higher_zones', label: 'Hard cardio (zones 4–5)', value: 42, unit: 'min/wk', target: '75+ min/wk', years: 0.2 },
  { id: 'strength', label: 'Strength training', value: 195, unit: 'min/wk', target: '60+ min/wk', years: -0.6 },
  { id: 'resting_hr', label: 'Resting heart rate', value: 56, unit: 'bpm', target: '≤ 60 bpm', years: -0.4 },
  { id: 'vo2max', label: 'VO₂ max', value: 41.2, unit: 'ml/kg/min', target: '≥ 43 ml/kg/min', years: 0.7, estimated: true },
  { id: 'lean_mass', label: 'Lean mass (FFMI)', value: null, unit: 'kg/m²', target: '18–22 kg/m²', years: null },
]

// Ten weekly readings, oldest first, drifting down with some week-to-week wobble
const AGE_TREND = [32.4, 32.5, 32.2, 32.3, 32.0, 32.1, 31.9, 31.8, 31.9, 31.6]
const thisWeek = currentWeekStart(toLocalDateString())

export const grindAgeData: GrindAgeOk = {
  status: 'ok',
  weekStart: thisWeek,
  computedAt: new Date().toISOString(),
  result: {
    chronologicalAge: 30,
    grindAge: 31.6,
    factors,
    missing: ['lean_mass'],
  },
  pace: 0.8,
  history: AGE_TREND.map((grindAge, i) => ({
    weekStart: addDays(thisWeek, -(AGE_TREND.length - 1 - i) * 7),
    grindAge,
  })),
}

/** A brand-new account: no readings yet, so no pace and no trend. */
export const grindAgeNewData: GrindAgeOk = { ...grindAgeData, pace: null, history: [] }

// ── Sample day for the single-session sheet ──────────────────────────────────

export const sampleLog: Log = logs.find((l) => l.workout !== 'Rest' && l.notes) ?? logs[0]

// ── Food ─────────────────────────────────────────────────────────────────────

import type { NutritionTargetsState } from '../hooks/useNutritionTargets'
import { dayTotals, type Targets } from '../lib/nutrition'
import type { Meal, MealItem, MealItemInput } from '../types/database'

export const foodTargets: Targets = { kcal: 2450, protein_g: 160, carbs_g: 270, fat_g: 68, fiber_g: 34 }

const mkItem = (mealId: string, n: number, i: Omit<MealItem, 'id' | 'meal_id' | 'user_id' | 'sort_order' | 'created_at'>): MealItem => ({
  ...i,
  id: `${mealId}-i${n}`,
  meal_id: mealId,
  user_id: PREVIEW_USER_ID,
  sort_order: n,
  created_at: `2026-01-01T0${n}:00:00Z`,
})

const todayStr = toLocalDateString()
const mkMeal = (id: string, slot: Meal['slot'], source: Meal['source'], photo: boolean, note: string | null, items: Parameters<typeof mkItem>[2][]): Meal => ({
  id,
  user_id: PREVIEW_USER_ID,
  eaten_on: todayStr,
  slot,
  source,
  note,
  photo_path: photo ? `${PREVIEW_USER_ID}/${id}/1.jpg` : null,
  created_at: `2026-01-01T0${id.length}:00:00Z`,
  updated_at: `2026-01-01T0${id.length}:00:00Z`,
  items: items.map((it, n) => mkItem(id, n, it)),
})

export const foodMeals: Meal[] = [
  mkMeal('m1', 'breakfast', 'photo', true, 'cooked in butter', [
    { name: 'Scrambled eggs', grams: 150, kcal: 225, protein_g: 15, carbs_g: 2, fat_g: 17, fiber_g: 0 },
    { name: 'Sourdough toast', grams: 60, kcal: 150, protein_g: 5, carbs_g: 29, fat_g: 1, fiber_g: 2 },
  ]),
  mkMeal('m2', 'lunch', 'quick', false, null, [
    { name: 'Chicken breast, grilled', grams: 200, kcal: 330, protein_g: 62, carbs_g: 0, fat_g: 7, fiber_g: 0 },
    { name: 'Jasmine rice', grams: 250, kcal: 325, protein_g: 7, carbs_g: 71, fat_g: 1, fiber_g: 1 },
  ]),
  mkMeal('m3', 'snack', 'quick', false, null, [
    { name: 'Whey shake', grams: null, kcal: 140, protein_g: 25, carbs_g: 4, fat_g: 2, fiber_g: 0 },
  ]),
]

/** Over the calorie target: neutral wording, no alarm colour. */
export const foodMealsOver: Meal[] = [
  ...foodMeals,
  mkMeal('m4', 'dinner', 'photo', false, null, [
    { name: 'Pepperoni pizza', grams: 480, kcal: 1400, protein_g: 56, carbs_g: 150, fat_g: 58, fiber_g: 6 },
  ]),
]

/** Earlier days for the Food week strip: a light day, a heavy one, and a few near target. */
const pastDay = (daysAgo: number, id: string, rows: [Meal['slot'], string, number, number][]): Meal[] =>
  rows.map(([slot, name, kcal, protein], n) => ({
    ...mkMeal(`${id}${n}`, slot, 'quick', false, null, [
      { name, grams: null, kcal, protein_g: protein, carbs_g: Math.round((kcal * 0.45) / 4), fat_g: Math.round((kcal * 0.3) / 9), fiber_g: 4 },
    ]),
    eaten_on: addDays(todayStr, -daysAgo),
  }))

export const foodPastMeals: Meal[] = [
  ...pastDay(1, 'p1', [['breakfast', 'Oats and berries', 480, 22], ['lunch', 'Chicken wrap', 720, 46], ['dinner', 'Salmon and rice', 850, 52], ['snack', 'Greek yoghurt', 260, 24]]),
  ...pastDay(2, 'p2', [['breakfast', 'Pancakes', 820, 20], ['lunch', 'Burger and fries', 1150, 48], ['dinner', 'Pasta bolognese', 940, 44], ['snack', 'Ice cream', 310, 5]]),
  ...pastDay(3, 'p3', [['breakfast', 'Eggs on toast', 450, 24], ['lunch', 'Tuna salad', 610, 44], ['dinner', 'Steak and potatoes', 900, 58]]),
  ...pastDay(4, 'p4', [['lunch', 'Chicken bowl', 780, 54], ['dinner', 'Stir fry', 700, 38]]),
  ...pastDay(5, 'p5', [['breakfast', 'Protein smoothie', 420, 36], ['lunch', 'Turkey sandwich', 640, 38], ['dinner', 'Curry and rice', 1020, 40], ['snack', 'Almonds', 200, 7]]),
  ...pastDay(6, 'p6', [['breakfast', 'Granola bowl', 520, 16], ['dinner', 'Pizza (2 slices)', 780, 32]]),
]

/** Today plus the six days before it, as the Food page loads them. */
export const foodWeekMeals: Meal[] = [...foodMeals, ...foodPastMeals]
export const foodWeekMealsOver: Meal[] = [...foodMealsOver, ...foodPastMeals]

export const foodTotalsNormal = dayTotals(foodMeals.flatMap((m) => m.items))
export const foodTotalsOver = dayTotals(foodMealsOver.flatMap((m) => m.items))

const burn = { bonus: 0, reason: 'not_enough_history' } as const
const baseNutrition: NutritionTargetsState = {
  targets: foodTargets,
  mode: 'auto',
  bonus: 0,
  burn,
  missing: [],
  latestWeightKg: 80,
  loading: false,
  error: null,
  refreshWeight: async () => {},
}

export const nutritionNormal = baseNutrition
export const nutritionBonus: NutritionTargetsState = {
  ...baseNutrition,
  bonus: 280,
  burn: { bonus: 280, median: 2600, threshold: 390 },
}
export const nutritionSetup: NutritionTargetsState = {
  ...baseNutrition,
  targets: null,
  missing: ['height_cm', 'nutrition_goal', 'activity_level', 'weight_kg'],
  latestWeightKg: null,
}

/** What the scanner would return for a plate of eggs, toast and avocado. */
export const scanItems: MealItemInput[] = [
  { name: 'Fried eggs (2)', grams: 100, kcal: 196, protein_g: 13.6, carbs_g: 0.8, fat_g: 15, fiber_g: 0 },
  { name: 'Sourdough toast', grams: 60, kcal: 150, protein_g: 5, carbs_g: 29, fat_g: 1, fiber_g: 2 },
  { name: 'Avocado', grams: 70, kcal: 112, protein_g: 1.4, carbs_g: 6, fat_g: 10.3, fiber_g: 4.7 },
]

/** A plain placeholder image, so the preview needs no network or storage. */
export const mealPhotoPlaceholder =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#7a8a5a"/><circle cx="120" cy="120" r="78" fill="#e8e2cf"/><circle cx="96" cy="108" r="26" fill="#f2c94c"/><circle cx="150" cy="138" r="30" fill="#6b8f3c"/></svg>',
  )

// ── Six months of data for the Trends screens (deterministic) ────────────────

/** Small seeded generator so every load draws the same charts */
function seeded(seed: number) {
  let s = seed
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296
}

const HISTORY_DAYS = 180

/** Meals for the 173 days before the Food fixtures' week: about one in eight days unlogged */
function buildMetricMeals(): Meal[] {
  const r = seeded(11)
  const today = toLocalDateString()
  const out: Meal[] = []
  for (let k = 7; k <= HISTORY_DAYS; k++) {
    if (r() < 0.12) continue
    const date = addDays(today, -k)
    // Weekends run heavier; everything wanders around the target
    const dow = new Date(`${date}T12:00:00`).getDay()
    const kcal = Math.round(foodTargets.kcal * (0.82 + r() * 0.34 + (dow === 0 || dow === 6 ? 0.1 : 0)))
    const protein = Math.round(foodTargets.protein_g * (0.72 + r() * 0.4))
    const slots: Meal['slot'][] = ['breakfast', 'lunch', 'dinner']
    const shares = [0.27, 0.35, 0.38]
    slots.forEach((slot, n) => {
      const id = `mm-${k}-${n}`
      const k1 = Math.round(kcal * shares[n])
      out.push({
        id,
        user_id: PREVIEW_USER_ID,
        eaten_on: date,
        slot,
        source: 'quick',
        note: null,
        photo_path: null,
        created_at: `${date}T1${n}:00:00Z`,
        updated_at: `${date}T1${n}:00:00Z`,
        items: [
          {
            id: `${id}-i0`,
            meal_id: id,
            user_id: PREVIEW_USER_ID,
            name: ['Oats and berries', 'Chicken rice bowl', 'Salmon and potatoes'][n],
            grams: null,
            kcal: k1,
            protein_g: Math.round(protein * shares[n]),
            carbs_g: Math.round((k1 * 0.45) / 4),
            fat_g: Math.round((k1 * 0.3) / 9),
            fiber_g: 5,
            sort_order: 0,
            created_at: `${date}T1${n}:00:00Z`,
          },
        ],
      })
    })
  }
  return out
}

/** Everything the Trends builders read for nutrition: today's meals, the last week, then the rest */
export const metricMeals: Meal[] = [...foodMeals, ...foodPastMeals, ...buildMetricMeals()]

/** Weigh-ins on most days, drifting down about 5 kg with day-to-day noise */
export const weights: { measured_on: string; weight_kg: number; created_at: string }[] = (() => {
  const r = seeded(5)
  const today = toLocalDateString()
  const out: { measured_on: string; weight_kg: number; created_at: string }[] = []
  for (let k = HISTORY_DAYS; k >= 0; k--) {
    if (r() < 0.28) continue
    const kg = 84.2 - (HISTORY_DAYS - k) * 0.027 + (r() - 0.5) * 1.1
    const date = addDays(today, -k)
    out.push({ measured_on: date, weight_kg: Math.round(kg * 10) / 10, created_at: `${date}T07:30:00Z` })
  }
  return out
})()

/** Weekly GRIND Age rows, 26 weeks, easing down to the card's current value */
export const grindAgeRows: { week_start: string; grind_age: number; chronological_age: number }[] = (() => {
  const r = seeded(9)
  return Array.from({ length: 26 }, (_, i) => ({
    week_start: addDays(thisWeek, -(25 - i) * 7),
    grind_age: Math.round((i === 25 ? 31.6 : 33 - i * 0.056 + (r() - 0.5) * 0.4) * 10) / 10,
    chronological_age: 30,
  }))
})()

// ── Templates and live session (preview screens: templates, session, session-summary, quicklog) ──

const TEMPLATE_STAMP = new Date(`${addDays(toLocalDateString(), -30)}T10:00:00`).toISOString()

function tpl(id: string, name: string, focus: string, items: [number, number, number][], lastUsedDaysAgo: number | null, position: number): WorkoutTemplate {
  return {
    id,
    user_id: PREVIEW_USER_ID,
    name,
    workout_type: 'Strength',
    focus_areas: focus,
    items: items.map(([n, sets, reps]) => ({ lift_id: `demo-lift-${n}`, sets, reps })),
    source: 'user',
    position,
    last_used_at: lastUsedDaysAgo == null ? null : new Date(`${addDays(toLocalDateString(), -lastUsedDaysAgo)}T19:00:00`).toISOString(),
    created_at: TEMPLATE_STAMP,
    updated_at: TEMPLATE_STAMP,
  }
}

export const templates: WorkoutTemplate[] = [
  tpl('tpl-push', 'Push day', 'Chest,Shoulders,Triceps', [[1, 4, 6], [2, 3, 10], [5, 3, 8]], 5, 0),
  tpl('tpl-pull', 'Pull day', 'Back,Biceps', [[3, 4, 8], [4, 3, 10], [8, 3, 10]], 3, 1),
  tpl('tpl-legs', 'Leg day', 'Legs', [[6, 4, 6], [7, 3, 8]], 8, 2),
]

/** Mid-session: 23 minutes in, three sets ticked, rest timer running from the last tick. */
export function previewSession(now = Date.now()): SessionDraft {
  let d = createDraft({ now: now - 23 * 60_000, date: toLocalDateString(), template: templates[0], lifts })
  const tick = (liftIdx: number, setIdx: number, at: number) => {
    d = toggleSet(d, d.lifts[liftIdx].key, d.lifts[liftIdx].sets[setIdx].id, at)
  }
  tick(0, 0, now - 9 * 60_000)
  tick(0, 1, now - 5 * 60_000)
  tick(1, 0, now - 38_000)
  return { ...d, updatedAt: now - 38_000 }
}

/** Finished session with two PRs (bench and incline press beat the fixture history). */
export function previewSummary(now = Date.now()): SessionDraft {
  let d = createDraft({ now: now - 58 * 60_000, date: toLocalDateString(), template: templates[0], lifts })
  const bump = (liftIdx: number, weight: string) => {
    for (const s of d.lifts[liftIdx].sets) d = updateSet(d, d.lifts[liftIdx].key, s.id, { weight, reps: '8' }, now)
  }
  bump(0, '100')
  bump(1, '36')
  for (const [li, l] of d.lifts.entries()) {
    for (const s of l.sets) {
      // Leave the last set of the last lift unticked so the note shows
      if (li === d.lifts.length - 1 && s.id === l.sets[l.sets.length - 1].id) continue
      d = toggleSet(d, l.key, s.id, now - 60_000)
    }
  }
  return finishDraft({ ...d, rest: null, notes: '' }, now)
}
