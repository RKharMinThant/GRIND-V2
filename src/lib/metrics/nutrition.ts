// Nutrition metrics: calories and protein against target, macro split, weekly averages.
//
// Rules
// - Only days with at least one meal item are "logged". A day with nothing logged is a gap (null),
//   never 0 kcal, and never drags an average down.
// - Today is still being filled in, so it is drawn (noted `today so far`) but left out of averages
//   and over/under counts unless it is the only logged day.
// - Weekly buckets (ranges longer than 91 days) show the average per LOGGED day in that week.
// - The target is the user's current one; past targets aren't stored, so the reference line is flat.
//   The Fitbit burn bonus is not applied.

import { addDays, startOfWeek } from '../dates'
import { dayTotals, type Targets, type Totals } from '../nutrition'
import type { WeekStart } from '../units'
import type { Meal } from '../../types/database'
import {
  bucketForSpan,
  bucketKeys,
  buildDelta,
  fillBuckets,
  formatValue,
  isOpenBucket,
  mean,
  rangeStart,
  round,
  spanDays,
  weekStartOf,
  type MetricOptions,
} from './range'
import type { Bucket, Metric, Polarity, Series } from './types'

export type MealLike = Pick<Meal, 'eaten_on' | 'items'>

/** Longest history the hook loads for nutrition ('all' is capped here). */
export const MEALS_MAX_DAYS = 730

type Day = { date: string; totals: Totals }

/** Totals per logged day, oldest first. */
export function loggedDays(meals: MealLike[], today: string): Day[] {
  const byDate = new Map<string, Meal['items']>()
  for (const m of meals) {
    if (!m.items.length || m.eaten_on > today) continue
    byDate.set(m.eaten_on, [...(byDate.get(m.eaten_on) ?? []), ...m.items])
  }
  return [...byDate].map(([date, items]) => ({ date, totals: dayTotals(items) })).sort((a, b) => a.date.localeCompare(b.date))
}

/** Days that count towards averages: everything but today, unless today is all there is. */
function settled(days: Day[], today: string): Day[] {
  const past = days.filter((d) => d.date < today)
  return past.length ? past : days
}

type Field = 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g'

type Window = { from: string; bucket: Bucket; days: Day[] }

function windowOf(all: Day[], o: MetricOptions): Window {
  const from = rangeStart(o.range, o.today, all[0]?.date)
  return { from, bucket: bucketForSpan(spanDays(from, o.today)), days: all.filter((d) => d.date >= from) }
}

