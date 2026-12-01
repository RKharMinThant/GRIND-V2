// Shared helpers for the metric builders: range windows, bucketing, gap filling, rolling averages,
// deltas and number formatting. Pure; every date is a local YYYY-MM-DD string.

import { addDays, startOfWeek, toLocalDateString } from '../dates'
import { daysBetween } from '../foodWeek'
import type { WeekStart, WeightUnit } from '../units'
import { RANGES, type Bucket, type Delta, type Point, type Polarity, type RangeId } from './types'

/** What every builder needs besides its raw rows. */
export type MetricOptions = {
  /** The user's local date today (YYYY-MM-DD) */
  today: string
  range: RangeId
  /** Display unit for lift loads. Default 'kg'. */
  weightUnit?: WeightUnit
  /** 0 = Sunday, 1 = Monday. Default 1 (the contract's Monday weeks); the hook passes the profile's choice. */
  weekStart?: WeekStart
}

export const DEFAULT_METRIC_WEEK_START: WeekStart = 1

/** A night's sleep the readiness score is measured against: 450 min = 7.5 h (see health/mockReadiness.ts). */
export const SLEEP_NEED_MIN = 450

/** Fitbit's body sections (resting HR, HRV, sleep) only reach back this far. */
export const HEALTH_HISTORY_DAYS = 30

/** Daily-bucket charts switch to weekly buckets beyond this many days so a chart never has hundreds of bars. */
export const MAX_DAILY_BUCKET_DAYS = 91

export const weekStartOf = (o: Pick<MetricOptions, 'weekStart'>): WeekStart => o.weekStart ?? DEFAULT_METRIC_WEEK_START

// ── Numbers ──────────────────────────────────────────────────────────────────

export const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

export function round(n: number, decimals = 1): number {
  const f = 10 ** decimals
  const r = Math.round((n + Number.EPSILON * Math.sign(n)) * f) / f
  return r === 0 ? 0 : r // never "-0"
}

/** '112.5', '8,432', '7' — rounded, thousands separated, no trailing zeros. Non-finite gives null. */
export function formatValue(n: number | null | undefined, decimals = 1): string | null {
  if (!isNum(n)) return null
  return round(n, decimals).toLocaleString('en-US', { maximumFractionDigits: decimals })
}

export function mean(values: (number | null | undefined)[]): number | null {
  const v = values.filter(isNum)
  if (!v.length) return null
  return v.reduce((a, b) => a + b, 0) / v.length
}

export function sum(values: (number | null | undefined)[]): number {
  return values.filter(isNum).reduce((a, b) => a + b, 0)
}

// ── Dates and windows ────────────────────────────────────────────────────────

/**
 * The user's local calendar date for a stored timestamp. A bare YYYY-MM-DD passes through; a
 * timestamptz is read in the device's time zone (what the rest of the app does).
 */
export function localDateOf(stamp: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(stamp)) return stamp
  const d = new Date(stamp)
  if (Number.isNaN(d.getTime())) return null
  return toLocalDateString(d)
}

export function rangeDays(range: RangeId): number | null {
  return RANGES.find((r) => r.id === range)?.days ?? null
}

/**
 * First date of the range ending today (the last N days, today included). 'all' starts at the
 * earliest data date, or today when there is none.
 */
export function rangeStart(range: RangeId, today: string, earliest?: string | null): string {
  const days = rangeDays(range)
  if (days !== null) return addDays(today, -(days - 1))
  return earliest && earliest <= today ? earliest : today
}

/** '4 weeks', '3 months', '6 months', 'year' wording for "in 3 months" / "since first log". */
export function rangePhrase(range: RangeId): string {
  switch (range) {
    case '4w':
      return 'in 4 weeks'
    case '3m':
      return 'in 3 months'
    case '6m':
      return 'in 6 months'
    case '1y':
      return 'in 1 year'
    default:
      return 'over all time'
  }
}

/** Daily or weekly buckets for a window of `spanDays` days. */
export function bucketForSpan(spanDays: number): Bucket {
  return spanDays > MAX_DAILY_BUCKET_DAYS ? 'week' : 'day'
}

