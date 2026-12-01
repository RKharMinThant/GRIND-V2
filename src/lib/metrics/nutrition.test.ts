import { describe, expect, it } from 'vitest'
import { addDays } from '../dates'
import { buildCalories, buildMacroSplit, buildProtein, buildWeeklyAverages, loggedDays, type MealLike } from './nutrition'

const TODAY = '2026-09-18'
const targets = { kcal: 2000, protein_g: 150, carbs_g: 200, fat_g: 60, fiber_g: 28 }
const meal = (eaten_on: string, kcal: number, p = 0, c = 0, f = 0): MealLike =>
  ({ eaten_on, items: [{ kcal, protein_g: p, carbs_g: c, fat_g: f, fiber_g: null }] }) as unknown as MealLike
const o = { today: TODAY, range: '4w' as const }

// 09-04..09-10 at 1800 kcal / 100 g, 09-11..09-17 at 2200 / 140 g, today partial
const days: MealLike[] = []
for (let i = 0; i < 14; i++) {
  const d = addDays('2026-09-04', i)
  days.push(i < 7 ? meal(d, 1800, 100, 250, 60) : meal(d, 2200, 140, 250, 60))
}
days.push(meal(TODAY, 500, 30))

describe('loggedDays', () => {
  it('sums a day across meals and drops empty meals', () => {
    const d = loggedDays([meal('2026-09-01', 300), meal('2026-09-01', 200), { eaten_on: '2026-09-02', items: [] } as unknown as MealLike], TODAY)
    expect(d.map((x) => [x.date, x.totals.kcal])).toEqual([['2026-09-01', 500]])
  })
})

describe('buildCalories', () => {
  it('uses the target as a reference, notes over days and today', () => {
    const m = buildCalories(days, targets, o)
    expect(m.kind).toBe('bar')
    expect(m.bucket).toBe('day')
    expect(m.reference).toEqual({ value: 2000, label: 'Target 2,000', kind: 'goal' })
    const by = Object.fromEntries(m.series[0].points.map((p) => [p.date, p]))
    expect(by['2026-09-12'].note).toBe('Over target')
    expect(by['2026-09-05'].note).toBeUndefined()
    expect(by[TODAY].note).toBe('today so far')
    expect(by['2026-08-30'].value).toBeNull() // not logged is a gap, not zero
  })
  it('leaves today out of the average and the over-target count', () => {
    const m = buildCalories(days, targets, o)
    expect(m.value).toBe('2,000')
    expect(m.caption).toBe('7 of 14 days over target')
  })
  it('compares the last 7 full days with the 7 before; calories are neutral', () => {
    const m = buildCalories(days, targets, o)
    expect(m.delta).toEqual({ change: 400, percent: false, baseline: 'vs previous week', tone: 'flat' })
  })
  it('works without a target', () => {
    const m = buildCalories(days, null, o)
    expect(m.reference).toBeUndefined()
    expect(m.caption).toBe('no target set')
  })
  it('is empty below two logged days', () => {
    const m = buildCalories([meal('2026-09-17', 2000)], targets, o)
    expect(m.value).toBeNull()
    expect(m.empty).toBeTruthy()
    expect(buildCalories([], targets, o).delta).toBeNull()
  })
  it('switches to weekly averages per logged day on long ranges', () => {
    const m = buildCalories(days, targets, { ...o, range: '6m' })
    expect(m.bucket).toBe('week')
    const w = m.series[0].points.find((p) => p.date === '2026-09-07')!
    expect(w.value).toBe(1971) // 4 days at 1800 and 3 days at 2200
    expect(w.note).toBe('7 days logged')
  })
})

describe('buildProtein', () => {
  it('treats more protein as good', () => {
    const m = buildProtein(days, targets, o)
    expect(m.polarity).toBe('up-good')
    expect(m.delta).toEqual({ change: 40, percent: false, baseline: 'vs previous week', tone: 'good' })
    expect(m.caption).toBe('target hit on 0 of 14 days')
  })
})

describe('buildMacroSplit', () => {
  it('headlines the energy split of the days logged', () => {
    const m = buildMacroSplit([meal('2026-09-10', 0, 100, 300, 50), meal('2026-09-11', 0, 100, 300, 50)], o)
    expect(m.value).toBe('20/58/22')
    expect(m.series.map((s) => s.id)).toEqual(['protein', 'carbs', 'fat'])
    expect(m.kind).toBe('stacked-bar')
  })
  it('is empty when macros are all zero', () => {
    expect(buildMacroSplit([meal('2026-09-10', 500), meal('2026-09-11', 500)], o).value).toBeNull()
  })
})

describe('buildWeeklyAverages', () => {
  const weeks: MealLike[] = []
  for (let i = 0; i < 14; i++) weeks.push(meal(addDays('2026-08-31', i), i < 7 ? 1800 : 2200, 100, 250, 60))
  it('uses the last complete week vs the one before', () => {
    const m = buildWeeklyAverages(weeks, targets, o)
    expect(m.value).toBe('2,200')
    expect(m.delta).toEqual({ change: 400, percent: false, baseline: 'vs previous week', tone: 'flat' })
    expect(m.stats).toContainEqual(['Protein', '100 g/day'])
  })
  it('needs three logged days in a week', () => {
    const m = buildWeeklyAverages([meal('2026-09-08', 2000), meal('2026-09-09', 2000)], targets, o)
    expect(m.value).toBeNull()
    expect(m.empty).toMatch(/3 or more/)
  })
})
