// Consistency metrics: sessions per week vs goal, streak, training heatmap, session length.
//
// Counting rules
// - A SESSION is a unique local day with at least one non-rest log (isRestLog). Two workouts on one
//   day are one session day in the weekly count (same unique-day idea as weekSessionCount), though
//   the heatmap shows the real number of workouts.
//   Sessions per week matches the Home ring (weekSessionCount): every logged day counts towards the
//   weekly goal, rest days included, as everywhere else in the app. The bars split each week into
//   training days and rest days so the difference stays visible.
// - The STREAK matches calcStreakStats exactly: every logged day counts, rest days included
//   (resting on purpose keeps the streak alive), with a grace day for "not logged yet today".
// - The headline for sessions/week is an average over COMPLETE weeks; the week in progress is drawn
//   but flagged `week in progress`, and is only used when nothing else exists.

import { addDays, startOfWeek } from '../dates'
import { parseDuration } from '../duration'
import { calcStreakStats } from '../streaks'
import { isRestLog, type Log } from '../../types/database'
import {
  bucketKeys,
  buildDelta,
  eachDay,
  fillBuckets,
  formatValue,
  isOpenBucket,
  mean,
  measured,
  rangeStart,
  round,
  sum,
  weekStartOf,
  type MetricOptions,
} from './range'
import type { Metric, Point, Series } from './types'

export type ConsistencyOptions = MetricOptions & { weeklyGoal: number }

/** Longest span the training heatmap draws (53 weeks of columns). */
export const HEATMAP_MAX_DAYS = 371

type LogLike = Pick<Log, 'log_date' | 'workout' | 'duration'>

/** Non-rest workouts per local date. */
function workoutsByDate(logs: LogLike[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const l of logs) if (!isRestLog(l.workout)) map.set(l.log_date, (map.get(l.log_date) ?? 0) + 1)
  return map
}

const earliestLog = (logs: LogLike[]): string | null => logs.reduce<string | null>((m, l) => (m === null || l.log_date < m ? l.log_date : m), null)

const note = (o: MetricOptions) => (date: string) => (isOpenBucket(date, 'week', o.today, weekStartOf(o)) ? 'week in progress' : undefined)

// ── Sessions per week ────────────────────────────────────────────────────────

export function buildSessionsPerWeek(logs: LogLike[], o: ConsistencyOptions): Metric {
  const ws = weekStartOf(o)
  const goal = Math.max(1, Math.round(o.weeklyGoal) || 1)
  const inScope = logs.filter((l) => l.log_date <= o.today)
  const workouts = workoutsByDate(inScope)
  // Logged days with no workout: rest days (a day with a workout and a rest entry is a training day)
  const restDays = new Set(inScope.filter((l) => isRestLog(l.workout) && !workouts.has(l.log_date)).map((l) => l.log_date))
  const first = earliestLog(logs)
  const from = rangeStart(o.range, o.today, first)
  const keys = bucketKeys(from, o.today, 'week', ws)
  const firstWeek = first ? startOfWeek(first, ws) : null
  const thisWeek = startOfWeek(o.today, ws)

  // Unique logged days per week over the whole history (baselines may reach before the range)
  const trainPerWeek = new Map<string, number>()
  const restPerWeek = new Map<string, number>()
  const bump = (m: Map<string, number>, d: string) => {
    const k = startOfWeek(d, ws)
    m.set(k, (m.get(k) ?? 0) + 1)
  }
  for (const d of workouts.keys()) bump(trainPerWeek, d)
  for (const d of restDays) bump(restPerWeek, d)
  const trainOf = (k: string) => trainPerWeek.get(k) ?? 0
  const restOf = (k: string) => restPerWeek.get(k) ?? 0
  const countOf = (k: string) => trainOf(k) + restOf(k)
  const counted = keys.filter((k) => firstWeek !== null && k >= firstWeek)
  const trainValues = new Map(counted.map((k) => [k, trainOf(k)]))
  const restValues = new Map(counted.map((k) => [k, restOf(k)]))

  const base = {
    id: 'consistency.sessions',
    group: 'consistency' as const,
    title: 'Days logged per week',
    unit: 'days/wk',
    polarity: 'up-good' as const,
    kind: 'stacked-bar' as const,
    bucket: 'week' as const,
    series: [
      { id: 'training', label: 'Training', unit: 'days', points: fillBuckets(keys, trainValues, note(o)) },
      { id: 'rest', label: 'Rest', unit: 'days', points: fillBuckets(keys, restValues, note(o)) },
    ] as Series[],
    reference: { value: goal, label: `Goal ${goal}`, kind: 'goal' as const },
  }

  const total = sum(counted.map(countOf))
  if (total === 0 || counted.length < 2) {
    return { ...base, value: null, delta: null, empty: 'Log sessions across two weeks to see how consistent you are' }
  }

  const complete = counted.filter((k) => k < thisWeek)
  const basis = complete.length ? complete : counted
  const avg = mean(basis.map(countOf))
  const hit = basis.filter((k) => countOf(k) >= goal).length

  // Last 4 complete weeks against the 4 complete weeks before them
  const allComplete = bucketKeys(firstWeek!, addDays(thisWeek, -1), 'week', ws)
  const recent = allComplete.slice(-4)
  const prior = allComplete.slice(-8, -4)
  const delta = prior.length
    ? buildDelta({ current: mean(recent.map(countOf)), baseline: mean(prior.map(countOf)), baselineLabel: 'vs previous 4 wks', polarity: 'up-good', flatBelow: 0.25, decimals: 1 })
    : null

  return {
    ...base,
    value: formatValue(avg, 1),
    caption: `goal ${goal}/wk · hit in ${hit} of ${basis.length} weeks`,
    delta,
    stats: [
      ['Avg per week', `${formatValue(avg, 1)}`],
      ['Goal weeks hit', `${hit} of ${basis.length}`],
      ['Training days', String(sum(counted.map(trainOf)))],
      ['Rest days', String(sum(counted.map(restOf)))],
      ['Best week', String(Math.max(...counted.map(countOf)))],
    ],
  }
}

