// Pure builders: app data in, already formatted strings out. No canvas, no DOM.
import type { GrindAgeOk } from '../../health/grindAge'
import { ageGap, gapTone, trendPoints } from '../../health/grindAge'
import { addDays, friendlyDateShort, parseLocalDate, startOfWeek, toLocalDateString } from '../dates'
import { formatDuration, parseDuration } from '../duration'
import { dayTotals } from '../nutrition'
import { volumeOf, type LiftHistoryPoint } from '../overload'
import { bestOneRepMax, convertSets, prEvents, type PrKind, type WeightUnit } from '../strength'
import type { WeekStart } from '../units'
import { formatFocusAreas, isRestLog, type LiftSet, type Log, type Meal } from '../../types/database'
import type { AgeCardData, PrCardData, Stat, WeekCardData, WorkoutCardData, CardOptions } from './types'

const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''))
const int = (n: number) => Math.round(n).toLocaleString('en-US')

/** "Tue, Nov 25": the year only when it is not this year. */
export function cardDate(date: string, today = toLocalDateString()): string {
  const d = parseLocalDate(date)
  const sameYear = date.slice(0, 4) === today.slice(0, 4)
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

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
    dateLabel: cardDate(log.log_date, today),
    duration: log.duration?.trim() || null,
    avgHr: log.avg_hr != null && log.avg_hr > 0 ? String(Math.round(log.avg_hr)) : null,
    calories: log.calories_kcal != null && log.calories_kcal > 0 ? int(log.calories_kcal) : null,
    protein: log.protein_g != null && log.protein_g > 0 ? trim(Number(log.protein_g)) : null,
    creatine: log.creatine_g != null && log.creatine_g > 0 ? trim(Number(log.creatine_g)) : null,
    streak: streakForDay(log.log_date, streak, today),
  }
}

/**
 * The stat grid under a workout's hero (the duration), at most three, most meaningful first.
 * When there is no duration to be the hero, time joins the grid instead.
 */
export function workoutStats(d: WorkoutCardData, o: CardOptions = {}, withTime = false): Stat[] {
  const out: Stat[] = []
  if (withTime && d.duration) out.push({ label: 'Time', value: d.duration })
  if (!o.hideHealth) {
    if (d.avgHr) out.push({ label: 'Avg heart rate', value: d.avgHr, unit: 'bpm' })
    if (d.calories) out.push({ label: 'Calories', value: d.calories, unit: 'kcal' })
  }
  if (d.protein) out.push({ label: 'Protein', value: d.protein, unit: 'g' })
  if (d.creatine) out.push({ label: 'Creatine', value: d.creatine, unit: 'g' })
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
    dateLabel: cardDate(toLocalDateString(new Date(target.p.recorded_at))),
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
  const trained = i.logs.filter((l) => isShareableLog(l) && inWeek(l.log_date))
  const trainedDays = new Set(trained.map((l) => l.log_date))
  const sessions = trainedDays.size
  const today = i.today ?? toLocalDateString()
  const weekDays = Array.from({ length: 7 }, (_, k) => {
    const date = addDays(from, k)
    return { letter: parseLocalDate(date).toLocaleDateString('en-US', { weekday: 'narrow' }), trained: trainedDays.has(date), future: date > today }
  })
  const totalMin = trained.reduce((sum, l) => {
    const t = parseDuration(l.duration)
    return sum + t.hours * 60 + t.minutes
  }, 0)
  const hours = Math.floor(totalMin / 60)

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
    current: inWeek(today),
    streak: inWeek(today) ? Math.max(0, i.streak) : null,
    days: weekDays,
    // formatDuration caps hours at 12, a week can hold more
    time: totalMin > 0 ? (hours > 12 ? `${hours}h${totalMin % 60 ? ` ${totalMin % 60}m` : ''}` : formatDuration(hours, totalMin % 60)) : null,
    volume: volume > 0 ? int(volume) : null,
    volumeUnit: i.unit.toUpperCase(),
    prs: prSets.size,
    protein: days.length ? int(avg((t) => t.protein_g)) : null,
    kcal: days.length ? int(avg((t) => t.kcal)) : null,
  }
}

/** The quiet lines under the week's day strip: training totals, then food averages unless hidden. */
export function weekLines(d: WeekCardData, o: CardOptions = {}): string[] {
  const work = [
    d.volume ? `${d.volume} ${d.volumeUnit.toLowerCase()} lifted` : null,
    d.time,
    d.prs > 0 ? `${d.prs} ${d.prs === 1 ? 'PR' : 'PRs'}` : null,
  ].filter(Boolean)
  const out = work.length ? [work.join(' · ')] : []
  if (!o.hideFood && d.protein && d.kcal) out.push(`${d.kcal} kcal · ${d.protein} g protein a day`)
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
