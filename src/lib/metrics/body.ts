// Body weight: readings from body_measurements plus a 7-day rolling average. Always kg.
//
// Weigh-ins are sparse, so the line only carries the days that were actually measured (a chart
// should connect them) rather than a null for every day in between. Several readings on one day
// collapse to the latest one. Beyond 200 days the chart switches to weekly means.

import { addDays, startOfWeek } from '../dates'
import {
  buildDelta,
  formatValue,
  isNum,
  mean,
  measured,
  rangeStart,
  round,
  spanDays,
  trailingMean,
  weekStartOf,
  rollingAverage,
  type MetricOptions,
} from './range'
import type { Metric, Point, Series } from './types'

export type WeightRow = { measured_on: string; weight_kg: number | string; created_at?: string }

/** Windows longer than this many days are drawn as weekly means. */
export const WEIGHT_WEEKLY_AFTER_DAYS = 200

/** Trailing window of the rolling average, in days. */
export const WEIGHT_AVG_DAYS = 7

/** One reading per day (the latest entered), oldest first. Unusable rows are dropped. */
export function dailyWeights(rows: WeightRow[], today: string): Map<string, number> {
  const sorted = [...rows].sort((a, b) => a.measured_on.localeCompare(b.measured_on) || (a.created_at ?? '').localeCompare(b.created_at ?? ''))
  const map = new Map<string, number>()
  for (const r of sorted) {
    const kg = Number(r.weight_kg)
    if (r.measured_on <= today && isNum(kg) && kg > 0) map.set(r.measured_on, kg)
  }
  return new Map([...map].sort((a, b) => a[0].localeCompare(b[0])))
}

export function buildBodyWeight(rows: WeightRow[], o: MetricOptions): Metric {
  const ws = weekStartOf(o)
  const readings = dailyWeights(rows, o.today)
  const dates = [...readings.keys()]
  const from = rangeStart(o.range, o.today, dates[0])
  const inRange = dates.filter((d) => d >= from)
  const weekly = spanDays(from, o.today) > WEIGHT_WEEKLY_AFTER_DAYS

  let weight: Point[]
  let average: Point[]
  if (!weekly) {
    weight = inRange.map((date) => ({ date, value: round(readings.get(date)!, 1) }))
    average = rollingAverage(readings, inRange, WEIGHT_AVG_DAYS)
  } else {
    const weeks = new Map<string, string[]>()
    for (const d of inRange) weeks.set(startOfWeek(d, ws), [...(weeks.get(startOfWeek(d, ws)) ?? []), d])
    weight = [...weeks].map(([week, ds]) => ({ date: week, value: round(mean(ds.map((d) => readings.get(d)!)) ?? 0, 1) }))
    average = [...weeks].map(([week, ds]) => ({ date: week, value: roundOrNull(trailingMean(readings, ds[ds.length - 1], WEIGHT_AVG_DAYS)) }))
  }

  const series: Series[] = [
    { id: 'weight', label: 'Weight', unit: 'kg', points: weight },
    { id: 'avg7', label: '7-day avg', unit: 'kg', points: average },
  ]
  const base = {
    id: 'body.weight',
    group: 'body' as const,
    title: 'Body weight',
    unit: 'kg',
    polarity: 'neutral' as const,
    kind: 'line' as const,
    bucket: weekly ? ('week' as const) : ('day' as const),
    series,
  }
  if (measured(weight).length < 2 || inRange.length < 2) {
    return { ...base, value: null, delta: null, empty: 'Log your weight on two different days to see a trend' }
  }

  const latestDate = inRange[inRange.length - 1]
  const latest = readings.get(latestDate)!
  const avgNow = trailingMean(readings, latestDate, WEIGHT_AVG_DAYS)
  const avgThen = trailingMean(readings, addDays(latestDate, -28), WEIGHT_AVG_DAYS)
  const values = inRange.map((d) => readings.get(d)!)
  const first = readings.get(inRange[0])!
  const change = round(latest - first, 1)
  return {
    ...base,
    value: formatValue(latest, 1),
    caption: avgNow === null ? undefined : `7-day avg ${formatValue(avgNow, 1)} kg`,
    delta: buildDelta({ current: avgNow, baseline: avgThen, baselineLabel: 'vs 4 wks ago', polarity: 'neutral', flatBelow: 0.2, decimals: 1 }),
    stats: [
      ['Latest', `${formatValue(latest, 1)} kg`],
      ['7-day avg', avgNow === null ? '—' : `${formatValue(avgNow, 1)} kg`],
      ['Change in range', `${change > 0 ? '+' : ''}${formatValue(change, 1)} kg`],
      ['Lowest', `${formatValue(Math.min(...values), 1)} kg`],
      ['Highest', `${formatValue(Math.max(...values), 1)} kg`],
      ['Weigh-ins', String(inRange.length)],
    ],
  }
}

const roundOrNull = (n: number | null): number | null => (n === null ? null : round(n, 2))

export function buildBodyMetrics(rows: WeightRow[], o: MetricOptions): Metric[] {
  return [buildBodyWeight(rows, o)]
}
