// Fitbit health metrics (resting HR, HRV, sleep, steps, readiness) and GRIND Age history.
//
// How far back the data goes (be honest about it in the UI):
// - resting HR, HRV, sleep nights and the activity section: the provider returns the last 30 days.
// - steps: the health sync keeps 120 days (health.steps), so steps reach further than the rest.
// - readiness: only today's score exists, no history, so it is a single point.
// - GRIND Age: one reading per week, saved forever (grind_age_weekly).
// A range longer than the data shows what exists, adds a "Data window" stat and says so in the
// caption. Nothing is padded or invented.

import { addDays } from '../dates'
import type { DailyActivity, DailySteps, HeartSection, ReadinessScore, SleepSection } from '../../health/types'
import {
  bucketKeys,
  buildDelta,
  eachDay,
  fillBuckets,
  formatValue,
  isNum,
  mean,
  measured,
  rangeDays,
  rangePhrase,
  rangeStart,
  round,
  SLEEP_NEED_MIN,
  HEALTH_HISTORY_DAYS,
  type MetricOptions,
} from './range'
import type { ChartKind, Metric, Point, Polarity, Reference, Series } from './types'

export const STEPS_HISTORY_DAYS = 120

export type GrindAgeRow = { week_start: string; grind_age: number | string; chronological_age: number | string }

export type HealthInputs = {
  /** null when Fitbit isn't connected (or the section hasn't loaded) */
  activity: DailyActivity[] | null
  /** The sync's daily steps (up to 120 days); merged with `activity` */
  steps: DailySteps[]
  heart: HeartSection | null
  sleep: SleepSection | null
  readiness: ReadinessScore | null
  grindAge: GrindAgeRow[]
  /** The user's daily step goal */
  stepGoal: number
}

const SLEEP_NEED_H = SLEEP_NEED_MIN / 60

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : (v as number)
  return isNum(n) ? n : null
}

type DailyCfg = {
  id: string
  title: string
  unit: string
  kind: ChartKind
  polarity: Polarity
  values: Map<string, number> | null
  /** How far back this source reaches */
  depth: number
  /** 'latest' headline = most recent reading; 'average' = mean over the range */
  headline: 'latest' | 'average'
  decimals: number
  flatBelow: number
  /** Today is partial (steps): left out of averages and comparisons */
  excludeToday?: boolean
  reference?: (values: number[]) => Reference | null
  caption?: (ctx: { avg: number | null; latest: number; days: number; settled: number[] }) => string | undefined
  stats?: (values: number[]) => [string, string][]
  emptyDisconnected: string
  emptyThin: string
}

function dailyMetric(cfg: DailyCfg, o: MetricOptions): Metric {
  const data = cfg.values
  const dates = data ? [...data.keys()].filter((d) => d <= o.today).sort() : []
  const depthFrom = addDays(o.today, -(cfg.depth - 1))
  let from = rangeStart(o.range, o.today, dates[0])
  if (from < depthFrom) from = depthFrom
  const days = rangeDays(o.range)
  const limited = days !== null && addDays(o.today, -(days - 1)) < depthFrom

  const keys = eachDay(from, o.today)
  const inRange = new Map(dates.filter((d) => d >= from).map((d) => [d, data!.get(d)!]))
  const points: Point[] = fillBuckets(keys, inRange, cfg.excludeToday ? (d) => (d === o.today && inRange.has(d) ? 'today so far' : undefined) : undefined)
  const values = [...inRange.values()]
  const series: Series[] = [{ id: cfg.id.split('.')[1], label: cfg.title, unit: cfg.unit, points }]

  const ref = values.length >= 2 ? (cfg.reference?.(values) ?? undefined) : undefined
  const base = {
    id: cfg.id,
    group: 'health' as const,
    title: cfg.title,
    unit: cfg.unit,
    polarity: cfg.polarity,
    kind: cfg.kind,
    bucket: 'day' as const,
    series,
    ...(ref ? { reference: ref } : {}),
  }
  if (data === null) return { ...base, value: null, delta: null, empty: cfg.emptyDisconnected }
  if (measured(points).length < 2) return { ...base, value: null, delta: null, empty: cfg.emptyThin }

  const settledDates = [...inRange.keys()].filter((d) => !cfg.excludeToday || d < o.today)
  const settled = (settledDates.length ? settledDates : [...inRange.keys()]).map((d) => inRange.get(d)!)
  const avg = mean(settled)
  const lastDate = [...inRange.keys()].pop()!
  const latest = inRange.get(lastDate)!

  // The last 7 days against the 7 before, counted back from the last full day
  const end = cfg.excludeToday ? addDays(o.today, -1) : o.today
  const win = (a: number, b: number) => {
    const v: number[] = []
    for (let i = a; i <= b; i++) {
      const x = data.get(addDays(end, -i))
      if (isNum(x)) v.push(x)
    }
    return v
  }
  const recent = win(0, 6)
  const prior = win(7, 13)
  const comparable = recent.length >= 2 && prior.length >= 2

  const caption = cfg.caption?.({ avg, latest, days: values.length, settled })
  const windowNote = limited ? `last ${cfg.depth} days only` : undefined
  const stats: [string, string][] = [...(cfg.stats?.(values) ?? [])]
  if (limited) stats.push(['Data window', `last ${cfg.depth} days`])

  return {
    ...base,
    value: formatValue(cfg.headline === 'latest' ? latest : avg, cfg.decimals),
    caption: [caption, windowNote].filter(Boolean).join(' · ') || undefined,
    delta: comparable
      ? buildDelta({ current: mean(recent), baseline: mean(prior), baselineLabel: 'vs previous week', polarity: cfg.polarity, flatBelow: cfg.flatBelow, decimals: cfg.decimals })
      : null,
    stats,
  }
}

