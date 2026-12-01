import { describe, expect, it } from 'vitest'
import {
  bucketForSpan,
  bucketKeys,
  bucketOf,
  buildDelta,
  eachDay,
  fillBuckets,
  formatValue,
  localDateOf,
  previousWindow,
  rangeStart,
  rollingAverage,
  round,
  toneFor,
  trailingMean,
} from './range'

// A zone with daylight saving, so the date maths is exercised across a clock change
// Zone with daylight saving; Node re-reads TZ when it changes
;(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/New_York'

describe('rangeStart', () => {
  it('counts back N days, today included', () => {
    expect(rangeStart('4w', '2026-09-18')).toBe('2026-08-22')
    expect(rangeStart('3m', '2026-09-18')).toBe('2026-06-20')
    expect(rangeStart('1y', '2026-09-18')).toBe('2025-09-19')
  })
  it('crosses a year boundary', () => {
    expect(rangeStart('4w', '2026-01-10')).toBe('2025-12-14')
  })
  it("'all' starts at the earliest data, or today when there is none", () => {
    expect(rangeStart('all', '2026-09-18', '2024-02-29')).toBe('2024-02-29')
    expect(rangeStart('all', '2026-09-18', null)).toBe('2026-09-18')
    expect(rangeStart('all', '2026-09-18', '2027-01-01')).toBe('2026-09-18')
  })
})

describe('bucketing', () => {
  it('builds Monday weeks across the new year', () => {
    // 2026-01-01 is a Thursday: its Monday week starts 2025-12-29
    expect(bucketKeys('2025-12-20', '2026-01-12', 'week', 1)).toEqual(['2025-12-15', '2025-12-22', '2025-12-29', '2026-01-05', '2026-01-12'])
  })
  it('builds Sunday weeks when asked', () => {
    expect(bucketKeys('2026-09-14', '2026-09-27', 'week', 0)).toEqual(['2026-09-13', '2026-09-20', '2026-09-27'])
  })
  it('stays on calendar days across the US spring-forward (2026-03-08)', () => {
    expect(eachDay('2026-03-06', '2026-03-10')).toEqual(['2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10'])
    expect(bucketKeys('2026-03-02', '2026-03-23', 'week', 1)).toEqual(['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23'])
  })
  it('stays on calendar days across the fall-back (2026-11-01) and a month boundary', () => {
    expect(eachDay('2026-10-30', '2026-11-02')).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02'])
    expect(bucketOf('2026-11-01', 'week', 1)).toBe('2026-10-26')
    expect(bucketOf('2026-11-01', 'week', 0)).toBe('2026-11-01')
  })
  it('chooses day or week buckets by span', () => {
    expect(bucketForSpan(28)).toBe('day')
    expect(bucketForSpan(91)).toBe('day')
    expect(bucketForSpan(92)).toBe('week')
  })
  it('returns nothing for an inverted window', () => {
    expect(eachDay('2026-09-18', '2026-09-01')).toEqual([])
    expect(bucketKeys('2026-09-18', '2026-09-01', 'day', 1)).toEqual([])
  })
})

describe('localDateOf', () => {
  it('reads timestamps in the local zone, never as UTC', () => {
    // 03:30Z on the 9th is 23:30 EDT on the 8th
    expect(localDateOf('2026-03-09T03:30:00Z')).toBe('2026-03-08')
    expect(localDateOf('2026-01-01T03:00:00Z')).toBe('2025-12-31')
    expect(localDateOf('2026-06-15T12:00:00Z')).toBe('2026-06-15')
  })
  it('passes plain dates through and rejects junk', () => {
    expect(localDateOf('2026-09-18')).toBe('2026-09-18')
    expect(localDateOf('not a date')).toBeNull()
  })
})

describe('previousWindow', () => {
  it('is the same length, ending the day before', () => {
    expect(previousWindow('2026-08-22', '2026-09-18')).toEqual({ from: '2026-07-25', to: '2026-08-21' })
  })
})

describe('fillBuckets', () => {
  it('leaves nulls where there is no data', () => {
    const pts = fillBuckets(['a', 'b', 'c'], new Map([['b', 5]]))
    expect(pts.map((p) => p.value)).toEqual([null, 5, null])
  })
  it('adds notes', () => {
    expect(fillBuckets(['a'], new Map([['a', 1]]), () => 'hi')[0].note).toBe('hi')
  })
})

describe('rolling average', () => {
  const readings = new Map([
    ['2026-09-10', 80],
    ['2026-09-12', 82],
    ['2026-09-16', 81],
  ])
  it('averages the readings inside the trailing window', () => {
    expect(trailingMean(readings, '2026-09-12', 7)).toBe(81)
    expect(trailingMean(readings, '2026-09-16', 7)).toBeCloseTo((80 + 82 + 81) / 3)
    // 09-10 has fallen out of the 7 days ending 09-17
    expect(trailingMean(readings, '2026-09-17', 7)).toBeCloseTo((82 + 81) / 2)
  })
  it('is null when nothing falls inside', () => {
    expect(trailingMean(readings, '2026-09-30', 7)).toBeNull()
    expect(rollingAverage(readings, ['2026-09-30'])[0].value).toBeNull()
  })
})

describe('deltas and tone', () => {
  it('maps polarity to tone', () => {
    expect(toneFor(5, 'up-good', 1)).toBe('good')
    expect(toneFor(-5, 'up-good', 1)).toBe('bad')
    expect(toneFor(5, 'down-good', 1)).toBe('bad')
    expect(toneFor(-5, 'down-good', 1)).toBe('good')
    expect(toneFor(50, 'neutral', 1)).toBe('flat')
  })
  it('is flat below the threshold', () => {
    expect(toneFor(0.4, 'up-good', 0.5)).toBe('flat')
    expect(toneFor(-0.4, 'down-good', 0.5)).toBe('flat')
    expect(toneFor(0.5, 'up-good', 0.5)).toBe('good')
  })
  it('computes absolute and percent changes', () => {
    expect(buildDelta({ current: 110, baseline: 100, baselineLabel: 'x', polarity: 'up-good', flatBelow: 1 })).toEqual({ change: 10, percent: false, baseline: 'x', tone: 'good' })
    expect(buildDelta({ current: 90, baseline: 100, baselineLabel: 'x', polarity: 'up-good', percent: true, flatBelow: 3 })).toEqual({ change: -10, percent: true, baseline: 'x', tone: 'bad' })
  })
  it('is null when a side is missing or a percent has no base', () => {
    expect(buildDelta({ current: 1, baseline: null, baselineLabel: 'x', polarity: 'up-good', flatBelow: 1 })).toBeNull()
    expect(buildDelta({ current: NaN, baseline: 1, baselineLabel: 'x', polarity: 'up-good', flatBelow: 1 })).toBeNull()
    expect(buildDelta({ current: 5, baseline: 0, baselineLabel: 'x', polarity: 'up-good', percent: true, flatBelow: 1 })).toBeNull()
  })
})

describe('formatting', () => {
  it('rounds, separates thousands and trims zeros', () => {
    expect(formatValue(112.5)).toBe('112.5')
    expect(formatValue(112)).toBe('112')
    expect(formatValue(8432.4, 0)).toBe('8,432')
    expect(formatValue(0.04, 1)).toBe('0')
  })
  it('never prints NaN, Infinity or -0', () => {
    expect(formatValue(NaN)).toBeNull()
    expect(formatValue(Infinity)).toBeNull()
    expect(formatValue(null)).toBeNull()
    expect(Object.is(round(-0.01, 1), -0)).toBe(false)
  })
})
