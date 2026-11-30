import { describe, expect, it } from 'vitest'
import {
  ACTIVITY,
  autoTargets,
  bmrMifflin,
  burnBonus,
  dayTotals,
  defaultSlotFor,
  goalDeltaKcal,
  kcalFromMacros,
  remaining,
  resolveTargets,
  scaleItem,
  splitBurns,
} from './nutrition'

const today = '2026-11-30'
const full = {
  sex: 'male' as const,
  birthDate: '1996-11-30', // exactly 30
  heightCm: 180,
  weightKg: 80,
  activity: 'moderate' as const,
  goal: 'maintain' as const,
  rateKg: null,
  proteinPerKg: 1.6,
}

describe('bmr and goal', () => {
  it('Mifflin-St Jeor for both sexes', () => {
    expect(bmrMifflin({ sex: 'male', weightKg: 80, heightCm: 180, age: 30 })).toBe(800 + 1125 - 150 + 5)
    expect(bmrMifflin({ sex: 'female', weightKg: 60, heightCm: 165, age: 25 })).toBeCloseTo(600 + 1031.25 - 125 - 161)
  })
  it('activity multipliers', () => {
    expect(ACTIVITY.very_active).toBe(1.9)
  })
  it('goal delta', () => {
    expect(goalDeltaKcal('lose', 0.5)).toBe(-550)
    expect(goalDeltaKcal('gain', 0.25)).toBe(275)
    expect(goalDeltaKcal('maintain', 0.5)).toBe(0)
  })
})

describe('autoTargets', () => {
  it('computes the split', () => {
    const t = autoTargets(full, today)
    // bmr 1780 * 1.55 = 2759 -> 2760
    expect(t).toEqual({ kcal: 2760, protein_g: 128, fat_g: 77, carbs_g: Math.round((2760 - 512 - 693) / 4), fiber_g: 39 })
  })
  it('applies the deficit and the floor', () => {
    const lose = autoTargets({ ...full, goal: 'lose', rateKg: 1 }, today)
    expect('kcal' in lose && lose.kcal).toBe(Math.round((1780 * 1.55 - 1100) / 10) * 10)
    const tiny = autoTargets({ ...full, sex: 'female', weightKg: 40, heightCm: 150, activity: 'sedentary', goal: 'lose', rateKg: 1 }, today)
    expect('kcal' in tiny && tiny.kcal).toBe(1200)
    const tinyMale = autoTargets({ ...full, weightKg: 40, heightCm: 150, activity: 'sedentary', goal: 'lose', rateKg: 1 }, today)
    expect('kcal' in tinyMale && tinyMale.kcal).toBe(1500)
  })
  it('lists what is missing', () => {
    const r = autoTargets({ ...full, sex: null, weightKg: null, goal: 'lose', rateKg: null }, today)
    expect(r).toEqual({ missing: ['sex', 'weight_kg', 'goal_rate_kg'] })
  })
  it('caps protein at 40% of kcal (100 kg, 1200 kcal, 3.0 g/kg)', () => {
    const t = autoTargets(
      { ...full, sex: 'female', birthDate: '1966-01-01', heightCm: 150, weightKg: 100, activity: 'sedentary', goal: 'lose', rateKg: 1, proteinPerKg: 3 },
      today,
    )
    expect(t).toEqual({ kcal: 1200, protein_g: 120, fat_g: 33, carbs_g: 106, fiber_g: 17 })
    if ('kcal' in t) expect(t.protein_g * 4 + t.carbs_g * 4 + t.fat_g * 9).toBeLessThanOrEqual(t.kcal + 5)
  })
  it('never lets carbs go negative', () => {
    const t = autoTargets({ ...full, proteinPerKg: 3, weightKg: 150, goal: 'lose', rateKg: 1, activity: 'sedentary' }, today)
    expect('carbs_g' in t && t.carbs_g).toBeGreaterThanOrEqual(0)
  })
})

describe('resolveTargets', () => {
  const profile = {
    sex: 'male' as const,
    birth_date: '1996-11-30',
    height_cm: '180',
    nutrition_goal: 'maintain' as const,
    activity_level: 'moderate' as const,
    protein_per_kg: '1.6',
    target_mode: 'auto' as const,
  }
  it('uses auto', () => {
    expect(resolveTargets(profile, 80, today).targets?.kcal).toBe(2760)
  })
  it('reports missing inputs', () => {
    const r = resolveTargets(profile, null, today)
    expect(r.targets).toBeNull()
    expect(r.missing).toEqual(['weight_kg'])
  })
  it('custom fills missing macros', () => {
    const r = resolveTargets({ ...profile, target_mode: 'custom', custom_kcal: 2000, custom_protein_g: 150 }, 80, today)
    expect(r.mode).toBe('custom')
    expect(r.targets).toMatchObject({ kcal: 2000, protein_g: 150, fat_g: 56, carbs_g: Math.round((2000 - 600 - 504) / 4) })
  })
  it('custom fill-in adds up: carbs come from the actual fat', () => {
    const r = resolveTargets({ ...profile, target_mode: 'custom', custom_kcal: 2000, custom_protein_g: 150, custom_fat_g: 80 }, 80, today)
    expect(r.targets).toMatchObject({ protein_g: 150, fat_g: 80, carbs_g: Math.round((2000 - 600 - 720) / 4) })
  })
  it('custom without kcal falls back to auto', () => {
    expect(resolveTargets({ ...profile, target_mode: 'custom' }, 80, today).mode).toBe('auto')
  })
})

