// Today's call: one plain verdict ("Train hard", "Go easy", ...) with the numbers behind it.
// Pure and deterministic. Same inputs, same answer, and every answer carries its reason.
//
// Rules, evaluated in this order. The first one that matches wins.
//   1. Done      Any log dated today (workout or rest day).                       -> done
//   2. Recovery  Readiness < 25                                                   -> rest
//                Readiness < 40, or sleep < 5 h                                   -> go-easy
//   3. Load      Training load status is 'ramping' (ratio > RAMPING_ABOVE)        -> go-easy
//   4. Streak    3 or more training days in a row ending yesterday                -> go-easy
//      (No logs at all, a new user: skip 4-6 and answer 'train' with a welcome line.)
//   5. Week      remaining = goal - logged days this week (rest days count, as
//                everywhere else in the app); daysLeft = days left incl. today.
//                remaining >= daysLeft (and > 0)                                  -> train-hard
//                remaining <= 0 (goal hit): readiness < 60 or sleep < 6 h         -> rest
//                                           otherwise                             -> go-easy
//   6. Gap       2 or more days since the last training session                   -> train-hard
//   7. Default                                                                    -> train
// Missing data never counts against you: a null readiness, sleep or load simply skips its check.
// Factor chips list only values that exist.

import type { LoadSummary } from './trainingLoad'
import { RAMPING_ABOVE } from './trainingLoad'
import { addDays, parseLocalDate, weekSessionCount } from './dates'
import { suggestSplits, patternsEqual } from './patterns'
import type { WeekStart } from './units'
import { isRestLog, parseFocusAreas, type Log } from '../types/database'

export type VerdictKind = 'train-hard' | 'train' | 'go-easy' | 'rest' | 'done'
export type FactorTone = 'good' | 'warn' | 'bad' | 'neutral'
export type VerdictFactor = { label: string; value: string; tone: FactorTone }
export type Verdict = { kind: VerdictKind; title: string; reason: string; factors: VerdictFactor[] }

export type VerdictInput = {
  today: string
  logs: Log[]
  weeklyGoal: number
  weekStart: WeekStart
  /** 0-100, null when Fitbit is not connected or has no score yet */
  readiness?: number | null
  /** Last night's resting HR minus its baseline, in bpm; positive means higher than usual */
  restingHrDelta?: number | null
  sleepHours?: number | null
  load?: LoadSummary | null
}

export const TITLES: Record<VerdictKind, string> = {
  'train-hard': 'Train hard',
  train: 'Train',
  'go-easy': 'Go easy',
  rest: 'Rest day',
  done: 'Done for today',
}

export const READINESS_REST_BELOW = 25
export const READINESS_EASY_BELOW = 40
export const SLEEP_EASY_BELOW = 5
export const STREAK_EASY_AT = 3
export const GAP_HARD_AT = 2
/** After the weekly goal is hit, low recovery means a full rest day rather than a light one */
export const GOAL_HIT_REST_READINESS = 60
export const GOAL_HIT_REST_SLEEP = 6

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Days left in the week including today. */
export function daysLeftInWeek(today: string, weekStart: WeekStart): number {
  const dow = parseLocalDate(today).getDay()
  return 7 - ((dow - weekStart + 7) % 7)
}

function trainingDates(logs: Log[]): Set<string> {
  const set = new Set<string>()
  for (const l of logs) if (!isRestLog(l.workout)) set.add(l.log_date)
  return set
}

/** Consecutive days with a workout, counting back from `from` (inclusive). */
export function trainingRunEndingAt(logs: Log[], from: string): number {
  const days = trainingDates(logs)
  let n = 0
  while (days.has(addDays(from, -n))) n += 1
  return n
}

/** Whole days since the last workout before `today`, or null when there is none. */
export function daysSinceLastSession(logs: Log[], today: string): number | null {
  let last: string | null = null
  for (const d of trainingDates(logs)) if (d < today && (last === null || d > last)) last = d
  if (!last) return null
  const ms = parseLocalDate(today).getTime() - parseLocalDate(last).getTime()
  return Math.round(ms / 86_400_000)
}

function describeToday(logs: Log[], today: string): string {
  const todays = logs.filter((l) => l.log_date === today)
  const work = todays.filter((l) => !isRestLog(l.workout))
  if (!work.length) return 'You logged a rest day. Recovery counts.'
  const names = [...new Set(work.map((l) => l.workout.trim()).filter(Boolean))]
  const first = names.slice(0, 2).join(' and ')
  return `You logged ${first || 'a workout'} today.`
}

