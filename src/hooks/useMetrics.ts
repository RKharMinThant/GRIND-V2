import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useBodySection } from '../health/useBodySection'
import type { HealthState } from '../health/useHealth'
import { addDays } from '../lib/dates'
import {
  buildAllMetrics,
  MEALS_MAX_DAYS,
  rangeStart,
  type GrindAgeRow,
  type Metric,
  type MetricGroupId,
  type RangeId,
  type WeightRow,
} from '../lib/metrics'
import { fetchGrindAgeHistory, fetchLiftHistory, fetchMealsSince, fetchWeights } from '../lib/metrics/queries'
import type { LiftHistoryPoint } from '../lib/overload'
import type { Targets } from '../lib/nutrition'
import type { WeekStart, WeightUnit } from '../lib/units'
import type { Log, Meal, TrackedLift } from '../types/database'
import { useToday } from './useToday'

export type UseMetricsParams = {
  userId: string | undefined
  range: RangeId
  /** Already loaded in App (useLogs / useTrackedLifts): reused, not re-queried */
  logs: Log[]
  lifts: TrackedLift[]
  health: HealthState
  /** Today's calorie and protein targets (useNutritionTargets().targets) */
  targets: Targets | null
  weeklyGoal: number
  dailyStepGoal: number
  weekStart?: WeekStart
  weightUnit?: WeightUnit
  /** e1RM cards for this many most-recently-trained lifts. Default 4. */
  topLiftCount?: number
  /** Set false until the Trends page is open so nothing is fetched early */
  enabled?: boolean
}

export type UseMetrics = {
  /** Every section, each in display order */
  metrics: Record<MetricGroupId, Metric[]>
  /** Flat list, section order */
  all: Metric[]
  byId: (id: string) => Metric | undefined
  /** Every lift_history row loaded (all lifts, oldest first): the lift detail page builds its own views from it */
  liftHistory: LiftHistoryPoint[]
  /** Meals loaded for the range, for the day lists on the nutrition detail pages */
  meals: Meal[]
  loading: boolean
  error: string | null
  /** Re-reads everything this hook loaded (lift history, meals, weigh-ins, GRIND Age) */
  refresh: () => Promise<void>
}

type Loaded<T> = { userId: string | undefined; from: string | null; rows: T[] }

/**
 * Loads rows from `needFrom` on, and only reloads when a longer window is needed than the one
 * already held (switching 3M -> 4W costs nothing). needFrom null = everything the query allows.
 */
function useWidening<T>(userId: string | undefined, needFrom: string | null, enabled: boolean, load: (userId: string, from: string | null) => Promise<T[]>) {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ticket = useRef(0)

  const covered = loaded && loaded.userId === userId && (loaded.from === null || (needFrom !== null && loaded.from <= needFrom))

  const run = useCallback(
    async (force: boolean) => {
      if (!userId || !enabled) return
      if (!force && covered) return
      const id = ++ticket.current
      setLoading(true)
      setError(null)
      try {
        const rows = await load(userId, needFrom)
        if (id === ticket.current) setLoaded({ userId, from: needFrom, rows })
      } catch (e) {
        if (id === ticket.current) setError(e instanceof Error ? e.message : 'Could not load data')
      }
      if (id === ticket.current) setLoading(false)
    },
    [userId, enabled, covered, needFrom, load],
  )

  useEffect(() => {
    void run(false)
  }, [run])

  const rows = loaded && loaded.userId === userId ? loaded.rows : []
  return { rows, loading: loading || (enabled && Boolean(userId) && !covered && !error), error, reload: () => run(true) }
}

const loadMeals = (userId: string, from: string | null) => fetchMealsSince(userId, from ?? '0001-01-01')
const loadWeights = (userId: string, from: string | null) => fetchWeights(userId, from)

/**
 * Everything the Trends page needs for one range.
 *
 * Reused from App: logs, tracked lifts, Fitbit state (its steps and the three body sections load
 * themselves), targets. Loaded here: lift_history (all-time, newest 5,000 rows, once), meals
 * (from the range start, capped at 730 days), body_measurements (range start minus 35 days for the
 * 4-week comparison, newest 3,000), grind_age_weekly (newest 520 weeks, once).
 */