describe('burnBonus', () => {
  const past = (n: number, v = 2400) => Array.from({ length: n }, () => v)
  it('needs 14 valid days', () => {
    expect(burnBonus(3000, past(13))).toEqual({ bonus: 0, reason: 'not_enough_history' })
    expect(burnBonus(3000, [...past(13), 0])).toEqual({ bonus: 0, reason: 'not_enough_history' })
  })
  it('is zero below the threshold', () => {
    expect(burnBonus(2650, past(20))).toEqual({ bonus: 0, median: 2400, threshold: 360 })
  })
  it('is half the surplus, rounded to 10', () => {
    expect(burnBonus(3000, past(20))).toEqual({ bonus: 300, median: 2400, threshold: 360 })
  })
  it('caps at 500', () => {
    expect(burnBonus(4500, past(20)).bonus).toBe(500)
  })
  it('uses the last 28 days only', () => {
    const r = burnBonus(3000, [...past(10, 1000), ...past(28)])
    expect('median' in r && r.median).toBe(2400)
  })
  it('handles an even count median', () => {
    const r = burnBonus(3000, [...past(7, 2000), ...past(7, 2400)])
    expect('median' in r && r.median).toBe(2200)
  })
  it('needs data today', () => {
    expect(burnBonus(null, past(20))).toEqual({ bonus: 0, reason: 'no_data_today' })
  })
})

describe('items and totals', () => {
  const item = { grams: 100, kcal: 200, protein_g: 10, carbs_g: 20, fat_g: 5, fiber_g: 2 }
  it('kcalFromMacros', () => expect(kcalFromMacros(10, 20, 5)).toBe(165))
  it('scales proportionally', () => {
    expect(scaleItem(item, 150)).toEqual({ grams: 150, kcal: 300, protein_g: 15, carbs_g: 30, fat_g: 7.5, fiber_g: 3 })
    expect(scaleItem({ ...item, fiber_g: null }, 50).fiber_g).toBeNull()
  })
  it('leaves items without grams alone', () => {
    const noGrams = { ...item, grams: null }
    expect(scaleItem(noGrams, 50)).toBe(noGrams)
  })
  it('sums and computes remaining, negative when over', () => {
    const totals = dayTotals([item, { ...item, fiber_g: null }])
    expect(totals).toEqual({ kcal: 400, protein_g: 20, carbs_g: 40, fat_g: 10, fiber_g: 2 })
    const t = { kcal: 350, protein_g: 100, carbs_g: 30, fat_g: 10, fiber_g: 10 }
    expect(remaining(t, totals, 0)).toMatchObject({ kcal: -50, protein_g: 80, carbs_g: -10, over: true })
    expect(remaining(t, totals, 100)).toMatchObject({ kcal: 50, over: false })
  })
})

describe('defaultSlotFor', () => {
  const at = (h: number, m: number) => new Date(2026, 10, 30, h, m)
  it('maps the clock to a slot', () => {
    expect(defaultSlotFor(at(10, 29))).toBe('breakfast')
    expect(defaultSlotFor(at(10, 30))).toBe('lunch')
    expect(defaultSlotFor(at(14, 59))).toBe('lunch')
    expect(defaultSlotFor(at(15, 0))).toBe('snack')
    expect(defaultSlotFor(at(17, 0))).toBe('snack')
    expect(defaultSlotFor(at(17, 1))).toBe('dinner')
  })
})

describe('splitBurns', () => {
  it('separates today from valid past days', () => {
    const r = splitBurns(
      [
        { date: '2026-11-30', calories: 2900 },
        { date: '2026-11-28', calories: 2300 },
        { date: '2026-11-29', calories: null },
        { date: '2026-11-27', calories: 0 },
      ],
      '2026-11-30',
    )
    expect(r).toEqual({ todayKcal: 2900, past: [2300] })
    expect(splitBurns([], '2026-11-30')).toEqual({ todayKcal: null, past: [] })
  })
})
