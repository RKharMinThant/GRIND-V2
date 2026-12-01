// Which metric ids belong to which Trends section, in display order. An id ending in `*` is a
// prefix (one e1RM card per lift: strength.e1rm.<liftId>).

import type { Metric } from './types'

export type MetricGroupId = Metric['group']

export type MetricGroupDef = { id: MetricGroupId; title: string; metricIds: string[] }

export const METRIC_GROUPS: MetricGroupDef[] = [
  { id: 'strength', title: 'Strength', metricIds: ['strength.e1rm.*', 'strength.volume', 'strength.prs'] },
  { id: 'consistency', title: 'Consistency', metricIds: ['consistency.sessions', 'consistency.streak', 'consistency.heatmap', 'consistency.duration'] },
  { id: 'nutrition', title: 'Nutrition', metricIds: ['nutrition.calories', 'nutrition.protein', 'nutrition.macros', 'nutrition.weekly-avg'] },
  { id: 'body', title: 'Body', metricIds: ['body.weight'] },
  {
    id: 'health',
    title: 'Health',
    metricIds: ['health.readiness', 'health.resting-hr', 'health.hrv', 'health.sleep', 'health.steps', 'health.grind-age'],
  },
]

export const METRIC_GROUP_IDS: MetricGroupId[] = METRIC_GROUPS.map((g) => g.id)

const matches = (pattern: string, id: string) => (pattern.endsWith('*') ? id.startsWith(pattern.slice(0, -1)) : pattern === id)

/** Position of an id in its group's order; unknown ids sort last. Ids matching one wildcard keep their input order. */
function rank(group: MetricGroupDef, id: string): number {
  const i = group.metricIds.findIndex((p) => matches(p, id))
  return i === -1 ? group.metricIds.length : i
}

/** Metrics split by section, each section in registry order (stable within a wildcard). */
export function groupMetrics(metrics: Metric[]): Record<MetricGroupId, Metric[]> {
  const out = { strength: [], consistency: [], nutrition: [], body: [], health: [] } as Record<MetricGroupId, Metric[]>
  for (const def of METRIC_GROUPS) {
    out[def.id] = metrics.filter((m) => m.group === def.id).sort((a, b) => rank(def, a.id) - rank(def, b.id))
  }
  return out
}