export function useMetrics(p: UseMetricsParams): UseMetrics {
  const today = useToday()
  const enabled = p.enabled !== false
  const { userId } = p

  const mealsFrom = useMemo(() => {
    const cap = addDays(today, -(MEALS_MAX_DAYS - 1))
    const start = p.range === 'all' ? cap : rangeStart(p.range, today)
    return start < cap ? cap : start
  }, [p.range, today])
  const weightsFrom = useMemo(() => (p.range === 'all' ? null : addDays(rangeStart(p.range, today), -35)), [p.range, today])

  const meals = useWidening<Meal>(userId, mealsFrom, enabled, loadMeals)
  const weights = useWidening<WeightRow>(userId, weightsFrom, enabled, loadWeights)

  // Lift history is read once, then again on refresh() (callers refresh after saving lifts)
  const [history, setHistory] = useState<{ userId: string | undefined; rows: LiftHistoryPoint[] } | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [grind, setGrind] = useState<{ userId: string | undefined; rows: GrindAgeRow[] } | null>(null)
  const [grindError, setGrindError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!userId || !enabled) return
    let cancelled = false
    setHistoryLoading(true)
    setHistoryError(null)
    fetchLiftHistory(userId)
      .then((rows) => !cancelled && setHistory({ userId, rows }))
      .catch((e: unknown) => !cancelled && setHistoryError(e instanceof Error ? e.message : 'Could not load lift history'))
      .finally(() => !cancelled && setHistoryLoading(false))
    return () => {
      cancelled = true
    }
    // Not keyed on p.lifts: callers refresh() once after a save instead of refetching 5,000 rows per lift update
  }, [userId, enabled, nonce])

  useEffect(() => {
    if (!userId || !enabled) return
    let cancelled = false
    setGrindError(null)
    fetchGrindAgeHistory(userId)
      .then((rows) => !cancelled && setGrind({ userId, rows }))
      .catch((e: unknown) => !cancelled && setGrindError(e instanceof Error ? e.message : 'Could not load GRIND Age'))
    return () => {
      cancelled = true
    }
  }, [userId, enabled, nonce])

  // Fitbit sections: each loads itself when connected and is a no-op otherwise
  const activity = useBodySection(p.health, 'activity')
  const heart = useBodySection(p.health, 'heart')
  const sleep = useBodySection(p.health, 'sleep')
  const connected = p.health.isConnected

  const liftHistory = useMemo(() => (history && history.userId === userId ? history.rows : []), [history, userId])

  const metrics = useMemo(
    () =>
      buildAllMetrics(
        {
          logs: p.logs,
          lifts: p.lifts,
          liftHistory,
          meals: meals.rows,
          targets: p.targets,
          weights: weights.rows,
          health: {
            activity: connected ? activity.data : null,
            steps: connected ? p.health.steps : [],
            heart: connected ? heart.data : null,
            sleep: connected ? sleep.data : null,
            readiness: connected ? p.health.readiness : null,
            grindAge: grind && grind.userId === userId ? grind.rows : [],
            stepGoal: p.dailyStepGoal,
          },
        },
        { today, range: p.range, weeklyGoal: p.weeklyGoal, weekStart: p.weekStart, weightUnit: p.weightUnit, topLiftCount: p.topLiftCount },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.logs, p.lifts, liftHistory, meals.rows, p.targets, weights.rows, connected, activity.data, heart.data, sleep.data, p.health.steps, p.health.readiness, grind, p.dailyStepGoal, today, p.range, p.weeklyGoal, p.weekStart, p.weightUnit, p.topLiftCount, userId],
  )

  const all = useMemo(() => Object.values(metrics).flat(), [metrics])
  const byId = useCallback((id: string) => all.find((m) => m.id === id), [all])

  const refresh = useCallback(async () => {
    setNonce((n) => n + 1)
    await Promise.all([meals.reload(), weights.reload()])
  }, [meals, weights])

  return {
    metrics,
    all,
    byId,
    liftHistory,
    meals: meals.rows,
    loading: meals.loading || weights.loading || historyLoading || (connected && (activity.loading || heart.loading || sleep.loading)),
    error: meals.error ?? weights.error ?? historyError ?? grindError ?? null,
    refresh,
  }
}
