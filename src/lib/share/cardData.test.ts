import { describe, expect, it } from 'vitest'
import type { GrindAgeOk } from '../../health/grindAge'
import { EMPTY_HEALTH_FIELDS } from '../../health/types'
import type { LiftHistoryPoint } from '../overload'
import type { Log, Meal } from '../../types/database'
import { buildAgeCard, buildPrCard, buildWeekCard, buildWorkoutCard, liftUnit, prTargetIndex, streakForDay, weekLines, workoutStats } from './cardData'

function log(over: Partial<Log> = {}): Log {
  return {
    id: 'l1', user_id: 'u', log_date: '2026-11-25', workout: 'Push Day', workout_type: 'Strength',
    focus_areas: 'Chest,Shoulders', duration: '1h 10m', meal: null, notes: 'secret', protein_g: 150,
    creatine_g: null, photo_path: null, created_at: '', updated_at: '', ...EMPTY_HEALTH_FIELDS, ...over,
  }
}
const pt = (id: string, date: string, weight: number, reps = 5, unit = 'kg', lift = 'a'): LiftHistoryPoint => ({
  id, lift_id: lift, sets_detail: [{ reps, weight }], unit, volume: reps * weight, recorded_at: `${date}T20:00:00`,
})

describe('workout card', () => {
  it('skips rest days', () => expect(buildWorkoutCard(log({ workout: 'Rest' }), 3)).toBeNull())
  it('formats and never includes notes', () => {
    const d = buildWorkoutCard(log({ avg_hr: 132.4, calories_kcal: 1234 }), 5)!
    expect(d.subtitle).toBe('Chest · Shoulders · Strength')
    expect(d.avgHr).toBe('132')
    expect(d.calories).toBe('1,234')
    expect(JSON.stringify(d)).not.toContain('secret')
  })
  it('hides health stats on request and caps at three', () => {
    const d = buildWorkoutCard(log({ avg_hr: 130, calories_kcal: 400, creatine_g: 5 }), 1)!
    expect(workoutStats(d).map((s) => s.label)).toEqual(['Avg heart rate', 'Calories', 'Protein'])
    expect(workoutStats(d, { hideHealth: true }).map((s) => s.label)).toEqual(['Protein', 'Creatine'])
    expect(workoutStats(d, { hideHealth: true }, true).map((s) => s.label)).toEqual(['Time', 'Protein', 'Creatine'])
    expect(workoutStats(d)[0]).toEqual({ label: 'Avg heart rate', value: '130', unit: 'bpm' })
  })
})

describe('pr card', () => {
  it('first record', () => {
    expect(buildPrCard({ liftName: 'Bench', history: [pt('1', '2026-11-01', 100)], unit: 'kg' })!.chip).toBe('First record')
  })
  it('delta vs previous best', () => {
    const c = buildPrCard({ liftName: 'Bench', history: [pt('1', '2026-11-01', 135), pt('2', '2026-11-08', 140)], unit: 'kg' })!
    expect(c.weight).toBe('140')
    expect(c.reps).toBe('5')
    expect(c.chip).toBe('+5 kg vs previous best')
  })
  it('converts to the user unit', () => {
    const c = buildPrCard({ liftName: 'Bench', history: [pt('1', '2026-11-01', 100)], unit: 'lb' })!
    expect(c.unit).toBe('LB')
    expect(c.weight).toBe('220.5')
  })
  it('targets an earlier point', () => {
    const h = [pt('1', '2026-11-01', 100), pt('2', '2026-11-08', 110), pt('3', '2026-11-15', 120)]
    expect(buildPrCard({ liftName: 'x', history: h, unit: 'kg', targetId: '2' })!.chip).toBe('+10 kg vs previous best')
  })
})