function buildFactors(input: VerdictInput, weekCount: number, goal: number): VerdictFactor[] {
  const out: VerdictFactor[] = []
  const { readiness, sleepHours, load, restingHrDelta } = input
  if (readiness != null) {
    out.push({
      label: 'Readiness',
      value: String(Math.round(readiness)),
      tone: readiness < READINESS_EASY_BELOW ? 'bad' : readiness < 60 ? 'warn' : 'good',
    })
  }
  if (sleepHours != null) {
    out.push({
      label: 'Sleep',
      value: `${(Math.round(sleepHours * 10) / 10).toFixed(1)}h`,
      tone: sleepHours < SLEEP_EASY_BELOW ? 'bad' : sleepHours < 6.5 ? 'warn' : 'good',
    })
  }
  if (load && load.ratio != null) {
    out.push({
      label: 'Load',
      value: `${(Math.round(load.ratio * 10) / 10).toFixed(1)}×`,
      tone: load.status === 'ramping' ? 'warn' : load.status === 'steady' ? 'good' : 'neutral',
    })
  }
  out.push({ label: 'Week', value: `${weekCount}/${goal}`, tone: weekCount >= goal ? 'good' : 'neutral' })
  if (restingHrDelta != null) {
    const d = Math.round(restingHrDelta)
    out.push({
      label: 'Resting HR',
      value: d === 0 ? 'usual' : `${d > 0 ? '+' : '−'}${Math.abs(d)} bpm`,
      tone: d >= 5 ? 'bad' : d >= 3 ? 'warn' : 'neutral',
    })
  }
  return out.slice(0, 4)
}

export function computeVerdict(input: VerdictInput): Verdict {
  const { today, logs, weekStart } = input
  const goal = Math.max(1, input.weeklyGoal)
  const logDates = logs.map((l) => l.log_date)
  const weekCount = weekSessionCount(logDates, today, weekStart)
  const factors = buildFactors(input, weekCount, goal)
  const make = (kind: VerdictKind, reason: string): Verdict => ({ kind, title: TITLES[kind], reason, factors })

  // 1. Done
  if (logs.some((l) => l.log_date === today)) return make('done', describeToday(logs, today))

  // 2. Recovery
  const { readiness, sleepHours, load } = input
  if (readiness != null && readiness < READINESS_REST_BELOW) {
    return make('rest', `Readiness is ${Math.round(readiness)}, well below normal. Today is for recovery.`)
  }
  if (readiness != null && readiness < READINESS_EASY_BELOW) {
    return make('go-easy', `Readiness is ${Math.round(readiness)}. Keep it light and stop short of failure.`)
  }
  if (sleepHours != null && sleepHours < SLEEP_EASY_BELOW) {
    const h = (Math.round(sleepHours * 10) / 10).toFixed(1)
    return make('go-easy', `You slept ${h} hours. Keep it light and stop short of failure.`)
  }

  // 3. Load
  if (load && load.status === 'ramping' && load.ratio != null && load.ratio > RAMPING_ABOVE) {
    return make('go-easy', `Load is ${(Math.round(load.ratio * 10) / 10).toFixed(1)}× your 4-week average. Ease in to avoid overreaching.`)
  }

  // 4. Streak of training days ending yesterday
  const run = trainingRunEndingAt(logs, addDays(today, -1))
  if (run >= STREAK_EASY_AT) {
    return make('go-easy', `You have trained ${run} days in a row. A lighter day keeps the week sustainable.`)
  }

  // New user: no history to judge a week or a gap against
  if (!logs.length) return make('train', 'Welcome. Log your first session and GRIND will start calling the shots.')

  // 5. Weekly goal
  const remaining = goal - weekCount
  const daysLeft = daysLeftInWeek(today, weekStart)
  if (remaining <= 0) {
    const lowRecovery =
      (readiness != null && readiness < GOAL_HIT_REST_READINESS) || (sleepHours != null && sleepHours < GOAL_HIT_REST_SLEEP)
    return lowRecovery
      ? make('rest', `Weekly goal hit (${weekCount} of ${goal}) and recovery is a bit low. Take the day off.`)
      : make('go-easy', `Weekly goal hit (${weekCount} of ${goal}). Anything extra is a bonus, so keep it light.`)
  }
  if (remaining > daysLeft) {
    return make('train-hard', `Goal is out of reach this week. ${plural(daysLeft, 'day')} left, make them count.`)
  }
  if (remaining === daysLeft) {
    return make('train-hard', `You need ${plural(remaining, 'more session')} in ${plural(daysLeft, 'day')} to hit your goal.`)
  }

  // 6. Gap since the last session
  const gap = daysSinceLastSession(logs, today)
  if (gap != null && gap >= GAP_HARD_AT) {
    return make('train-hard', `It has been ${gap} days since your last session. You are rested and ready.`)
  }

  // 7. Default
  return make('train', `${weekCount} of ${goal} sessions this week. A normal session fits today.`)
}

export type NextWorkout = { label: string; focuses: string[]; type: string | null }

/**
 * The split you do most often that you have gone longest without. Needs a pattern done at least
 * twice, so one-off sessions never become "next up". Null when there is no usual rotation.
 */
export function nextWorkout(logs: Log[]): NextWorkout | null {
  const usual = suggestSplits(logs, 12).filter((p) => p.source === 'you' && !p.rest && (p.count ?? 0) >= 2)
  if (!usual.length) return null
  let best: { p: (typeof usual)[number]; last: string; name: string } | null = null
  for (const p of usual) {
    let last = ''
    let name = ''
    for (const l of logs) {
      if (isRestLog(l.workout)) continue
      if (!patternsEqual(parseFocusAreas(l.focus_areas), p.focuses)) continue
      if (l.log_date > last) {
        last = l.log_date
        name = l.workout.trim()
      }
    }
    if (!last) continue
    if (!best || last < best.last || (last === best.last && (p.count ?? 0) > (best.p.count ?? 0))) best = { p, last, name }
  }
  if (!best) return null
  return { label: best.name || best.p.label, focuses: best.p.focuses, type: best.p.type ?? null }
}
