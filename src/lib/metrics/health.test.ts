import { describe, expect, it } from 'vitest'
import { addDays } from '../dates'
import type { HeartSection, ReadinessScore, SleepSection } from '../../health/types'
import { ageGapText, buildGrindAge, buildHrv, buildReadiness, buildRestingHr, buildSleep, buildSteps } from './health'

const TODAY = '2026-09-18'
const o = { today: TODAY, range: '4w' as const }
const days = (n: number) => Array.from({ length: n }, (_, i) => addDays(TODAY, -(n - 1 - i)))

const heart = (rhr: (d: string, i: number) => number): HeartSection => ({
  restingHr: days(14).map((date, i) => ({ date, bpm: rhr(date, i) })),
  hrv: days(14).map((date, i) => ({ date, ms: 40 + i })),
  daily: [],
  zonesToday: null,
  curveToday: [],
})

describe('resting HR and HRV', () => {
  it('treats a rising resting HR as bad and a rising HRV as good', () => {
    const rhr = buildRestingHr(heart((_, i) => 55 + (i >= 7 ? 3 : 0)), o)
    expect(rhr.polarity).toBe('down-good')
    expect(rhr.delta).toEqual({ change: 3, percent: false, baseline: 'vs previous week', tone: 'bad' })
    expect(rhr.value).toBe('58')
    expect(rhr.reference?.kind).toBe('average')
    const hrv = buildHrv(heart(() => 55), o)
    expect(hrv.delta).toMatchObject({ change: 7, tone: 'good' })
  })
  it('is flat for a tiny change', () => {
    expect(buildRestingHr(heart((_, i) => (i >= 7 ? 56 : 55.4)), o).delta?.tone).toBe('flat')
  })
  it('says how to get data when not connected, and when thin', () => {
    expect(buildRestingHr(null, o).empty).toMatch(/Connect Fitbit/)
    const thin = buildRestingHr({ ...heart(() => 55), restingHr: [{ date: TODAY, bpm: 55 }] }, o)
    expect(thin.value).toBeNull()
    expect(thin.empty).toMatch(/two different days/)
  })
  it('is honest about the 30-day window on longer ranges', () => {
    const m = buildRestingHr(heart(() => 55), { ...o, range: '6m' })
    expect(m.stats).toContainEqual(['Data window', 'last 30 days'])
    expect(m.caption).toContain('last 30 days only')
    expect(m.series[0].points.length).toBeLessThanOrEqual(30)
    expect(buildRestingHr(heart(() => 55), o).stats?.find((s) => s[0] === 'Data window')).toBeUndefined()
  })
})

describe('buildSleep', () => {
  const nights = (min: (i: number) => number): SleepSection => ({
    nights: days(14).map((date, i) => ({ date, start: '', end: '', asleepMin: min(i), awakeMin: 0, toFallAsleepMin: 0, stages: null, segments: [] })),
  })
  it('shows hours with the 7.5 h need as the goal reference', () => {
    const m = buildSleep(nights((i) => (i >= 7 ? 480 : 420)), o)
    expect(m.reference).toEqual({ value: 7.5, label: 'Need 7.5 h', kind: 'goal' })
    expect(m.value).toBe('7.5')
    expect(m.delta).toEqual({ change: 1, percent: false, baseline: 'vs previous week', tone: 'good' })
    expect(m.stats).toContainEqual(['Nights at goal', '7 of 14'])
  })
  it('skips nights with no sleep recorded', () => {
    const s = nights(() => 420)
    s.nights[0].asleepMin = null
    expect(buildSleep(s, o).series[0].points.filter((p) => p.value !== null)).toHaveLength(13)
  })
})

describe('buildSteps', () => {
  const steps = days(14).map((date, i) => ({ date, steps: i >= 7 ? 9000 : 6000 }))
  it('uses the step goal and ignores today in the average', () => {
    const withToday = steps.map((s) => (s.date === TODAY ? { ...s, steps: 100 } : s))
    const m = buildSteps(null, withToday, 8000, o)
    expect(m.kind).toBe('bar')
    expect(m.reference).toEqual({ value: 8000, label: 'Goal 8,000', kind: 'goal' })
    expect(m.series[0].points.at(-1)?.note).toBe('today so far')
    expect(m.caption).toBe('avg per day · goal hit 6 of 13')
    expect(m.value).toBe('7,385') // (7 * 6000 + 6 * 9000) / 13
  })
  it('merges the long sync history with the activity section', () => {
    const m = buildSteps(null, days(120).map((date) => ({ date, steps: 5000 })), 8000, { ...o, range: '3m' })
    expect(m.series[0].points.length).toBe(91)
    expect(m.stats?.find((s) => s[0] === 'Data window')).toBeUndefined()
    const all = buildSteps(null, days(120).map((date) => ({ date, steps: 5000 })), 8000, { ...o, range: '1y' })
    expect(all.stats).toContainEqual(['Data window', 'last 120 days'])
  })
  it('is empty when Fitbit has nothing', () => {
    expect(buildSteps(null, [], 8000, o).empty).toMatch(/Connect Fitbit/)
  })
  it('drops the goal line when the goal is unusable', () => {
    expect(buildSteps(null, steps, 0, o).reference).toBeUndefined()
  })
})

describe('buildReadiness', () => {
  const c = { value: 50, baseline: 50, score: 80 }
  const ready: ReadinessScore = { date: TODAY, status: 'ok', score: 82, zone: 'green', hrv: c, restingHr: c, sleep: c, baselineDays: 30 }
  it('shows today as a single point', () => {
    const m = buildReadiness(ready)
    expect(m.value).toBe('82')
    expect(m.series[0].points).toEqual([{ date: TODAY, value: 82 }])
  })
  it('explains a baseline still building', () => {
    const m = buildReadiness({ ...ready, status: 'building', score: null, zone: null, baselineDays: 4 })
    expect(m.value).toBeNull()
    expect(m.empty).toMatch(/3 more days/)
    expect(buildReadiness(null).empty).toMatch(/Connect Fitbit/)
  })
})

describe('buildGrindAge', () => {
  const rows = [
    { week_start: '2026-08-24', grind_age: '36.4', chronological_age: '34.00' },
    { week_start: '2026-08-31', grind_age: 35.8, chronological_age: 34 },
    { week_start: '2026-09-14', grind_age: 33.1, chronological_age: 34 },
  ]
  it('is down-good, drawn against real age, with the gap in words', () => {
    const m = buildGrindAge(rows, o)
    expect(m.polarity).toBe('down-good')
    expect(m.value).toBe('33.1')
    expect(m.caption).toBe('0.9 years younger than your real age')
    expect(m.reference).toEqual({ value: 34, label: 'Real age 34', kind: 'goal' })
    expect(m.delta).toEqual({ change: -3.3, percent: false, baseline: 'in 4 weeks', tone: 'good' })
    // the missing week (09-07) is a gap, not zero
    expect(m.series[0].points.find((p) => p.date === '2026-09-07')?.value).toBeNull()
  })
  it('needs two readings', () => {
    expect(buildGrindAge(rows.slice(0, 1), o).empty).toBeTruthy()
    expect(buildGrindAge([], o).value).toBeNull()
  })
  it('words the gap both ways', () => {
    expect(ageGapText(35, 34)).toBe('1.0 year older than your real age')
    expect(ageGapText(34, 34)).toBe('same as your real age')
  })
})
