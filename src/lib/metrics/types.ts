// Shared contract between the metric data layer (src/lib/metrics/*) and the chart kit
// (src/components/charts/kit/*). Pure data: no React, no DOM.

/** Time windows offered by every chart's range control */
export type RangeId = '4w' | '3m' | '6m' | '1y' | 'all'

export const RANGES: { id: RangeId; label: string; days: number | null }[] = [
  { id: '4w', label: '4W', days: 28 },
  { id: '3m', label: '3M', days: 91 },
  { id: '6m', label: '6M', days: 182 },
  { id: '1y', label: '1Y', days: 365 },
  { id: 'all', label: 'All', days: null },
]

/** One reading. `date` is the user's local calendar date YYYY-MM-DD (week buckets use the Monday). */
export type Point = { date: string; value: number | null; note?: string }

/** Marks drawn on top of a series, e.g. PRs */
export type Marker = { date: string; value: number; label: string }

export type Series = {
  id: string
  label: string
  /** Display unit, e.g. 'kg', 'kcal', 'g', 'bpm', 'min', 'sessions', '' */
  unit: string
  points: Point[]
  markers?: Marker[]
}

/** How a metric is drawn in full */
export type ChartKind = 'line' | 'bar' | 'stacked-bar' | 'heatmap'

/** Which way is good: a rising resting HR is bad, a rising 1RM is good, body weight is neutral */
export type Polarity = 'up-good' | 'down-good' | 'neutral'

export type Bucket = 'day' | 'week'

/** Comparison shown on a data card, always against a named baseline */
export type Delta = {
  /** Signed change in the metric's unit (or percent when `percent` is true) */
  change: number
  percent: boolean
  /** Human baseline, e.g. 'vs last week', 'vs 4-wk avg', 'in 90 days' */
  baseline: string
  /** Derived from polarity: good | bad | flat */
  tone: 'good' | 'bad' | 'flat'
}

/** A goal/target drawn as a horizontal reference line */
export type Reference = { value: number; label: string; kind: 'goal' | 'average' }

/** Everything a data card and its full chart need */
export type Metric = {
  id: string
  /** Section on Trends */
  group: 'strength' | 'consistency' | 'nutrition' | 'body' | 'health'
  title: string
  /** Headline number formatted for display (already rounded), e.g. '112.5' */
  value: string | null
  unit: string
  /** Short context under the value, e.g. 'best set 92.5 × 7' */
  caption?: string
  delta: Delta | null
  polarity: Polarity
  kind: ChartKind
  bucket: Bucket
  /** One or more series; stacked bars use several (e.g. volume by muscle group) */
  series: Series[]
  reference?: Reference
  /** Summary stats for the full page, e.g. [['Best', '115 kg'], ['Sessions', '14']] */
  stats?: [string, string][]
  /** Why there's no data, when value is null, e.g. 'Log two sessions of this lift to see a trend' */
  empty?: string
}
