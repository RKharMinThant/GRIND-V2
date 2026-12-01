// Strength metrics: estimated 1RM per lift, weekly volume by muscle group, PR timeline.
//
// Rules
// - Every lift_history row is read in the user's preferred unit (convertSets), so a lift logged in
//   lb and one in kg add up. Day = the local date of recorded_at.
// - PRs come from prEvents() over each lift's WHOLE history (a PR is relative to everything before
//   it), then are cut to the range. Only 1RM and heaviest-set PRs count; "volume" PRs fire whenever
//   a session simply has more sets, which would swamp the timeline.

import { addDays, friendlyDateShort, startOfWeek } from '../dates'
import { latestPerLiftDay, volumeOf, type LiftHistoryPoint } from '../overload'
import { convertSets, estimatedOneRepMax, prEvents, type WeightUnit } from '../strength'
import { MUSCLE_GROUPS, type LiftSet, type TrackedLift } from '../../types/database'
import {
  bucketKeys,
  buildDelta,
  earliestDate,
  fillBuckets,
  formatValue,
  isOpenBucket,
  localDateOf,
  mean,
  rangePhrase,
  rangeStart,
  round,
  spanDays,
  sum,
  weekStartOf,
  previousWindow,
  type MetricOptions,
} from './range'
import type { Marker, Metric, Point, Series } from './types'

export type LiftRef = Pick<TrackedLift, 'id' | 'exercise_name' | 'muscle_group' | 'unit'>

/** The most groups a stacked volume chart names; the rest fold into "Other". */
export const MAX_VOLUME_GROUPS = 7

const unitOf = (o: MetricOptions): WeightUnit => o.weightUnit ?? 'kg'
const fromUnit = (p: LiftHistoryPoint): WeightUnit => (p.unit === 'lb' ? 'lb' : 'kg')

type DayStat = {
  date: string
  e1rm: number
  heaviest: number
  heaviestReps: number
  bestSet: { weight: number; reps: number }
  volume: number
}

function setsInUnit(p: LiftHistoryPoint, unit: WeightUnit): LiftSet[] {
  return convertSets(p.sets_detail, fromUnit(p), unit)
}

