import { describe, expect, it } from 'vitest'
import { deltaGlyph, describeDelta, formatAxis, formatBucketDate, formatChange, formatNumber, formatValue, formatTick, toDay, toISO } from './format'
import { dateTicks, isolatedPoints, nearestIndex, niceScale, runPaths, segmentRuns, unionDays, yExtent } from './helpers'
import { sparkValues } from './MiniSpark'
import { seriesColor } from './palette'

describe('niceScale', () => {
  it('gives 3–5 ticks covering the data', () => {
    for (const [lo, hi] of [[0, 97], [71.2, 74.9], [0, 12500], [3, 3], [0, 0.4]] as const) {
      const s = niceScale(lo, hi)
      expect(s.ticks.length).toBeGreaterThanOrEqual(3)
      expect(s.ticks.length).toBeLessThanOrEqual(5)
      expect(s.domain[0]).toBeLessThanOrEqual(Math.min(lo, hi))
      expect(s.domain[1]).toBeGreaterThanOrEqual(Math.max(lo, hi))
    }
  })
  it('survives non-finite input', () => {
    expect(niceScale(NaN, 1).ticks.length).toBeGreaterThan(1)
  })
})

describe('yExtent', () => {
  it('bars start at 0', () => expect(yExtent('bar', [40, 90])[0]).toBe(0))
  it('lines hug the data', () => {
    const [lo, hi] = yExtent('line', [70, 74])
    expect(lo).toBeGreaterThan(60)
    expect(hi).toBeGreaterThan(74)
  })
  it('lines near zero include 0', () => expect(yExtent('line', [2, 100])[0]).toBe(0))
  it('includes the reference', () => expect(yExtent('bar', [1, 2], 10)[1]).toBe(10))
  it('is safe with no data', () => expect(yExtent('line', [])).toEqual([0, 1]))
})

describe('dateTicks', () => {
  const d = (s: string) => toDay(s)
  it('uses days for a short span', () => {
    const t = dateTicks(d('2026-03-01'), d('2026-03-07'), 8)
    expect(t[0].unit).toBe('day')
    expect(t.length).toBe(7)
  })
  it('uses weeks for ~3 months and respects the max', () => {
    const t = dateTicks(d('2026-01-01'), d('2026-03-31'), 6)
    expect(t.length).toBeLessThanOrEqual(6)
    expect(['week', 'month']).toContain(t[0].unit)
  })
  it('uses months for a year', () => {
    const t = dateTicks(d('2025-06-01'), d('2026-05-31'), 6)
    expect(t[0].unit).toBe('month')
    expect(t.length).toBeLessThanOrEqual(6)
  })
  it('uses years for a decade', () => {
    const t = dateTicks(d('2016-01-01'), d('2026-01-01'), 5)
    expect(t[0].unit).toBe('year')
    expect(t.length).toBeLessThanOrEqual(5)
  })
  it('handles a single day', () => expect(dateTicks(d('2026-03-01'), d('2026-03-01'), 4).length).toBe(1))
  it('keeps ticks inside the range', () => {
    const a = d('2026-02-10')
    const b = d('2026-08-20')
    for (const t of dateTicks(a, b, 5)) {
      expect(t.day).toBeGreaterThanOrEqual(a)
      expect(t.day).toBeLessThanOrEqual(b)
    }
  })
})

describe('nearestIndex', () => {
  const xs = [10, 20, 30, 50]
  it('snaps to the closest', () => {
    expect(nearestIndex(xs, 14)).toBe(0)
    expect(nearestIndex(xs, 16)).toBe(1)
    expect(nearestIndex(xs, 41)).toBe(3)
    expect(nearestIndex(xs, -100)).toBe(0)
    expect(nearestIndex(xs, 999)).toBe(3)
  })
  it('handles 0 and 1 entries', () => {
    expect(nearestIndex([], 5)).toBe(-1)
    expect(nearestIndex([7], 100)).toBe(0)
  })
  it('works on 500 points', () => {
    const big = Array.from({ length: 500 }, (_, i) => i * 3)
    expect(nearestIndex(big, 301)).toBe(100)
  })
})

describe('null-gap segmentation', () => {
  const p = (x: number, y: number) => ({ x, y })
  it('breaks runs at nulls', () => {
    const runs = segmentRuns([p(0, 1), p(1, 2), null, p(3, 3), p(4, 4), null, null, p(7, 1)])
    expect(runs.map((r) => r.length)).toEqual([2, 2, 1])
    expect(runPaths(runs).length).toBe(2)
    expect(isolatedPoints(runs)).toEqual([p(7, 1)])
  })
  it('never joins across a gap', () => {
    const paths = runPaths(segmentRuns([p(0, 0), p(1, 1), null, p(5, 5), p(6, 6)]))
    expect(paths.every((d) => (d.match(/M/g) ?? []).length === 1)).toBe(true)
  })
  it('all-null yields nothing', () => expect(segmentRuns([null, null])).toEqual([]))
})