describe('week card', () => {
  const meal = (d: string, kcal: number, p: number): Meal => ({
    id: d, user_id: 'u', eaten_on: d, slot: 'lunch', source: 'quick', note: null, photo_path: null, created_at: '', updated_at: '',
    items: [{ id: 'i' + d, meal_id: d, user_id: 'u', name: 'x', grams: null, kcal, protein_g: p, carbs_g: 0, fat_g: 0, fiber_g: null, sort_order: 0, created_at: '' }],
  })
  const base = {
    logs: [log({ log_date: '2026-11-23' }), log({ log_date: '2026-11-24', workout: 'Rest' }), log({ log_date: '2026-11-25' }), log({ log_date: '2026-11-10' })],
    date: '2026-11-26', today: '2026-11-26', weekStart: 1 as const, weeklyGoal: 4, streak: 2, unit: 'kg' as const,
    history: [pt('1', '2026-11-12', 100), pt('2', '2026-11-24', 105)],
  }
  it('counts sessions without rest, volume and PRs in the week', () => {
    const c = buildWeekCard({ ...base, meals: null })
    expect(c.sessions).toBe(2)
    expect(c.volume).toBe('525')
    expect(c.prs).toBe(1)
    expect(c.rangeLabel).toBe('Nov 23 – Nov 29')
    expect(c.protein).toBeNull()
    // Mon 23 and Wed 25 trained; Tue 24 was a rest day
    expect(c.days.map((d) => d.trained)).toEqual([true, false, true, false, false, false, false])
    expect(c.days.map((d) => d.letter).join('')).toBe('MTWTFSS')
    expect(c.days.map((d) => d.future)).toEqual([false, false, false, false, true, true, true])
    expect(c.time).toBe('2h 20m')
    expect(weekLines(c)).toEqual(['525 kg lifted · 2h 20m · 1 PR'])
  })
  it('averages food over days with food only', () => {
    const c = buildWeekCard({ ...base, meals: [meal('2026-11-23', 2000, 100), meal('2026-11-24', 2400, 140), meal('2026-11-01', 9999, 1)] })
    expect(c.kcal).toBe('2,200')
    expect(c.protein).toBe('120')
    expect(weekLines(c, { hideFood: true })).toHaveLength(1)
    expect(weekLines(c)[1]).toBe('2,200 kcal · 120 g protein a day')
  })
})

describe('age card', () => {
  const data = {
    status: 'ok', weekStart: '2026-11-23', computedAt: '', pace: null,
    history: [{ weekStart: '2026-11-16', grindAge: 29.9 }],
    result: { chronologicalAge: 34, grindAge: 31.6, factors: [], missing: [] },
  } as GrindAgeOk
  it('describes the gap', () => {
    const c = buildAgeCard(data)
    expect(c.gap).toBe('2.4')
    expect(c.direction).toBe('younger')
    expect(c.gapLabel).toBe('2.4 years younger')
    expect(c.history).toEqual([29.9, 31.6])
  })
})

describe('streak rule', () => {
  it('belongs to today only', () => {
    expect(streakForDay('2026-11-25', 5, '2026-11-25')).toBe(5)
    expect(streakForDay('2026-11-24', 5, '2026-11-25')).toBe(0)
  })
  it('workout card omits an old streak', () => {
    expect(buildWorkoutCard(log({ log_date: '2026-11-20' }), 7, '2026-11-25')!.streak).toBe(0)
    expect(buildWorkoutCard(log({ log_date: '2026-11-25' }), 7, '2026-11-25')!.streak).toBe(7)
  })
  it('week card shows it only for the current week', () => {
    const base = { logs: [], date: '2026-11-18', weekStart: 1 as const, weeklyGoal: 4, streak: 6, history: [], unit: 'kg' as const, meals: null }
    const past = buildWeekCard({ ...base, today: '2026-11-25' })
    expect(past.streak).toBeNull()
    expect(past.current).toBe(false)
    const now = buildWeekCard({ ...base, date: '2026-11-25', today: '2026-11-25' })
    expect(now.streak).toBe(6)
    expect(now.current).toBe(true)
  })
})

describe('pr unit and fallback', () => {
  it('uses the lift unit, else the profile unit', () => {
    expect(liftUnit('lb', 'kg')).toBe('lb')
    expect(liftUnit('kg', 'lb')).toBe('kg')
    expect(liftUnit(undefined, 'lb')).toBe('lb')
    expect(liftUnit('stone', 'kg')).toBe('kg')
  })
  it('falls back to the newest point for a missing or unknown id', () => {
    expect(prTargetIndex(['a', 'b', 'c'])).toBe(2)
    expect(prTargetIndex(['a', 'b', 'c'], 'zzz')).toBe(2)
    expect(prTargetIndex(['a', 'b', 'c'], 'b')).toBe(1)
  })
  it('card for an unknown id celebrates the newest', () => {
    const h = [pt('1', '2026-11-01', 100), pt('2', '2026-11-15', 120)]
    expect(buildPrCard({ liftName: 'x', history: h, unit: 'kg', targetId: 'nope' })!.weight).toBe('120')
  })
  it('returns null for an empty history', () => {
    expect(buildPrCard({ liftName: 'x', history: [], unit: 'kg' })).toBeNull()
  })
})

describe('age tone', () => {
  const mk = (grind: number) =>
    buildAgeCard({
      status: 'ok', weekStart: '2026-11-23', computedAt: '', pace: null, history: [],
      result: { chronologicalAge: 34, grindAge: grind, factors: [], missing: [] },
    } as unknown as GrindAgeOk)
  it('follows the app ±0.5 rule', () => {
    expect(mk(33.5).tone).toBe('accent')
    expect(mk(33.6).tone).toBe('activity')
    expect(mk(34.4).tone).toBe('activity')
    expect(mk(34.5).tone).toBe('danger')
  })
})
