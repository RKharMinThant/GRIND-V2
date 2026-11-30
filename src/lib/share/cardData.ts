// Pure builders: app data in, already formatted strings out. No canvas, no DOM.
import type { GrindAgeOk } from '../../health/grindAge'
import { ageGap, gapTone, trendPoints } from '../../health/grindAge'
import { addDays, friendlyDate, friendlyDateShort, startOfWeek, toLocalDateString } from '../dates'
import { dayTotals } from '../nutrition'
import { volumeOf, type LiftHistoryPoint } from '../overload'
import { bestOneRepMax, convertSets, prEvents, type PrKind, type WeightUnit } from '../strength'
import type { WeekStart } from '../units'
import { formatFocusAreas, isRestLog, type LiftSet, type Log, type Meal } from '../../types/database'
import type { AgeCardData, PrCardData, Stat, WeekCardData, WorkoutCardData, CardOptions } from './types'

const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''))
const int = (n: number) => Math.round(n).toLocaleString('en-US')

/** A rest day has nothing to show off. */
export function isShareableLog(log: Log): boolean {
  return !isRestLog(log.workout)
}

/** The current streak belongs to today: show it only on a session from today. */
export function streakForDay(logDate: string, streak: number, today = toLocalDateString()): number {
  return logDate === today ? Math.max(0, streak) : 0
}

export function buildWorkoutCard(log: Log, streak: number, today = toLocalDateString()): WorkoutCardData | null {
  if (!isShareableLog(log)) return null
  const focus = formatFocusAreas(log.focus_areas)
  const subtitle = [focus, log.workout_type].filter(Boolean).join(' · ')
  return {
    kind: 'workout',
    title: log.workout.trim() || 'Workout',
    subtitle: subtitle || null,
    dateLabel: friendlyDate(log.log_date),
    duration: log.duration?.trim() || null,
    avgHr: log.avg_hr != null && log.avg_hr > 0 ? String(Math.round(log.avg_hr)) : null,
    calories: log.calories_kcal != null && log.calories_kcal > 0 ? int(log.calories_kcal) : null,
    protein: log.protein_g != null && log.protein_g > 0 ? trim(Number(log.protein_g)) : null,
    creatine: log.creatine_g != null && log.creatine_g > 0 ? trim(Number(log.creatine_g)) : null,
    streak: streakForDay(log.log_date, streak, today),
  }
}

/** The stats row of a workout card, at most three, most meaningful first. */
export function workoutStats(d: WorkoutCardData, o: CardOptions = {}): Stat[] {
  const out: Stat[] = []
  if (d.duration) out.push({ label: 'Time', value: d.duration.toUpperCase() })
  if (!o.hideHealth) {
    if (d.avgHr) out.push({ label: 'Avg HR', value: d.avgHr, unit: 'BPM', tone: 'heart' })
    if (d.calories) out.push({ label: 'Calories', value: d.calories, unit: 'KCAL', tone: 'strength' })
  }
  if (d.protein) out.push({ label: 'Protein', value: d.protein, unit: 'G' })
  if (d.creatine) out.push({ label: 'Creatine', value: d.creatine, unit: 'G' })
  return out.slice(0, 3)
}

function toPoints(history: LiftHistoryPoint[], unit: WeightUnit) {
  return [...history]
    .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at))
    .map((p) => ({ p, sets: convertSets(p.sets_detail, p.unit === 'lb' ? 'lb' : 'kg', unit) }))
}

function topSet(sets: LiftSet[]): LiftSet {
  return sets.reduce((best, s) => (s.weight > best.weight || (s.weight === best.weight && s.reps > best.reps) ? s : best), {
    reps: 0,
    weight: 0,
  })
}

/** Index of the celebrated point: the one with targetId, else (missing or unknown id) the newest. */
export function prTargetIndex(ids: string[], targetId?: string): number {
  const i = targetId ? ids.indexOf(targetId) : -1
  return i >= 0 ? i : ids.length - 1
}

/** A lift's own unit (what the progress sheet and PR detection use), else the profile unit. */
export function liftUnit(unit: string | null | undefined, fallback: WeightUnit): WeightUnit {
  return unit === 'lb' ? 'lb' : unit === 'kg' ? 'kg' : fallback
}

export type PrCardInput = {
  liftName: string
  history: LiftHistoryPoint[]
  unit: WeightUnit
  /** History point to celebrate; the newest when omitted */
  targetId?: string
  /** Which kind of record was just set, to word the chip when the top weight did not move */
  kind?: PrKind
}

