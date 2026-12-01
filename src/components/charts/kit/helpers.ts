// Pure geometry / scale helpers for TimeChart. No React, no DOM.
import { ticks as d3Ticks } from 'd3-array'
import { scaleLinear } from 'd3-scale'
import { line as d3Line } from 'd3-shape'
import { utcMonday, utcMonth, utcYear } from 'd3-time'
import type { Bucket } from '../../../lib/metrics/types'
import { fromDay, toDay, type TickUnit } from './format'

const DAY_MS = 86_400_000

export type DateTick = { day: number; unit: TickUnit }

/** Nice Y domain + 3–5 ticks */
export function niceScale(lo: number, hi: number, target = 4): { domain: [number, number]; ticks: number[] } {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { domain: [0, 1], ticks: [0, 0.5, 1] }
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.1 || 1
    lo -= pad
    hi += pad
  }
  const s = scaleLinear().domain([lo, hi]).nice(target)
  const [d0, d1] = s.domain()
  let ticks = d3Ticks(d0, d1, target)
  if (ticks.length > 5) ticks = d3Ticks(d0, d1, 3)
  if (ticks.length < 3) ticks = d3Ticks(d0, d1, target + 2)
  if (ticks.length > 5) ticks = d3Ticks(d0, d1, 3)
  return { domain: [d0, d1], ticks }
}

/**
 * Raw Y extent before niceing. Bars always start at 0. Lines hug the data (with padding) unless
 * the data sits near zero, in which case 0 is included so the scale never exaggerates.
 */
export function yExtent(kind: 'line' | 'bar' | 'stacked-bar', values: number[], reference?: number): [number, number] {
  const all = reference == null ? values.slice() : [...values, reference]
  if (!all.length) return [0, 1]
  let lo = Math.min(...all)
  let hi = Math.max(...all)
  if (kind !== 'line') return [Math.min(0, lo), hi <= 0 ? 1 : hi]
  if (lo >= 0 && lo < 0.35 * hi) lo = 0
  else {
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.1
    lo -= pad
    hi += pad
    if (all.every((v) => v >= 0) && lo < 0) lo = 0
  }
  return [lo, hi]
}

const ladder: { unit: TickUnit; step: number }[] = [
  { unit: 'day', step: 1 },
  { unit: 'day', step: 2 },
  { unit: 'week', step: 1 },
  { unit: 'week', step: 2 },
  { unit: 'month', step: 1 },
  { unit: 'month', step: 2 },
  { unit: 'month', step: 3 },
  { unit: 'month', step: 6 },
  { unit: 'year', step: 1 },
  { unit: 'year', step: 2 },
  { unit: 'year', step: 5 },
  { unit: 'year', step: 10 },
]

function ticksFor(d0: number, d1: number, unit: TickUnit, step: number): number[] {
  const a = fromDay(d0)
  const b = fromDay(d1 + 1)
  if (unit === 'day') {
    const out: number[] = []
    for (let d = d0; d <= d1; d += step) out.push(d)
    return out
  }
  if (unit === 'week') {
    return utcMonday
      .range(a, b)
      .filter((_, i) => i % step === 0)
      .map((d) => Math.round(d.getTime() / DAY_MS))
  }
  const iv = unit === 'month' ? utcMonth.every(step) : utcYear.every(step)
  return (iv ? iv.range(a, b) : []).map((d) => Math.round(d.getTime() / DAY_MS))
}

/** Smart date ticks: the finest calendar unit (days → weeks → months → years) that fits `maxTicks` */
export function dateTicks(d0: number, d1: number, maxTicks: number): DateTick[] {
  const max = Math.max(1, Math.floor(maxTicks))
  if (d1 < d0) return []
  const span = d1 - d0 + 1
  for (const { unit, step } of ladder) {
    // Cheap upper bound so a 10-year range never enumerates every day
    const approx = unit === 'day' ? span / step : unit === 'week' ? span / (7 * step) : unit === 'month' ? span / (30 * step) : span / (365 * step)
    if (approx > max * 1.6 + 2) continue
    const days = ticksFor(d0, d1, unit, step)
    if (days.length >= 1 && days.length <= max) return days.map((day) => ({ day, unit }))
  }
  return [{ day: d0, unit: 'day' }]
}

/** Index of the entry in sorted `xs` closest to `x` (-1 when empty) */
export function nearestIndex(xs: ArrayLike<number>, x: number): number {
  const n = xs.length
  if (!n) return -1
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (xs[mid] < x) lo = mid
    else hi = mid
  }
  return Math.abs(xs[lo] - x) <= Math.abs(xs[hi] - x) ? lo : hi
}

export type XY = { x: number; y: number }

/** Split into contiguous runs; a null breaks the line (never interpolated across) */
export function segmentRuns(pts: (XY | null)[]): XY[][] {
  const runs: XY[][] = []
  let cur: XY[] = []
  for (const p of pts) {
    if (p == null) {
      if (cur.length) runs.push(cur)
      cur = []
    } else cur.push(p)
  }
  if (cur.length) runs.push(cur)
  return runs
}

const lineGen = d3Line<XY>()
  .x((p) => p.x)
  .y((p) => p.y)

/** Path data for each run with ≥2 points (single points are drawn as dots instead) */
export function runPaths(runs: XY[][]): string[] {
  return runs.filter((r) => r.length > 1).map((r) => lineGen(r) ?? '')
}

export function isolatedPoints(runs: XY[][]): XY[] {
  return runs.filter((r) => r.length === 1).map((r) => r[0])
}

/** Bucket length in days */
export const bucketDays = (b: Bucket) => (b === 'week' ? 7 : 1)

/** Sorted union of dates across series, as day numbers */
export function unionDays(seriesDates: string[][]): number[] {
  const set = new Set<number>()
  for (const dates of seriesDates) for (const d of dates) set.add(toDay(d))
  return [...set].sort((a, b) => a - b)
}
