// Formatting helpers for the chart kit. Pure and locale-agnostic: every Intl call takes an optional
// locale and falls back to the runtime's own (the user's) locale.
import type { Delta } from '../../../lib/metrics/types'

const DAY_MS = 86_400_000

/** 'YYYY-MM-DD' → whole days since the Unix epoch (UTC, so DST never shifts a bucket) */
export function toDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, (m || 1) - 1, d || 1) / DAY_MS)
}

export function fromDay(day: number): Date {
  return new Date(day * DAY_MS)
}

export function toISO(day: number): string {
  return fromDay(day).toISOString().slice(0, 10)
}

const nfCache = new Map<string, Intl.NumberFormat>()
function nf(locale: string | undefined, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale ?? ''}|${JSON.stringify(opts)}`
  let f = nfCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat(locale, opts)
    nfCache.set(key, f)
  }
  return f
}

/** 12345.678 → '12,345.7' (grouping per locale). `maxFrac` defaults to 1 below 100, else 0. */
export function formatNumber(n: number, maxFrac?: number, locale?: string): string {
  if (!Number.isFinite(n)) return '—'
  const frac = maxFrac ?? (Math.abs(n) < 100 ? 1 : 0)
  return nf(locale, { maximumFractionDigits: frac, minimumFractionDigits: 0 }).format(n)
}

/** Units that hug the number ('%', '°') versus those that take a space ('kg') */
function joinUnit(num: string, unit: string): string {
  if (!unit) return num
  return unit === '%' || unit === '°' ? `${num}${unit}` : `${num} ${unit}`
}

export function formatValue(n: number | null, unit: string, maxFrac?: number, locale?: string): string {
  if (n == null) return '—'
  return joinUnit(formatNumber(n, maxFrac, locale), unit)
}

/** Decimal places needed to show ticks spaced `step` apart without repeats */
export function decimalsForStep(step: number): number {
  if (!(step > 0) || step >= 1) return 0
  return Math.min(3, Math.ceil(-Math.log10(step)))
}

/** Compact axis label: 12,500 → '12.5k' */
export function formatAxis(n: number, step: number, locale?: string): string {
  if (Math.abs(n) >= 10_000) return nf(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
  return formatNumber(n, decimalsForStep(step), locale)
}

const dfCache = new Map<string, Intl.DateTimeFormat>()
function df(locale: string | undefined, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale ?? ''}|${JSON.stringify(opts)}`
  let f = dfCache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' })
    dfCache.set(key, f)
  }
  return f
}

/** Readout / table date: 'Tue, 3 Mar' (day) or 'Week of 3 Mar' (week); year added when not the current one */
export function formatBucketDate(iso: string, bucket: 'day' | 'week', locale?: string, now = new Date()): string {
  const d = fromDay(toDay(iso))
  const withYear = d.getUTCFullYear() !== now.getFullYear()
  if (bucket === 'week') {
    const s = df(locale, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }).format(d)
    return `Week of ${s}`
  }
  return df(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  }).format(d)
}

export type TickUnit = 'day' | 'week' | 'month' | 'year'

/** X-axis tick label by tick granularity. `showYear` adds the year (first tick, or January). */
export function formatTick(day: number, unit: TickUnit, showYear: boolean, locale?: string): string {
  const d = fromDay(day)
  switch (unit) {
    case 'year':
      return df(locale, { year: 'numeric' }).format(d)
    case 'month':
      return df(locale, showYear ? { month: 'short', year: '2-digit' } : { month: 'short' }).format(d)
    default:
      return df(locale, { day: 'numeric', month: 'short' }).format(d)
  }
}

export type DeltaGlyph = '▲' | '▼' | '—'

/** Direction glyph from the sign of the change. Colour (tone) is separate and never the only cue. */
export function deltaGlyph(change: number): DeltaGlyph {
  if (!Number.isFinite(change) || Math.abs(change) < 1e-9) return '—'
  return change > 0 ? '▲' : '▼'
}

export function deltaWord(change: number): 'up' | 'down' | 'unchanged' {
  const g = deltaGlyph(change)
  return g === '▲' ? 'up' : g === '▼' ? 'down' : 'unchanged'
}

export type ToneClass = 'is-good' | 'is-bad' | 'is-flat'
export function toneClass(tone: Delta['tone']): ToneClass {
  return tone === 'good' ? 'is-good' : tone === 'bad' ? 'is-bad' : 'is-flat'
}

/** '+2.5 kg', '−4%', '0 kg' */
export function formatChange(change: number, percent: boolean, unit: string, locale?: string): string {
  const abs = Math.abs(change)
  const num = formatNumber(abs, abs < 10 ? 1 : 0, locale)
  if (deltaGlyph(change) === '—') return percent ? '0%' : joinUnit('0', unit)
  const sign = change > 0 ? '+' : '−'
  return percent ? `${sign}${num}%` : `${sign}${joinUnit(num, unit)}`
}

/** Everything a delta line needs: glyph, text, tone class */
export function describeDelta(delta: Delta, unit: string, locale?: string) {
  return {
    glyph: deltaGlyph(delta.change),
    word: deltaWord(delta.change),
    text: formatChange(delta.change, delta.percent, unit, locale),
    tone: toneClass(delta.tone),
    baseline: delta.baseline,
    /** No movement: show "— no change <baseline>" rather than "0 kg" */
    flat: deltaGlyph(delta.change) === '—',
  }
}