const statLine = (label: string, v: number, unit: string, d = 0): [string, string] => [label, `${formatValue(v, d)} ${unit}`]

const toMap = <T,>(rows: T[] | undefined, date: (r: T) => string, value: (r: T) => number | null): Map<string, number> => {
  const m = new Map<string, number>()
  for (const r of rows ?? []) {
    const v = value(r)
    if (v !== null) m.set(date(r), v)
  }
  return m
}

export function buildRestingHr(heart: HeartSection | null, o: MetricOptions): Metric {
  return dailyMetric(
    {
      id: 'health.resting-hr',
      title: 'Resting heart rate',
      unit: 'bpm',
      kind: 'line',
      polarity: 'down-good',
      values: heart ? toMap(heart.restingHr, (r) => r.date, (r) => num(r.bpm)) : null,
      depth: HEALTH_HISTORY_DAYS,
      headline: 'latest',
      decimals: 0,
      flatBelow: 1,
      reference: (v) => ({ value: round(mean(v) ?? 0, 0), label: `Avg ${formatValue(mean(v), 0)}`, kind: 'average' }),
      caption: ({ avg }) => (avg === null ? undefined : `avg ${formatValue(avg, 0)} bpm`),
      stats: (v) => [statLine('Average', mean(v)!, 'bpm'), statLine('Lowest', Math.min(...v), 'bpm'), statLine('Highest', Math.max(...v), 'bpm')],
      emptyDisconnected: 'Connect Fitbit to see your resting heart rate',
      emptyThin: 'Needs resting heart rate from two different days',
    },
    o,
  )
}

export function buildHrv(heart: HeartSection | null, o: MetricOptions): Metric {
  return dailyMetric(
    {
      id: 'health.hrv',
      title: 'Heart rate variability',
      unit: 'ms',
      kind: 'line',
      polarity: 'up-good',
      values: heart ? toMap(heart.hrv, (r) => r.date, (r) => num(r.ms)) : null,
      depth: HEALTH_HISTORY_DAYS,
      headline: 'latest',
      decimals: 0,
      flatBelow: 2,
      reference: (v) => ({ value: round(mean(v) ?? 0, 0), label: `Avg ${formatValue(mean(v), 0)}`, kind: 'average' }),
      caption: ({ avg }) => (avg === null ? undefined : `avg ${formatValue(avg, 0)} ms`),
      stats: (v) => [statLine('Average', mean(v)!, 'ms'), statLine('Lowest', Math.min(...v), 'ms'), statLine('Highest', Math.max(...v), 'ms')],
      emptyDisconnected: 'Connect Fitbit to see your heart rate variability',
      emptyThin: 'Needs heart rate variability from two different nights',
    },
    o,
  )
}

