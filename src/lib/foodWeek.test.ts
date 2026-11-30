import { describe, expect, it } from 'vitest'
import { daysBetween, weekWindow, windowDays } from './foodWeek'

describe('weekWindow', () => {
  it('ends today for any day in the last 7', () => {
    for (const d of ['2026-11-30', '2026-11-27', '2026-11-24']) {
      expect(weekWindow('2026-11-30', d)).toEqual({ from: '2026-11-24', to: '2026-11-30' })
    }
  })
  it('pages back in whole weeks', () => {
    expect(weekWindow('2026-11-30', '2026-11-23')).toEqual({ from: '2026-11-17', to: '2026-11-23' })
    expect(weekWindow('2026-11-30', '2026-11-16')).toEqual({ from: '2026-11-10', to: '2026-11-16' })
  })
  it('never looks past today', () => {
    expect(weekWindow('2026-11-30', '2026-12-05')).toEqual({ from: '2026-11-24', to: '2026-11-30' })
  })
  it('lists seven days oldest first', () => {
    const days = windowDays('2026-11-24')
    expect(days).toHaveLength(7)
    expect(days[0]).toBe('2026-11-24')
    expect(days[6]).toBe('2026-11-30')
  })
  it('counts days across a month end', () => {
    expect(daysBetween('2026-10-30', '2026-11-02')).toBe(3)
  })
})
