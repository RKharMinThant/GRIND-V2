import { describe, expect, it } from 'vitest'
import { buildAllMetrics } from './build'
import { groupMetrics, METRIC_GROUPS } from './registry'
import type { Metric } from './types'

const emptyData = {
  logs: [],
  lifts: [],
  liftHistory: [],
  meals: [],
  targets: null,
  weights: [],
  health: { activity: null, steps: [], heart: null, sleep: null, readiness: null, grindAge: [], stepGoal: 10000 },
}
const o = { today: '2026-09-18', range: '3m' as const, weeklyGoal: 4 }

describe('buildAllMetrics', () => {
  it('returns every group with honest empty states for a brand-new user', () => {
    const groups = buildAllMetrics(emptyData, o)
    expect(Object.keys(groups)).toEqual(METRIC_GROUPS.map((g) => g.id))
    const all = Object.values(groups).flat()
    expect(all.length).toBeGreaterThan(15)
    for (const m of all) {
      expect(m.value).toBeNull()
      expect(m.empty).toBeTruthy()
      expect(JSON.stringify(m)).not.toMatch(/NaN|Infinity/)
    }
  })
  it('has unique ids that all appear in the registry', () => {
    const all = Object.values(buildAllMetrics(emptyData, o)).flat()
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length)
    const known = METRIC_GROUPS.flatMap((g) => g.metricIds)
    for (const m of all) expect(known.some((k) => (k.endsWith('*') ? m.id.startsWith(k.slice(0, -1)) : k === m.id))).toBe(true)
  })
})

describe('groupMetrics', () => {
  const mk = (id: string, group: Metric['group']) => ({ id, group }) as Metric
  it('orders by the registry, keeping wildcard members in input order', () => {
    const g = groupMetrics([mk('strength.prs', 'strength'), mk('strength.e1rm.b', 'strength'), mk('strength.volume', 'strength'), mk('strength.e1rm.a', 'strength')])
    expect(g.strength.map((m) => m.id)).toEqual(['strength.e1rm.b', 'strength.e1rm.a', 'strength.volume', 'strength.prs'])
  })
})