/** Hours asleep per night (the date the night ended). */
export function buildSleep(sleep: SleepSection | null, o: MetricOptions): Metric {
  let values: Map<string, number> | null = null
  if (sleep) {
    values = new Map()
    for (const n of sleep.nights) {
      const min = num(n.asleepMin)
      if (min !== null && min > 0) values.set(n.date, round((values.get(n.date) ?? 0) + min / 60, 2))
    }
  }
  return dailyMetric(
    {
      id: 'health.sleep',
      title: 'Sleep',
      unit: 'h',
      kind: 'line',
      polarity: 'up-good',
      values,
      depth: HEALTH_HISTORY_DAYS,
      headline: 'average',
      decimals: 1,
      flatBelow: 0.2,
      reference: () => ({ value: SLEEP_NEED_H, label: `Need ${formatValue(SLEEP_NEED_H, 1)} h`, kind: 'goal' }),
      caption: ({ days }) => `avg per night · ${days} ${days === 1 ? 'night' : 'nights'}`,
      stats: (v) => [
        statLine('Average', mean(v)!, 'h', 1),
        statLine('Longest', Math.max(...v), 'h', 1),
        statLine('Shortest', Math.min(...v), 'h', 1),
        ['Nights at goal', `${v.filter((x) => x >= SLEEP_NEED_H).length} of ${v.length}`],
      ],
      emptyDisconnected: 'Connect Fitbit to see your sleep',
      emptyThin: 'Needs sleep from two different nights',
    },
    o,
  )
}

/** Steps per day against the user's goal. Today is left out of the average. */
export function buildSteps(activity: DailyActivity[] | null, steps: DailySteps[], stepGoal: number, o: MetricOptions): Metric {
  const connected = activity !== null || steps.length > 0
  const values = new Map<string, number>()
  for (const a of activity ?? []) if (isNum(a.steps)) values.set(a.date, a.steps)
  for (const s of steps) if (isNum(s.steps)) values.set(s.date, s.steps)
  const goal = isNum(stepGoal) && stepGoal > 0 ? Math.round(stepGoal) : 0

  return dailyMetric(
    {
      id: 'health.steps',
      title: 'Steps',
      unit: 'steps',
      kind: 'bar',
      polarity: 'up-good',
      values: connected ? values : null,
      depth: STEPS_HISTORY_DAYS,
      headline: 'average',
      decimals: 0,
      flatBelow: 300,
      excludeToday: true,
      reference: () => (goal ? { value: goal, label: `Goal ${formatValue(goal, 0)}`, kind: 'goal' } : null),
      caption: ({ settled }) => (goal ? `avg per day · goal hit ${settled.filter((v) => v >= goal).length} of ${settled.length}` : 'avg per day'),
      stats: (v) => [statLine('Average', mean(v)!, 'steps'), statLine('Best day', Math.max(...v), 'steps'), ['Total', `${formatValue(v.reduce((a, b) => a + b, 0), 0)} steps`]],
      emptyDisconnected: 'Connect Fitbit to see your steps',
      emptyThin: 'Needs steps from two different days',
    },
    o,
  )
}

const ZONE_LABEL = { green: 'ready to push', yellow: 'take it steady', red: 'prioritise recovery' } as const

/** Today's readiness score. There is no history, so this is a single reading. */
export function buildReadiness(readiness: ReadinessScore | null, _o?: MetricOptions): Metric {
  const base = {
    id: 'health.readiness',
    group: 'health' as const,
    title: 'Readiness',
    unit: '/100',
    polarity: 'up-good' as const,
    kind: 'line' as const,
    bucket: 'day' as const,
  }
  const point = (r: ReadinessScore | null): Series[] => [{ id: 'readiness', label: 'Readiness', unit: '/100', points: r && isNum(r.score) ? [{ date: r.date, value: r.score }] : [] }]
  if (!readiness) return { ...base, series: point(null), value: null, delta: null, empty: 'Connect Fitbit to see your daily readiness' }
  if (readiness.status === 'building' || !isNum(readiness.score)) {
    const left = Math.max(0, 7 - readiness.baselineDays)
    return {
      ...base,
      series: point(null),
      value: null,
      delta: null,
      empty: readiness.status === 'building' ? `Building your baseline: ${left} more ${left === 1 ? 'day' : 'days'} of Fitbit data needed` : 'No readiness score for last night yet',
    }
  }
  const comp = (label: string, c: ReadinessScore['hrv'], unit: string): [string, string] => [label, c.value === null ? '—' : `${formatValue(c.value, 0)} ${unit}${c.score === null ? '' : ` · ${formatValue(c.score, 0)}/100`}`]
  return {
    ...base,
    series: point(readiness),
    value: formatValue(readiness.score, 0),
    caption: readiness.zone ? ZONE_LABEL[readiness.zone] : undefined,
    delta: null,
    stats: [comp('HRV', readiness.hrv, 'ms'), comp('Resting HR', readiness.restingHr, 'bpm'), comp('Sleep', readiness.sleep, 'min')],
  }
}

