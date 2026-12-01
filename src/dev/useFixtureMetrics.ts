// Dev-only: the same metrics the Trends page gets in the app, built from the preview fixtures.
import { useMemo } from 'react'
import { useBodySection } from '../health/useBodySection'
import type { HealthState } from '../health/useHealth'
import type { UseMetrics } from '../hooks/useMetrics'
import { useToday } from '../hooks/useToday'
import { buildAllMetrics, type RangeId } from '../lib/metrics'
import * as fx from './fixtures'

/** `loading` shows the skeleton state: no lift history, meals or weigh-ins yet */
export function useFixtureMetrics(range: RangeId, health: HealthState, loading = false): UseMetrics {
  const today = useToday()
  const activity = useBodySection(health, 'activity')
  const heart = useBodySection(health, 'heart')
  const sleep = useBodySection(health, 'sleep')
  const connected = health.isConnected

  const metrics = useMemo(
    () =>
      buildAllMetrics(
        {
          logs: fx.logs,
          lifts: fx.lifts,
          liftHistory: loading ? [] : fx.liftHistory,
          meals: loading ? [] : fx.metricMeals,
          targets: fx.foodTargets,
          weights: loading ? [] : fx.weights,
          health: {
            activity: connected ? activity.data : null,
            steps: connected ? health.steps : [],
            heart: connected ? heart.data : null,
            sleep: connected ? sleep.data : null,
            readiness: connected ? health.readiness : null,
            grindAge: fx.grindAgeRows,
            stepGoal: fx.profile.dailyStepGoal,
          },
        },
        { today, range, weeklyGoal: fx.profile.weeklyGoal, weekStart: fx.profile.weekStart, weightUnit: fx.profile.weightUnit },
      ),
    [loading, connected, activity.data, heart.data, sleep.data, health.steps, health.readiness, today, range],
  )
  const all = useMemo(() => Object.values(metrics).flat(), [metrics])

  return {
    metrics,
    all,
    byId: (id) => all.find((m) => m.id === id),
    liftHistory: loading ? [] : fx.liftHistory,
    meals: loading ? [] : fx.metricMeals,
    loading,
    error: null,
    refresh: async () => {},
  }
}