describe('unionDays', () => {
  it('merges and sorts', () => expect(unionDays([['2026-03-02', '2026-03-01'], ['2026-03-02', '2026-03-03']])).toEqual([toDay('2026-03-01'), toDay('2026-03-02'), toDay('2026-03-03')]))
})

describe('delta glyph and tone', () => {
  it('maps sign to glyph', () => {
    expect(deltaGlyph(2)).toBe('▲')
    expect(deltaGlyph(-0.5)).toBe('▼')
    expect(deltaGlyph(0)).toBe('—')
    expect(deltaGlyph(NaN)).toBe('—')
  })
  it('keeps direction independent of tone', () => {
    const bad = describeDelta({ change: 3, percent: false, baseline: 'vs last week', tone: 'bad' }, 'bpm', 'en-US')
    expect(bad.glyph).toBe('▲')
    expect(bad.tone).toBe('is-bad')
    expect(bad.text).toBe('+3 bpm')
    const good = describeDelta({ change: -2.5, percent: false, baseline: 'x', tone: 'good' }, 'kg', 'en-US')
    expect(good.glyph).toBe('▼')
    expect(good.tone).toBe('is-good')
    expect(good.text).toBe('−2.5 kg')
    expect(describeDelta({ change: 0, percent: true, baseline: 'x', tone: 'flat' }, '', 'en-US')).toMatchObject({ glyph: '—', tone: 'is-flat', text: '0%', flat: true })
    expect(describeDelta({ change: 1, percent: false, baseline: 'x', tone: 'good' }, 'kg', 'en-US').flat).toBe(false)
  })
  it('formats percent changes', () => expect(formatChange(12.4, true, 'kg', 'en-US')).toBe('+12%'))
})

describe('format helpers', () => {
  it('groups thousands and trims decimals', () => {
    expect(formatNumber(12345.678, undefined, 'en-US')).toBe('12,346')
    expect(formatNumber(72.46, undefined, 'en-US')).toBe('72.5')
    expect(formatNumber(72, undefined, 'en-US')).toBe('72')
  })
  it('respects locale', () => expect(formatNumber(12345.6, 1, 'de-DE')).toBe('12.345,6'))
  it('joins units', () => {
    expect(formatValue(2400, 'kcal', undefined, 'en-US')).toBe('2,400 kcal')
    expect(formatValue(42, '%', undefined, 'en-US')).toBe('42%')
    expect(formatValue(null, 'kg')).toBe('—')
    expect(formatValue(5, '', undefined, 'en-US')).toBe('5')
  })
  it('formats axis labels compactly', () => {
    expect(formatAxis(12500, 2500, 'en-US')).toBe('12.5K')
    expect(formatAxis(0.5, 0.5, 'en-US')).toBe('0.5')
    expect(formatAxis(80, 20, 'en-US')).toBe('80')
  })
  it('round-trips ISO days', () => expect(toISO(toDay('2026-03-01'))).toBe('2026-03-01'))
  it('formats bucket dates', () => {
    const now = new Date('2026-06-01T12:00:00')
    expect(formatBucketDate('2026-03-03', 'day', 'en-US', now)).toBe('Tue, Mar 3')
    expect(formatBucketDate('2026-03-02', 'week', 'en-US', now)).toBe('Week of Mar 2')
    expect(formatBucketDate('2025-12-29', 'day', 'en-US', now)).toContain('2025')
  })
  it('formats ticks', () => {
    expect(formatTick(toDay('2026-03-01'), 'year', false, 'en-US')).toBe('2026')
    expect(formatTick(toDay('2026-03-01'), 'month', false, 'en-US')).toBe('Mar')
    expect(formatTick(toDay('2026-03-01'), 'month', true, 'en-US')).toContain('26')
  })
})

describe('series colour + spark values', () => {
  it('single series uses brand tokens, many use cat order', () => {
    expect(seriesColor('line', 1, 0)).toBe('var(--chart-line)')
    expect(seriesColor('bar', 1, 0)).toBe('var(--chart-fill)')
    expect(seriesColor('stacked-bar', 3, 2)).toBe('var(--cat-3)')
    expect(seriesColor('stacked-bar', 12, 11)).toBe('var(--cat-8)')
  })
  it('takes the tail and sums stacks', () => {
    const mk = (id: string, vs: (number | null)[]) => ({ id, label: id, unit: '', points: vs.map((v, i) => ({ date: `2026-03-0${i + 1}`, value: v })) })
    expect(sparkValues({ kind: 'line', series: [mk('a', [1, 2, 3, 4])] }, 2)).toEqual([3, 4])
    expect(sparkValues({ kind: 'stacked-bar', series: [mk('a', [1, 2]), mk('b', [3, null])] }, 5)).toEqual([4, 2])
    expect(sparkValues({ kind: 'line', series: [] })).toEqual([])
  })
})