export function buildPrCard({ liftName, history, unit, targetId, kind }: PrCardInput): PrCardData | null {
  const pts = toPoints(history, unit)
  if (pts.length === 0) return null
  const idx = prTargetIndex(pts.map((x) => x.p.id), targetId)
  const target = pts[idx]
  const top = topSet(target.sets)
  if (top.weight <= 0) return null
  const prior = pts.slice(0, idx)
  const u = unit.toUpperCase()
  let chip: string
  if (prior.length === 0) {
    chip = 'First record'
  } else {
    const prevHeaviest = Math.max(0, ...prior.map((x) => topSet(x.sets).weight))
    const prev1rm = Math.max(0, ...prior.map((x) => bestOneRepMax(x.sets)))
    const prevVol = Math.max(0, ...prior.map((x) => volumeOf(x.sets)))
    const dW = Math.round((top.weight - prevHeaviest) * 10) / 10
    const d1 = Math.round((bestOneRepMax(target.sets) - prev1rm) * 10) / 10
    const dV = Math.round(volumeOf(target.sets) - prevVol)
    if (kind === 'oneRepMax' && d1 > 0 && dW <= 0) chip = `+${trim(d1)} ${unit} est. 1RM`
    else if (kind === 'volume' && dV > 0 && dW <= 0) chip = `+${int(dV)} ${unit} volume`
    else if (dW > 0) chip = `+${trim(dW)} ${unit} vs previous best`
    else if (d1 > 0) chip = `+${trim(d1)} ${unit} est. 1RM`
    else if (dV > 0) chip = `+${int(dV)} ${unit} volume`
    else chip = 'Personal best'
  }
  return {
    kind: 'pr',
    liftName: liftName.trim(),
    weight: trim(top.weight),
    unit: u,
    reps: String(top.reps),
    chip,
    dateLabel: friendlyDate(toLocalDateString(new Date(target.p.recorded_at))),
  }
}

export type WeekCardInput = {
  logs: Log[]
  /** Any date inside the week */
  date: string
  weekStart: WeekStart
  weeklyGoal: number
  streak: number
  history: LiftHistoryPoint[]
  unit: WeightUnit
  /** Meals eaten in the week, or null when they could not be read */
  meals: Meal[] | null
  /** Local date treated as today; the streak is shown only for the current week */
  today?: string
}

export function weekRange(date: string, weekStart: WeekStart): { from: string; to: string } {
  const from = startOfWeek(date, weekStart)
  return { from, to: addDays(from, 6) }
}

export function buildWeekCard(i: WeekCardInput): WeekCardData {
  const { from, to } = weekRange(i.date, i.weekStart)
  const inWeek = (d: string) => d >= from && d <= to
  const sessions = new Set(i.logs.filter((l) => isShareableLog(l) && inWeek(l.log_date)).map((l) => l.log_date)).size

  const week = i.history.filter((p) => inWeek(toLocalDateString(new Date(p.recorded_at))))
  const volume = toPoints(week, i.unit).reduce((sum, x) => sum + volumeOf(x.sets), 0)

  const byLift = new Map<string, LiftHistoryPoint[]>()
  for (const p of i.history) byLift.set(p.lift_id, [...(byLift.get(p.lift_id) ?? []), p])
  const prSets = new Set<string>()
  for (const [id, pts] of byLift) {
    for (const e of prEvents(id, pts, i.unit)) {
      if (inWeek(toLocalDateString(new Date(e.recorded_at)))) prSets.add(`${id}|${e.recorded_at}`)
    }
  }

  const perDay = new Map<string, Meal[]>()
  for (const m of i.meals ?? []) if (inWeek(m.eaten_on)) perDay.set(m.eaten_on, [...(perDay.get(m.eaten_on) ?? []), m])
  const days = [...perDay.values()]
    .map((ms) => dayTotals(ms.flatMap((m) => m.items)))
    .filter((t) => t.kcal > 0 || t.protein_g > 0)

  const avg = (pick: (t: (typeof days)[number]) => number) => days.reduce((s, t) => s + pick(t), 0) / days.length
  return {
    kind: 'week',
    sessions,
    goal: Math.max(1, i.weeklyGoal),
    rangeLabel: `${friendlyDateShort(from)} – ${friendlyDateShort(to)}`,
    streak: inWeek(i.today ?? toLocalDateString()) ? Math.max(0, i.streak) : null,
    volume: volume > 0 ? int(volume) : null,
    volumeUnit: i.unit.toUpperCase(),
    prs: prSets.size,
    protein: days.length ? int(avg((t) => t.protein_g)) : null,
    kcal: days.length ? int(avg((t) => t.kcal)) : null,
  }
}

/** Stats under the weekly ring. */
export function weekStats(d: WeekCardData, o: CardOptions = {}): Stat[] {
  const out: Stat[] = []
  if (d.streak != null) out.push({ label: 'Streak', value: String(d.streak), unit: d.streak === 1 ? 'DAY' : 'DAYS' })
  out.push(
    { label: 'Volume', value: d.volume ?? '—', unit: d.volume ? d.volumeUnit : undefined, tone: 'strength' },
    { label: 'PRs', value: String(d.prs) },
  )
  if (!o.hideFood && d.protein && d.kcal) {
    out.push({ label: 'Avg protein', value: d.protein, unit: 'G' }, { label: 'Avg calories', value: d.kcal, unit: 'KCAL', tone: 'activity' })
  }
  return out
}

export function buildAgeCard(data: GrindAgeOk): AgeCardData {
  const { result } = data
  const gap = ageGap(result)
  const n = Math.abs(gap).toFixed(1)
  const direction = Math.abs(gap) < 0.05 ? 'same' : gap < 0 ? 'younger' : 'older'
  return {
    kind: 'age',
    grindAge: result.grindAge.toFixed(1),
    realAge: result.chronologicalAge.toFixed(1),
    gap: n,
    direction,
    tone: gapTone(gap),
    gapLabel: direction === 'same' ? 'Same as real age' : `${n} ${n === '1.0' ? 'year' : 'years'} ${direction}`,
    history: trendPoints(data).map((p) => p.grindAge),
    dateLabel: `Week of ${friendlyDateShort(data.weekStart)}`,
  }
}