/** Per-bucket values of one field: a day's total, or a week's average per logged day. */
function bucketValues(days: Day[], field: Field, bucket: Bucket, ws: WeekStart): { values: Map<string, number>; counts: Map<string, number> } {
  const groups = new Map<string, number[]>()
  for (const d of days) {
    const k = bucket === 'day' ? d.date : startOfWeek(d.date, ws)
    groups.set(k, [...(groups.get(k) ?? []), d.totals[field]])
  }
  const values = new Map<string, number>()
  const counts = new Map<string, number>()
  for (const [k, v] of groups) {
    values.set(k, round(mean(v) ?? 0, 0))
    counts.set(k, v.length)
  }
  return { values, counts }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function dailyVsTarget(
  meals: MealLike[],
  o: MetricOptions,
  cfg: { id: string; title: string; field: 'kcal' | 'protein_g'; unit: string; target: number | null; polarity: Polarity; flatBelow: number; mode: 'ceiling' | 'floor' },
): Metric {
  const ws = weekStartOf(o)
  const all = loggedDays(meals, o.today)
  const { from, bucket, days } = windowOf(all, o)
  const keys = bucketKeys(from, o.today, bucket, ws)
  const { values, counts } = bucketValues(days, cfg.field, bucket, ws)
  const target = cfg.target && cfg.target > 0 ? cfg.target : null
  const over = (v: number) => target !== null && v > target

  const note = (date: string): string | undefined => {
    if (bucket === 'week') {
      const n = counts.get(date)
      return n ? `${plural(n, 'day')} logged${isOpenBucket(date, 'week', o.today, ws) ? ' · in progress' : ''}` : undefined
    }
    if (date === o.today && values.has(date)) return 'today so far'
    const v = values.get(date)
    return v !== undefined && cfg.mode === 'ceiling' && over(v) ? 'Over target' : undefined
  }

  const base = {
    id: cfg.id,
    group: 'nutrition' as const,
    title: cfg.title,
    unit: cfg.unit,
    polarity: cfg.polarity,
    kind: 'bar' as const,
    bucket,
    series: [{ id: cfg.field, label: cfg.title, unit: cfg.unit, points: fillBuckets(keys, values, note) }] as Series[],
    ...(target !== null ? { reference: { value: target, label: `Target ${formatValue(target, 0)}`, kind: 'goal' as const } } : {}),
  }
  if (days.length < 2) {
    return { ...base, value: null, delta: null, empty: 'Log meals on two different days to see a trend' }
  }

  const basis = settled(days, o.today)
  const avg = mean(basis.map((d) => d.totals[cfg.field]))
  const lastWeek = mean(all.filter((d) => d.date >= addDays(o.today, -7) && d.date < o.today).map((d) => d.totals[cfg.field]))
  const weekBefore = mean(all.filter((d) => d.date >= addDays(o.today, -14) && d.date < addDays(o.today, -7)).map((d) => d.totals[cfg.field]))
  const countIn = (a: string, b: string) => all.filter((d) => d.date >= a && d.date < b).length
  const comparable = countIn(addDays(o.today, -7), o.today) >= 2 && countIn(addDays(o.today, -14), addDays(o.today, -7)) >= 2

  const hit = target === null ? null : basis.filter((d) => (cfg.mode === 'ceiling' ? d.totals[cfg.field] <= target : d.totals[cfg.field] >= target)).length
  const caption =
    target === null
      ? 'no target set'
      : cfg.mode === 'ceiling'
        ? `${basis.length - hit!} of ${plural(basis.length, 'day')} over target`
        : `target hit on ${hit} of ${plural(basis.length, 'day')}`
  const totalsOf = basis.map((d) => d.totals[cfg.field])

  return {
    ...base,
    value: formatValue(avg, 0),
    caption,
    delta: comparable
      ? buildDelta({ current: lastWeek, baseline: weekBefore, baselineLabel: 'vs previous week', polarity: cfg.polarity, flatBelow: cfg.flatBelow, decimals: 0 })
      : null,
    stats: [
      ['Avg per day', `${formatValue(avg, 0)} ${cfg.unit}`],
      ['Days logged', String(days.length)],
      ...(target !== null
        ? [[cfg.mode === 'ceiling' ? 'Days over target' : 'Days on target', String(cfg.mode === 'ceiling' ? basis.length - hit! : hit)] as [string, string]]
        : []),
      ['Highest day', `${formatValue(Math.max(...totalsOf), 0)} ${cfg.unit}`],
      ['Lowest day', `${formatValue(Math.min(...totalsOf), 0)} ${cfg.unit}`],
    ],
  }
}

/** Calories per day (or per logged day each week) against the calorie target. */
export function buildCalories(meals: MealLike[], targets: Targets | null, o: MetricOptions): Metric {
  return dailyVsTarget(meals, o, {
    id: 'nutrition.calories',
    title: 'Calories',
    field: 'kcal',
    unit: 'kcal',
    target: targets?.kcal ?? null,
    // Whether more is better depends on the user's goal (cut or bulk), so the app doesn't judge it
    polarity: 'neutral',
    flatBelow: 50,
    mode: 'ceiling',
  })
}

/** Protein per day against the protein target; reaching it is the good direction. */
export function buildProtein(meals: MealLike[], targets: Targets | null, o: MetricOptions): Metric {
  return dailyVsTarget(meals, o, {
    id: 'nutrition.protein',
    title: 'Protein',
    field: 'protein_g',
    unit: 'g',
    target: targets?.protein_g ?? null,
    polarity: 'up-good',
    flatBelow: 5,
    mode: 'floor',
  })
}

/** Average daily protein / carbs / fat per week, stacked. Headline is the share of energy. */
export function buildMacroSplit(meals: MealLike[], o: MetricOptions): Metric {
  const ws = weekStartOf(o)
  const all = loggedDays(meals, o.today)
  const from = rangeStart(o.range, o.today, all[0]?.date)
  const keys = bucketKeys(from, o.today, 'week', ws)
  const days = all.filter((d) => d.date >= from)
  const note = (date: string) => (isOpenBucket(date, 'week', o.today, ws) ? 'week in progress' : undefined)
  const mk = (id: string, label: string, field: Field): Series => ({
    id,
    label,
    unit: 'g',
    points: fillBuckets(keys, bucketValues(days, field, 'week', ws).values, note),
  })
  const base = {
    id: 'nutrition.macros',
    group: 'nutrition' as const,
    title: 'Macro split',
    unit: '% P/C/F',
    polarity: 'neutral' as const,
    kind: 'stacked-bar' as const,
    bucket: 'week' as const,
    series: [mk('protein', 'Protein', 'protein_g'), mk('carbs', 'Carbs', 'carbs_g'), mk('fat', 'Fat', 'fat_g')],
  }
  if (days.length < 2) return { ...base, value: null, delta: null, empty: 'Log meals on two different days to see your macro split' }

  const basis = settled(days, o.today)
  const p = mean(basis.map((d) => d.totals.protein_g)) ?? 0
  const c = mean(basis.map((d) => d.totals.carbs_g)) ?? 0
  const f = mean(basis.map((d) => d.totals.fat_g)) ?? 0
  const energy = p * 4 + c * 4 + f * 9
  if (!(energy > 0)) return { ...base, value: null, delta: null, empty: 'The meals logged so far have no macro numbers' }
  const pPct = Math.round(((p * 4) / energy) * 100)
  const fPct = Math.round(((f * 9) / energy) * 100)
  const cPct = Math.max(0, 100 - pPct - fPct)
  return {
    ...base,
    value: `${pPct}/${cPct}/${fPct}`,
    caption: `avg ${formatValue(p, 0)}g protein · ${formatValue(c, 0)}g carbs · ${formatValue(f, 0)}g fat`,
    delta: null,
    stats: [
      ['Protein', `${formatValue(p, 0)} g · ${pPct}%`],
      ['Carbs', `${formatValue(c, 0)} g · ${cPct}%`],
      ['Fat', `${formatValue(f, 0)} g · ${fPct}%`],
      ['Days logged', String(days.length)],
    ],
  }
}

/** A week needs this many logged days before its average is trusted for the headline. */
export const MIN_DAYS_FOR_WEEK_AVERAGE = 3

/** Average calories per logged day, week by week; headline is the last complete week vs the one before. */
export function buildWeeklyAverages(meals: MealLike[], targets: Targets | null, o: MetricOptions): Metric {
  const ws = weekStartOf(o)
  const all = loggedDays(meals, o.today)
  const from = rangeStart(o.range, o.today, all[0]?.date)
  const keys = bucketKeys(from, o.today, 'week', ws)
  const days = all.filter((d) => startOfWeek(d.date, ws) >= startOfWeek(from, ws))
  const { values, counts } = bucketValues(days, 'kcal', 'week', ws)
  const thisWeek = startOfWeek(o.today, ws)
  const note = (date: string) => {
    const n = counts.get(date)
    return n ? `${plural(n, 'day')} logged${date === thisWeek ? ' · in progress' : ''}` : undefined
  }
  const target = targets?.kcal && targets.kcal > 0 ? targets.kcal : null
  const base = {
    id: 'nutrition.weekly-avg',
    group: 'nutrition' as const,
    title: 'Weekly average',
    unit: 'kcal/day',
    polarity: 'neutral' as const,
    kind: 'bar' as const,
    bucket: 'week' as const,
    series: [{ id: 'kcal', label: 'Calories per day', unit: 'kcal', points: fillBuckets(keys, values, note) }] as Series[],
    ...(target !== null ? { reference: { value: target, label: `Target ${formatValue(target, 0)}`, kind: 'goal' as const } } : {}),
  }

  const solid = (k: string) => (counts.get(k) ?? 0) >= MIN_DAYS_FOR_WEEK_AVERAGE
  const lastWeekKey = [...keys].reverse().find((k) => k < thisWeek && solid(k))
  if (!lastWeekKey) {
    return { ...base, value: null, delta: null, empty: `Log ${MIN_DAYS_FOR_WEEK_AVERAGE} or more days in a week to see its average` }
  }
  const prevKey = addDays(lastWeekKey, -7)
  const weekDays = days.filter((d) => startOfWeek(d.date, ws) === lastWeekKey)
  return {
    ...base,
    value: formatValue(values.get(lastWeekKey), 0),
    caption: `last full week · ${plural(counts.get(lastWeekKey)!, 'day')} logged`,
    delta: solid(prevKey)
      ? buildDelta({ current: values.get(lastWeekKey), baseline: values.get(prevKey), baselineLabel: 'vs previous week', polarity: 'neutral', flatBelow: 50, decimals: 0 })
      : null,
    stats: [
      ['Calories', `${formatValue(values.get(lastWeekKey), 0)} kcal/day`],
      ['Protein', `${formatValue(mean(weekDays.map((d) => d.totals.protein_g)), 0)} g/day`],
      ['Carbs', `${formatValue(mean(weekDays.map((d) => d.totals.carbs_g)), 0)} g/day`],
      ['Fat', `${formatValue(mean(weekDays.map((d) => d.totals.fat_g)), 0)} g/day`],
    ],
  }
}

export function buildNutritionMetrics(meals: MealLike[], targets: Targets | null, o: MetricOptions): Metric[] {
  return [buildCalories(meals, targets, o), buildProtein(meals, targets, o), buildMacroSplit(meals, o), buildWeeklyAverages(meals, targets, o)]
}
