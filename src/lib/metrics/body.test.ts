import { describe, expect, it } from 'vitest'
import { addDays } from '../dates'
import { buildBodyWeight, dailyWeights } from './body'

const TODAY = '2026-09-18'
const o = { today: TODAY, range: '3m' as const }
const row = (measured_on: string, weight_kg: number, created_at = '') => ({ measured_on, weight_kg, created_at })

describe('dailyWeights', () => {
  it('keeps the latest entry of a day and drops junk and future rows', () => {
    const m = dailyWeights([row('2026-09-01', 80, 'a'), row('2026-09-01', 81, 'b'), row('2026-09-02', 0), row('2026-09-03', NaN), row('2026-10-01', 70)], TODAY)
    expect([...m]).toEqual([['2026-09-01', 81]])
  })
})

describe('buildBodyWeight', () => {
  const rows = [row('2026-08-10', 82), row('2026-08-20', 81), row('2026-09-05', 80.4), row('2026-09-12', 80), row('2026-09-16', 79.6)]
  it('draws readings plus a 7-day rolling average on the same dates', () => {
    const m = buildBodyWeight(rows, o)
    expect(m.kind).toBe('line')
    expect(m.polarity).toBe('neutral')
    expect(m.bucket).toBe('day')
    expect(m.series.map((s) => s.id)).toEqual(['weight', 'avg7'])
    expect(m.series[0].points.map((p) => p.date)).toEqual(m.series[1].points.map((p) => p.date))
    // 09-16: window 09-10..09-16 holds 80 and 79.6
    expect(m.series[1].points.at(-1)?.value).toBe(79.8)
    expect(m.value).toBe('79.6')
    expect(m.caption).toBe('7-day avg 79.8 kg')
  })
  it('compares the average with 4 weeks earlier, always flat for a neutral metric', () => {
    // 09-16 minus 28 days = 08-19; window 08-13..08-19 holds nothing -> no baseline
    expect(buildBodyWeight(rows, o).delta).toBeNull()
    const more = [...rows, row('2026-08-19', 82.0), row('2026-08-18', 82.4)]
    expect(buildBodyWeight(more, o).delta).toEqual({ change: -2.4, percent: false, baseline: 'vs 4 wks ago', tone: 'flat' })
  })
  it('limits the range', () => {
    const m = buildBodyWeight(rows, { ...o, range: '4w' })
    expect(m.series[0].points.map((p) => p.date)).toEqual(['2026-09-05', '2026-09-12', '2026-09-16'])
  })
  it("'all' starts at the first weigh-in", () => {
    expect(buildBodyWeight(rows, { ...o, range: 'all' }).series[0].points[0].date).toBe('2026-08-10')
  })
  it('switches to weekly means beyond 200 days', () => {
    const long = Array.from({ length: 300 }, (_, i) => row(addDays('2025-12-01', i), 90 - i * 0.01))
    const m = buildBodyWeight(long, { today: TODAY, range: '1y' })
    expect(m.bucket).toBe('week')
    expect(m.series[0].points.length).toBeLessThan(60)
    expect(m.series[0].points.every((p) => new Date(`${p.date}T12:00:00`).getDay() === 1)).toBe(true)
  })
  it('is empty below two readings and never NaN', () => {
    const one = buildBodyWeight([row('2026-09-16', 80)], o)
    expect(one.value).toBeNull()
    expect(one.empty).toBeTruthy()
    expect(JSON.stringify(buildBodyWeight([], o))).not.toMatch(/NaN|Infinity/)
  })
})