/** One entry per local date (best of that day's rows), oldest first, for one lift. */
export function liftDayStats(history: LiftHistoryPoint[], unit: WeightUnit): DayStat[] {
  const byDate = new Map<string, DayStat>()
  // Volume counts the day's last snapshot only; best sets still consider every row
  const volumeRows = new Set(latestPerLiftDay(history).map((p) => p.id))
  for (const p of history) {
    const date = localDateOf(p.recorded_at)
    if (!date) continue
    const sets = setsInUnit(p, unit)
    let day = byDate.get(date)
    if (!day) {
      day = { date, e1rm: 0, heaviest: 0, heaviestReps: 0, bestSet: { weight: 0, reps: 0 }, volume: 0 }
      byDate.set(date, day)
    }
    let bestE = day.e1rm
    for (const s of sets) {
      const e = estimatedOneRepMax(s)
      if (e > bestE || (e === bestE && e > 0 && s.weight > day.bestSet.weight)) {
        bestE = e
        day.bestSet = { weight: s.weight, reps: s.reps }
      }
      if (s.weight > day.heaviest || (s.weight === day.heaviest && s.reps > day.heaviestReps)) {
        day.heaviest = s.weight
        day.heaviestReps = s.reps
      }
    }
    day.e1rm = bestE
    if (volumeRows.has(p.id)) day.volume += volumeOf(sets)
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

const byLift = (history: LiftHistoryPoint[]): Map<string, LiftHistoryPoint[]> => {
  const map = new Map<string, LiftHistoryPoint[]>()
  for (const p of history) {
    const list = map.get(p.lift_id)
    if (list) list.push(p)
    else map.set(p.lift_id, [p])
  }
  return map
}

/**
 * The user's most-trained lifts, most recently trained first (ties: more sessions, then name).
 * Lifts with no history are left out.
 */
export function topLifts(lifts: LiftRef[], history: LiftHistoryPoint[], limit = 4): LiftRef[] {
  const grouped = byLift(history)
  const ranked = lifts
    .map((lift) => {
      const rows = grouped.get(lift.id) ?? []
      const dates = new Set(rows.map((r) => localDateOf(r.recorded_at)).filter(Boolean))
      const last = rows.reduce((m, r) => (r.recorded_at > m ? r.recorded_at : m), '')
      return { lift, last, sessions: dates.size }
    })
    .filter((r) => r.sessions > 0)
  ranked.sort((a, b) => b.last.localeCompare(a.last) || b.sessions - a.sessions || a.lift.exercise_name.localeCompare(b.lift.exercise_name))
  return ranked.slice(0, Math.max(0, limit)).map((r) => r.lift)
}

const wt = (n: number): string => formatValue(n, 1) ?? '0'

/** Estimated 1RM over time for one lift. `history` may hold other lifts' rows; they are ignored. */
export function buildE1rmMetric(lift: LiftRef, history: LiftHistoryPoint[], o: MetricOptions): Metric {
  const unit = unitOf(o)
  const rows = history.filter((p) => p.lift_id === lift.id)
  const all = liftDayStats(rows, unit)
  const from = rangeStart(o.range, o.today, all[0]?.date)
  const days = all.filter((d) => d.date >= from && d.date <= o.today && d.e1rm > 0)

  const points: Point[] = days.map((d) => ({ date: d.date, value: d.e1rm }))
  const byDate = new Map(days.map((d) => [d.date, d]))
  const markers: Marker[] = []
  for (const e of prEvents(lift.exercise_name, rows, unit)) {
    if (e.kind !== 'oneRepMax') continue
    const date = localDateOf(e.recorded_at)
    if (!date || !byDate.has(date) || markers.some((m) => m.date === date)) continue
    markers.push({ date, value: byDate.get(date)!.e1rm, label: 'PR' })
  }

  const series: Series[] = [{ id: 'e1rm', label: 'Est. 1RM', unit, points, markers }]
  const base = {
    id: `strength.e1rm.${lift.id}`,
    group: 'strength' as const,
    title: lift.exercise_name,
    unit,
    polarity: 'up-good' as const,
    kind: 'line' as const,
    bucket: 'day' as const,
    series,
  }
  if (days.length < 2) {
    return {
      ...base,
      value: null,
      delta: null,
      empty: `Log ${lift.exercise_name} on two different days in this range to see a trend`,
    }
  }

  const first = days[0]
  const last = days[days.length - 1]
  const best = days.reduce((m, d) => (d.e1rm > m.e1rm ? d : m), days[0])
  const heaviest = days.reduce((m, d) => (d.heaviest > m.heaviest || (d.heaviest === m.heaviest && d.heaviestReps > m.heaviestReps) ? d : m), days[0])
  return {
    ...base,
    value: formatValue(last.e1rm, 1),
    caption: `best set ${wt(best.bestSet.weight)} × ${best.bestSet.reps}`,
    delta: buildDelta({ current: last.e1rm, baseline: first.e1rm, baselineLabel: rangePhrase(o.range), polarity: 'up-good', flatBelow: 0.5 }),
    stats: [
      ['Best e1RM', `${wt(best.e1rm)} ${unit}`],
      ['Heaviest set', `${wt(heaviest.heaviest)} ${unit} × ${heaviest.heaviestReps}`],
      ['Sessions', String(days.length)],
      ['Total volume', `${formatValue(sum(days.map((d) => d.volume)), 0)} ${unit}`],
      ['PRs', String(markers.length)],
    ],
  }
}

/** One e1RM metric per top lift (see topLifts). Pass `limit` to cap how many. */
export function buildE1rmMetrics(lifts: LiftRef[], history: LiftHistoryPoint[], o: MetricOptions, limit = 4): Metric[] {
  return topLifts(lifts, history, limit).map((l) => buildE1rmMetric(l, history, o))
}

// ── Weekly volume by muscle group ────────────────────────────────────────────

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'other'

/**
 * Display order of the muscle-group series: the app's canonical order, then any custom names
 * alphabetically, then "Other". Stable so a group keeps its colour across ranges.
 */
export function orderGroups(names: string[]): string[] {
  const canon = MUSCLE_GROUPS as readonly string[]
  const known = canon.filter((g) => names.includes(g))
  const custom = names.filter((n) => !canon.includes(n) && n !== 'Other').sort((a, b) => a.localeCompare(b))
  return [...known, ...custom]
}

/** Weekly lifting volume, stacked by muscle group (top 7 by volume in the range, the rest as Other). */
export function buildVolumeByMuscle(lifts: LiftRef[], history: LiftHistoryPoint[], o: MetricOptions): Metric {
  const unit = unitOf(o)
  const ws = weekStartOf(o)
  const muscleOf = new Map(lifts.map((l) => [l.id, l.muscle_group?.trim() || 'Other']))

  // volume[week][group], over the whole history so the 4-week baseline can reach before the range
  const weeks = new Map<string, Map<string, number>>()
  let earliest: string | null = null
  for (const p of latestPerLiftDay(history)) {
    const date = localDateOf(p.recorded_at)
    if (!date || date > o.today) continue
    const v = volumeOf(setsInUnit(p, unit))
    if (!(v > 0)) continue
    earliest = earliestDate([earliest, date])
    const week = startOfWeek(date, ws)
    const group = muscleOf.get(p.lift_id) ?? 'Other'
    const m = weeks.get(week) ?? new Map<string, number>()
    m.set(group, (m.get(group) ?? 0) + v)
    weeks.set(week, m)
  }

  const from = startOfWeek(rangeStart(o.range, o.today, earliest), ws)
  const keys = bucketKeys(from, o.today, 'week', ws)
  const thisWeek = startOfWeek(o.today, ws)

  const groupTotals = new Map<string, number>()
  for (const k of keys) for (const [g, v] of weeks.get(k) ?? []) groupTotals.set(g, (groupTotals.get(g) ?? 0) + v)
  const top = [...groupTotals.entries()]
    .filter(([g]) => g !== 'Other')
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_VOLUME_GROUPS)
    .map(([g]) => g)
  const named = orderGroups(top)
  const hasOther = [...groupTotals.keys()].some((g) => !top.includes(g))
  const note = (date: string) => (isOpenBucket(date, 'week', o.today, ws) ? 'week in progress' : undefined)

  const series: Series[] = [...named, ...(hasOther ? ['Other'] : [])].map((g) => {
    const values = new Map<string, number>()
    for (const k of keys) {
      const wk = weeks.get(k)
      if (!wk) continue
      const v = g === 'Other' ? sum([...wk].filter(([name]) => !top.includes(name)).map(([, x]) => x)) : (wk.get(g) ?? 0)
      if (v > 0) values.set(k, round(v, 0))
    }
    return { id: `volume.${slug(g)}`, label: g, unit, points: fillBuckets(keys, values, note) }
  })

  const weekTotal = (k: string) => sum([...(weeks.get(k) ?? [])].map(([, v]) => v))
  const base = {
    id: 'strength.volume',
    group: 'strength' as const,
    title: 'Weekly volume',
    unit,
    polarity: 'up-good' as const,
    kind: 'stacked-bar' as const,
    bucket: 'week' as const,
    series,
  }

  const trainedWeeks = keys.filter((k) => weekTotal(k) > 0)
  // The headline is the last COMPLETE week: a week in progress would always read as a drop
  const lastFull = [...keys].reverse().find((k) => k < thisWeek)
  if (!trainedWeeks.length || !earliest || lastFull === undefined || lastFull < startOfWeek(earliest, ws)) {
    return { ...base, value: null, delta: null, empty: 'Update your lifts for a full week to see weekly volume' }
  }

  const priorKeys = bucketKeys(startOfWeek(addWeeks(lastFull, -4), ws), addWeeks(lastFull, -1), 'week', ws).filter((k) => k >= startOfWeek(earliest!, ws))
  const baseline = priorKeys.length ? mean(priorKeys.map(weekTotal)) : null
  const total = sum(keys.map(weekTotal))
  const topGroup = [...groupTotals.entries()].sort((a, b) => b[1] - a[1])[0]
  return {
    ...base,
    value: formatValue(weekTotal(lastFull), 0),
    caption: 'last full week',
    delta: buildDelta({ current: weekTotal(lastFull), baseline, baselineLabel: 'vs 4-wk avg', polarity: 'up-good', percent: true, flatBelow: 3 }),
    stats: [
      ['Total volume', `${formatValue(total, 0)} ${unit}`],
      ['Avg per trained week', `${formatValue(total / trainedWeeks.length, 0)} ${unit}`],
      ['Weeks trained', String(trainedWeeks.length)],
      ...(topGroup ? [['Top group', topGroup[0]] as [string, string]] : []),
    ],
  }
}

/** Weeks are 7 calendar days; addDays keeps this right across DST changes. */
const addWeeks = (date: string, n: number): string => addDays(date, n * 7)

// ── PR timeline ──────────────────────────────────────────────────────────────

/** Personal records per week: sessions that set a new 1RM or heaviest set on a lift. */
export function buildPrTimeline(lifts: LiftRef[], history: LiftHistoryPoint[], o: MetricOptions): Metric {
  const unit = unitOf(o)
  const ws = weekStartOf(o)
  const grouped = byLift(history)
  const nameOf = new Map(lifts.map((l) => [l.id, l.exercise_name]))

  // One PR per lift per day, however many kinds it broke
  const prDays = new Map<string, { lift: string; date: string }>()
  let earliest: string | null = null
  for (const [liftId, rows] of grouped) {
    const name = nameOf.get(liftId)
    if (!name) continue
    for (const r of rows) earliest = earliestDate([earliest, localDateOf(r.recorded_at)])
    for (const e of prEvents(name, rows, unit)) {
      if (e.kind === 'volume') continue
      const date = localDateOf(e.recorded_at)
      if (date && date <= o.today) prDays.set(`${liftId}|${date}`, { lift: name, date })
    }
  }

  const from = rangeStart(o.range, o.today, earliest)
  const inRange = (d: string) => d >= from && d <= o.today
  const prs = [...prDays.values()].filter((p) => inRange(p.date)).sort((a, b) => a.date.localeCompare(b.date))
  const keys = bucketKeys(from, o.today, 'week', ws)
  const firstWeek = earliest ? startOfWeek(earliest, ws) : null
  const counts = new Map<string, number>()
  for (const k of keys) if (firstWeek && k >= firstWeek) counts.set(k, 0)
  for (const p of prs) {
    const k = startOfWeek(p.date, ws)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const note = (date: string) => (isOpenBucket(date, 'week', o.today, ws) ? 'week in progress' : undefined)

  const base = {
    id: 'strength.prs',
    group: 'strength' as const,
    title: 'Personal records',
    unit: 'PRs',
    polarity: 'up-good' as const,
    kind: 'bar' as const,
    bucket: 'week' as const,
    series: [{ id: 'prs', label: 'PRs', unit: 'PRs', points: fillBuckets(keys, counts, note) }] as Series[],
  }
  if (!earliest || grouped.size === 0) {
    return { ...base, value: null, delta: null, empty: 'Update a lift to start tracking personal records' }
  }

  // Compare with the window before this one, but only if the user was already lifting then
  const prev = previousWindow(from, o.today)
  const hadHistory = earliest <= prev.to && o.range !== 'all'
  const prevCount = [...prDays.values()].filter((p) => p.date >= prev.from && p.date <= prev.to).length
  const latest = prs[prs.length - 1]
  const perWeek = [...counts.entries()]
  const bestWeek = perWeek.reduce<[string, number] | null>((m, e) => (!m || e[1] > m[1] ? e : m), null)
  const spanLabel = `${spanDays(from, o.today)} days`
  return {
    ...base,
    value: String(prs.length),
    caption: latest ? `latest ${latest.lift} · ${friendlyDateShort(latest.date)}` : 'none in this range yet',
    delta: hadHistory
      ? buildDelta({ current: prs.length, baseline: prevCount, baselineLabel: `vs previous ${spanLabel}`, polarity: 'up-good', flatBelow: 1, decimals: 0 })
      : null,
    stats: [
      ['PRs', String(prs.length)],
      ['Lifts with a PR', String(new Set(prs.map((p) => p.lift)).size)],
      ...(bestWeek && bestWeek[1] > 0 ? [['Best week', String(bestWeek[1])] as [string, string]] : []),
    ],
  }
}