/** The ages the GRIND Age card reads out, e.g. "2.1 years younger than your real age". */
export function ageGapText(grindAge: number, realAge: number): string {
  const gap = Math.round((grindAge - realAge) * 10) / 10
  if (Math.abs(gap) < 0.05) return 'same as your real age'
  const n = Math.abs(gap).toFixed(1)
  return `${n} ${n === '1.0' ? 'year' : 'years'} ${gap < 0 ? 'younger' : 'older'} than your real age`
}

/**
 * GRIND Age week by week. Lower is better, and the gap to real age is how the app frames it
 * (younger = good), so the delta is down-good and the real age is drawn as the reference.
 * Weeks always start on Monday here: that is how the server dates its readings.
 */
export function buildGrindAge(rows: GrindAgeRow[], o: MetricOptions): Metric {
  const parsed = rows
    .map((r) => ({ week: r.week_start, age: num(r.grind_age), real: num(r.chronological_age) }))
    .filter((r): r is { week: string; age: number; real: number } => r.age !== null && r.real !== null && r.week <= o.today)
    .sort((a, b) => a.week.localeCompare(b.week))
  const from = rangeStart(o.range, o.today, parsed[0]?.week)
  const inRange = parsed.filter((r) => r.week >= addDays(from, -6))
  const keys = bucketKeys(from, o.today, 'week', 1)
  const byWeek = new Map(inRange.map((r) => [r.week, round(r.age, 1)]))
  const points = fillBuckets(keys, byWeek)
  const latest = inRange[inRange.length - 1]

  const base = {
    id: 'health.grind-age',
    group: 'health' as const,
    title: 'GRIND Age',
    unit: 'years',
    polarity: 'down-good' as const,
    kind: 'line' as const,
    bucket: 'week' as const,
    series: [{ id: 'grind-age', label: 'GRIND Age', unit: 'years', points }] as Series[],
    ...(latest ? { reference: { value: round(latest.real, 1), label: `Real age ${formatValue(latest.real, 1)}`, kind: 'goal' as const } } : {}),
  }
  if (inRange.length < 2) {
    return { ...base, value: null, delta: null, empty: 'GRIND Age adds one reading a week. Your trend appears after the second' }
  }
  const first = inRange[0]
  const ages = inRange.map((r) => r.age)
  return {
    ...base,
    value: formatValue(latest.age, 1),
    caption: ageGapText(latest.age, latest.real),
    delta: buildDelta({ current: latest.age, baseline: first.age, baselineLabel: rangePhrase(o.range), polarity: 'down-good', flatBelow: 0.2, decimals: 1 }),
    stats: [
      ['GRIND Age', `${formatValue(latest.age, 1)} y`],
      ['Real age', `${formatValue(latest.real, 1)} y`],
      ['Best (lowest)', `${formatValue(Math.min(...ages), 1)} y`],
      ['Weeks tracked', String(inRange.length)],
    ],
  }
}

export function buildHealthMetrics(i: HealthInputs, o: MetricOptions): Metric[] {
  return [
    buildReadiness(i.readiness, o),
    buildRestingHr(i.heart, o),
    buildHrv(i.heart, o),
    buildSleep(i.sleep, o),
    buildSteps(i.activity, i.steps, i.stepGoal, o),
    buildGrindAge(i.grindAge, o),
  ]
}
