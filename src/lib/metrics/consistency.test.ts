import { describe, expect, it } from 'vitest'
import { buildHeatmap, buildSessionDuration, buildSessionsPerWeek, buildStreak } from './consistency'

// Zone with daylight saving; Node re-reads TZ when it changes
;(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/New_York'
const TODAY = '2026-09-18' // Friday, Monday week = 09-14
const log = (log_date: string, workout = 'Push', duration: string | null = null) => ({ log_date, workout, duration })
const o = { today: TODAY, range: '4w' as const, weeklyGoal: 3 }

const logs = [
  log('2026-08-31'), log('2026-09-02'), log('2026-09-04'),
  log('2026-09-07'), log('2026-09-07', 'Legs'), log('2026-09-09'),
  log('2026-09-14'), log('2026-09-15', 'Rest'), log('2026-09-16'),
]

describe('buildSessionsPerWeek', () => {
  it('counts unique non-rest days per week and flags the week in progress', () => {
    const m = buildSessionsPerWeek(logs, o)
    const pts = Object.fromEntries(m.series[0].points.map((p) => [p.date, p.value]))
    expect(pts['2026-08-24']).toBeNull() // before the first log
    expect(pts['2026-08-31']).toBe(3)
    expect(pts['2026-09-07']).toBe(2) // two workouts on one day is one session day
    expect(pts['2026-09-14']).toBe(2) // rest day excluded
    expect(m.series[0].points.at(-1)?.note).toBe('week in progress')
    expect(m.reference).toEqual({ value: 3, label: 'Goal 3', kind: 'goal' })
  })
  it('averages complete weeks and counts goal weeks', () => {
    const m = buildSessionsPerWeek(logs, o)
    expect(m.value).toBe('2.5')
    expect(m.caption).toBe('goal 3/wk · hit in 1 of 2 weeks')
  })
  it('compares the last 4 complete weeks with the 4 before', () => {
    const many = []
    for (let w = 0; w < 8; w++) {
      const mon = new Date(2026, 6, 20 + w * 7) // 2026-07-20 + weeks
      const d = (i: number) => new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i)
      const f = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
      const n = w < 4 ? 2 : 4
      for (let i = 0; i < n; i++) many.push(log(f(d(i))))
    }
    const m = buildSessionsPerWeek(many, { ...o, range: '3m' })
    expect(m.delta).toEqual({ change: 2, percent: false, baseline: 'vs previous 4 wks', tone: 'good' })
  })
  it('is empty with too little data', () => {
    expect(buildSessionsPerWeek([], o).value).toBeNull()
    expect(buildSessionsPerWeek([log('2026-09-16')], o).empty).toBeTruthy()
  })
  it('counts rest days towards the weekly goal, as a separate series', () => {
    const m = buildSessionsPerWeek([log('2026-09-15', 'Rest'), log('2026-09-02', 'Rest day')], o)
    expect(m.value).not.toBeNull()
    const rest = Object.fromEntries(m.series[1].points.map((p) => [p.date, p.value]))
    expect(m.series[1].id).toBe('rest')
    expect(Object.values(rest).filter((v) => v === 1)).toHaveLength(2)
  })
  it('never lets a goal below 1 through', () => {
    expect(buildSessionsPerWeek(logs, { ...o, weeklyGoal: 0 }).reference?.value).toBe(1)
  })
  it("'all' starts at the first log week", () => {
    expect(buildSessionsPerWeek(logs, { ...o, range: 'all' }).series[0].points[0].date).toBe('2026-08-31')
  })
  it('handles a year boundary', () => {
    const m = buildSessionsPerWeek([log('2025-12-30'), log('2026-01-02'), log('2026-01-06'), log('2026-01-08')], { today: '2026-01-09', range: '4w', weeklyGoal: 2 })
    const pts = m.series[0].points.filter((p) => p.value !== null)
    expect(pts.map((p) => [p.date, p.value])).toEqual([['2025-12-29', 2], ['2026-01-05', 2]])
  })
})

describe('buildStreak', () => {
  it('counts rest days like the rest of the app', () => {
    const m = buildStreak([log('2026-09-15', 'Rest'), log('2026-09-16'), log('2026-09-17'), log('2026-09-18'), log('2026-09-01')], o)
    expect(m.value).toBe('4')
    expect(m.caption).toContain('best 4 days')
  })
  it('keeps the streak alive until the end of today', () => {
    expect(buildStreak([log('2026-09-16'), log('2026-09-17')], o).value).toBe('2')
    expect(buildStreak([log('2026-09-10')], o).value).toBe('0')
  })
  it('plots the streak at each week end', () => {
    const m = buildStreak([log('2026-09-06'), log('2026-09-07'), log('2026-09-08')], o)
    const pts = Object.fromEntries(m.series[0].points.map((p) => [p.date, p.value]))
    expect(pts['2026-08-31']).toBe(1) // week ends Sunday 09-06
    expect(pts['2026-09-07']).toBe(0) // week ends 09-13: last log 09-08, not alive
  })
  it('is empty with no logs', () => {
    expect(buildStreak([], o).value).toBeNull()
  })
})

describe('buildHeatmap', () => {
  it('gives daily counts from a week boundary, with rest days noted', () => {
    const m = buildHeatmap(logs, o)
    expect(m.kind).toBe('heatmap')
    const pts = m.series[0].points
    expect(pts[0].date).toBe('2026-08-17')
    expect(pts.at(-1)?.date).toBe(TODAY)
    const by = Object.fromEntries(pts.map((p) => [p.date, p]))
    expect(by['2026-08-20'].value).toBeNull()
    expect(by['2026-09-07'].value).toBe(2)
    expect(by['2026-09-15']).toMatchObject({ value: 0, note: 'Rest day' })
    expect(by['2026-09-08'].value).toBe(0)
    expect(m.value).toBe('8')
  })
  it('caps long ranges at 371 days', () => {
    const m = buildHeatmap([log('2020-01-01'), log('2026-09-01')], { ...o, range: 'all' })
    expect(m.series[0].points.length).toBeLessThanOrEqual(371 + 6)
  })
  it('is empty without workouts', () => {
    expect(buildHeatmap([log('2026-09-15', 'Rest')], o).value).toBeNull()
  })
})

describe('buildSessionDuration', () => {
  it('averages minutes per week, skipping logs without a duration', () => {
    const m = buildSessionDuration([log('2026-09-01', 'Push', '1h'), log('2026-09-02', 'Pull', '45m'), log('2026-09-03', 'Legs'), log('2026-09-08', 'Push', '1h 20m')], o)
    const pts = Object.fromEntries(m.series[0].points.map((p) => [p.date, p.value]))
    expect(pts['2026-08-31']).toBe(53) // (60 + 45) / 2 = 52.5
    expect(pts['2026-09-07']).toBe(80)
    expect(pts['2026-09-14']).toBeNull()
    expect(m.value).toBe('62')
    expect(m.polarity).toBe('neutral')
  })
  it('is empty with fewer than two timed weeks', () => {
    expect(buildSessionDuration([log('2026-09-01', 'Push', '1h')], o).empty).toBeTruthy()
  })
})