// ── Streak ───────────────────────────────────────────────────────────────────

export function buildStreak(logs: LogLike[], o: MetricOptions): Metric {
  const ws = weekStartOf(o)
  const dates = [...new Set(logs.map((l) => l.log_date).filter((d) => d && d <= o.today))].sort()
  const stats = calcStreakStats(dates, o.today)

  // Length of the run ending on each logged day
  const run = new Map<string, number>()
  for (const d of dates) run.set(d, (run.get(addDays(d, -1)) ?? 0) + 1)
  const streakAt = (d: string) => run.get(d) ?? run.get(addDays(d, -1)) ?? 0

  const from = rangeStart(o.range, o.today, dates[0])
  const keys = bucketKeys(from, o.today, 'week', ws)
  const firstWeek = dates.length ? startOfWeek(dates[0], ws) : null
  const values = new Map<string, number>()
  for (const k of keys) {
    if (firstWeek === null || k < firstWeek) continue
    const end = addDays(k, 6) > o.today ? o.today : addDays(k, 6)
    values.set(k, streakAt(end))
  }

  const base = {
    id: 'consistency.streak',
    group: 'consistency' as const,
    title: 'Streak',
    unit: 'days',
    polarity: 'up-good' as const,
    kind: 'line' as const,
    bucket: 'week' as const,
    series: [{ id: 'streak', label: 'Streak at week end', unit: 'days', points: fillBuckets(keys, values, note(o)) }] as Series[],
  }
  if (dates.length === 0) {
    return { ...base, value: null, delta: null, empty: 'Log a session or a rest day to start a streak' }
  }
  return {
    ...base,
    value: String(stats.current),
    caption: `best ${stats.best} ${stats.best === 1 ? 'day' : 'days'} · rest days count`,
    delta: null,
    stats: [
      ['Current', `${stats.current} ${stats.current === 1 ? 'day' : 'days'}`],
      ['Best', `${stats.best} ${stats.best === 1 ? 'day' : 'days'}`],
      ['Days logged', String(stats.totalDays)],
      ['This month', String(stats.monthDays)],
    ],
  }
}

// ── Heatmap ──────────────────────────────────────────────────────────────────

