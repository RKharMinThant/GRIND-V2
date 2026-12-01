// One call that turns everything the app has loaded into every metric.

import type { LiftHistoryPoint } from '../overload'
import type { Targets } from '../nutrition'
import type { Log } from '../../types/database'
import { buildBodyMetrics, type WeightRow } from './body'
import { buildConsistencyMetrics } from './consistency'
import { buildHealthMetrics, type HealthInputs } from './health'
import { buildNutritionMetrics, type MealLike } from './nutrition'
import { groupMetrics, type MetricGroupId } from './registry'
import type { MetricOptions } from './range'
import { buildE1rmMetrics, buildPrTimeline, buildVolumeByMuscle, type LiftRef } from './strength'
import type { Metric } from './types'

export type MetricsData = {
  logs: Pick<Log, 'log_date' | 'workout' | 'duration'>[]
  lifts: LiftRef[]
  liftHistory: LiftHistoryPoint[]
  meals: MealLike[]
  targets: Targets | null
  weights: WeightRow[]
  health: HealthInputs
}

export type BuildOptions = MetricOptions & {
  weeklyGoal: number
  /** How many lifts get their own e1RM card (most recently trained first). Default 4. */
  topLiftCount?: number
}

export function buildAllMetrics(d: MetricsData, o: BuildOptions): Record<MetricGroupId, Metric[]> {
  const all: Metric[] = [
    ...buildE1rmMetrics(d.lifts, d.liftHistory, o, o.topLiftCount ?? 4),
    buildVolumeByMuscle(d.lifts, d.liftHistory, o),
    buildPrTimeline(d.lifts, d.liftHistory, o),
    ...buildConsistencyMetrics(d.logs, o),
    ...buildNutritionMetrics(d.meals, d.targets, o),
    ...buildBodyMetrics(d.weights, o),
    ...buildHealthMetrics(d.health, o),
  ]
  return groupMetrics(all)
}