/** Every date from `from` to `to` inclusive. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = []
  if (from > to) return out
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

/** Bucket start dates covering from..to (week buckets start on the week's first day). */
export function bucketKeys(from: string, to: string, bucket: Bucket, weekStart: WeekStart): string[] {
  if (from > to) return []
  if (bucket === 'day') return eachDay(from, to)
  const out: string[] = []
  for (let d = startOfWeek(from, weekStart); d <= to; d = addDays(d, 7)) out.push(d)
  return out
}

/** The bucket a date falls in. */
export function bucketOf(date: string, bucket: Bucket, weekStart: WeekStart): string {
  return bucket === 'day' ? date : startOfWeek(date, weekStart)
}

/** Whole days in from..to inclusive. */
export function spanDays(from: string, to: string): number {
  return Math.max(0, daysBetween(from, to) + 1)
}

/** The window of equal length immediately before from..to. */
export function previousWindow(from: string, to: string): { from: string; to: string } {
  const n = spanDays(from, to)
  return { from: addDays(from, -n), to: addDays(from, -1) }
}

/** Earliest of the given dates (ignoring blanks), or null. */
export function earliestDate(dates: (string | null | undefined)[]): string | null {
  let min: string | null = null
  for (const d of dates) if (d && (min === null || d < min)) min = d
  return min
}

/** Is `bucketStart` the week/day that contains today (so its value is still accumulating)? */
export function isOpenBucket(bucketStart: string, bucket: Bucket, today: string, weekStart: WeekStart): boolean {
  return bucketOf(today, bucket, weekStart) === bucketStart
}

// ── Series construction ──────────────────────────────────────────────────────

/** One Point per key, null where the map has nothing (so charts show a gap). */
export function fillBuckets(keys: string[], values: Map<string, number>, note?: (key: string) => string | undefined): Point[] {
  return keys.map((date) => {
    const v = values.get(date)
    const n = note?.(date)
    return { date, value: isNum(v) ? v : null, ...(n ? { note: n } : {}) }
  })
}

/** Points that actually carry a value. */
export const measured = (points: Point[]): Point[] => points.filter((p) => isNum(p.value))

/**
 * Trailing `window`-day mean at `date`: the mean of every reading dated date-(window-1)..date.
 * null when no reading falls inside. `readings` maps date to a single value.
 */
export function trailingMean(readings: Map<string, number>, date: string, window = 7): number | null {
  const vals: number[] = []
  for (let i = 0; i < window; i++) {
    const v = readings.get(addDays(date, -i))
    if (isNum(v)) vals.push(v)
  }
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
}

/** Trailing mean evaluated at each of `dates` (a rolling average over a sparse series). */
export function rollingAverage(readings: Map<string, number>, dates: string[], window = 7, decimals = 2): Point[] {
  return dates.map((date) => {
    const m = trailingMean(readings, date, window)
    return { date, value: m === null ? null : round(m, decimals) }
  })
}

// ── Deltas ───────────────────────────────────────────────────────────────────

/** Tone of a change for a metric's polarity. Neutral metrics are always flat. */
export function toneFor(change: number, polarity: Polarity, flatBelow: number): Delta['tone'] {
  if (!isNum(change) || polarity === 'neutral' || Math.abs(change) < flatBelow) return 'flat'
  const up = change > 0
  return up === (polarity === 'up-good') ? 'good' : 'bad'
}

export type DeltaInput = {
  current: number | null | undefined
  baseline: number | null | undefined
  baselineLabel: string
  polarity: Polarity
  /** Express the change as a percent of the baseline (needs a baseline above 0) */
  percent?: boolean
  /** Changes smaller than this (in the delta's own unit: absolute, or percentage points) read as flat */
  flatBelow: number
  decimals?: number
}

/** A comparison against a named baseline, or null when either side is missing or the percent is undefined. */
export function buildDelta(i: DeltaInput): Delta | null {
  if (!isNum(i.current) || !isNum(i.baseline)) return null
  let change = i.current - i.baseline
  if (i.percent) {
    if (i.baseline <= 0) return null
    change = (change / i.baseline) * 100
  }
  if (!isNum(change)) return null
  const rounded = round(change, i.decimals ?? (i.percent ? 0 : 1))
  // A change that rounds to zero is always flat, so the UI can say "no change" instead of "0 kg"
  const tone = rounded === 0 ? 'flat' : toneFor(change, i.polarity, i.flatBelow)
  return { change: rounded, percent: Boolean(i.percent), baseline: i.baselineLabel, tone }
}