/** Daily workout counts for the range (capped at 53 weeks), starting on a week boundary. */
export function buildHeatmap(logs: LogLike[], o: MetricOptions): Metric {
  const ws = weekStartOf(o)
  const inScope = logs.filter((l) => l.log_date <= o.today)
  const first = earliestLog(inScope)
  let from = rangeStart(o.range, o.today, first)
  const capFrom = addDays(o.today, -(HEATMAP_MAX_DAYS - 1))
  if (from < capFrom) from = capFrom
  from = startOfWeek(from, ws)

  const workouts = workoutsByDate(inScope)
  const restDays = new Set(inScope.filter((l) => isRestLog(l.workout)).map((l) => l.log_date))
  const points: Point[] = eachDay(from, o.today).map((date) => {
    if (first === null || date < first) return { date, value: null }
    const n = workouts.get(date) ?? 0
    return n === 0 && restDays.has(date) ? { date, value: 0, note: 'Rest day' } : { date, value: n }
  })

  const inWindow = points.filter((p) => p.value !== null)
  const sessions = sum(inWindow.map((p) => p.value))
  const activeDays = inWindow.filter((p) => (p.value ?? 0) > 0).length
  const base = {
    id: 'consistency.heatmap',
    group: 'consistency' as const,
    title: 'Training days',
    unit: 'sessions',
    polarity: 'up-good' as const,
    kind: 'heatmap' as const,
    bucket: 'day' as const,
    series: [{ id: 'sessions', label: 'Workouts', unit: 'sessions', points }] as Series[],
  }
  if (sessions === 0) return { ...base, value: null, delta: null, empty: 'Log a session to start filling the calendar' }
  return {
    ...base,
    value: String(sessions),
    caption: `${activeDays} active ${activeDays === 1 ? 'day' : 'days'}`,
    delta: null,
    stats: [
      ['Workouts', String(sessions)],
      ['Active days', String(activeDays)],
      ['Rest days logged', String(points.filter((p) => p.note === 'Rest day').length)],
    ],
  }
}

// ── Session length ───────────────────────────────────────────────────────────

const minutesOf = (l: LogLike): number => {
  const { hours, minutes } = parseDuration(l.duration)
  return hours * 60 + minutes
}

/** Average workout length per week, from the durations typed on logs (logs without one are skipped). */
export function buildSessionDuration(logs: LogLike[], o: MetricOptions): Metric {
  const ws = weekStartOf(o)
  const timed = logs.filter((l) => l.log_date <= o.today && !isRestLog(l.workout) && minutesOf(l) > 0)
  const first = timed.reduce<string | null>((m, l) => (m === null || l.log_date < m ? l.log_date : m), null)
  const from = rangeStart(o.range, o.today, first)
  const keys = bucketKeys(from, o.today, 'week', ws)

  const weeks = new Map<string, number[]>()
  for (const l of timed) {
    const k = startOfWeek(l.log_date, ws)
    weeks.set(k, [...(weeks.get(k) ?? []), minutesOf(l)])
  }
  const values = new Map<string, number>()
  for (const k of keys) {
    const m = mean(weeks.get(k) ?? [])
    if (m !== null) values.set(k, round(m, 0))
  }
  const points = fillBuckets(keys, values, note(o))

  const base = {
    id: 'consistency.duration',
    group: 'consistency' as const,
    title: 'Session length',
    unit: 'min',
    polarity: 'neutral' as const,
    kind: 'line' as const,
    bucket: 'week' as const,
    series: [{ id: 'duration', label: 'Avg session', unit: 'min', points }] as Series[],
  }
  const inWindow = timed.filter((l) => l.log_date >= from)
  if (measured(points).length < 2) {
    return { ...base, value: null, delta: null, empty: 'Add a duration to sessions in two different weeks to see this' }
  }

  const mins = inWindow.map(minutesOf)
  const recentFrom = addDays(o.today, -27)
  const priorFrom = addDays(o.today, -55)
  const recent = mean(timed.filter((l) => l.log_date >= recentFrom).map(minutesOf))
  const prior = mean(timed.filter((l) => l.log_date >= priorFrom && l.log_date < recentFrom).map(minutesOf))
  return {
    ...base,
    value: formatValue(mean(mins), 0),
    caption: `across ${mins.length} timed ${mins.length === 1 ? 'session' : 'sessions'}`,
    delta: buildDelta({ current: recent, baseline: prior, baselineLabel: 'vs previous 4 wks', polarity: 'neutral', flatBelow: 3, decimals: 0 }),
    stats: [
      ['Average', `${formatValue(mean(mins), 0)} min`],
      ['Longest', `${Math.max(...mins)} min`],
      ['Shortest', `${Math.min(...mins)} min`],
      ['Total time', `${formatValue(sum(mins) / 60, 1)} h`],
    ],
  }
}

export function buildConsistencyMetrics(logs: LogLike[], o: ConsistencyOptions): Metric[] {
  return [buildSessionsPerWeek(logs, o), buildStreak(logs, o), buildHeatmap(logs, o), buildSessionDuration(logs, o)]
}
