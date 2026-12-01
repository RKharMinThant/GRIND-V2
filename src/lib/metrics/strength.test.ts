import { describe, expect, it } from 'vitest'
import type { LiftHistoryPoint } from '../overload'
import { buildE1rmMetric, buildE1rmMetrics, buildPrTimeline, buildVolumeByMuscle, liftDayStats, orderGroups, topLifts, type LiftRef } from './strength'

// Zone with daylight saving; Node re-reads TZ when it changes
;(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/New_York'

const TODAY = '2026-09-18' // a Friday; Monday weeks start 09-14
let n = 0
const h = (lift_id: string, recorded_at: string, sets: [number, number][], unit = 'kg'): LiftHistoryPoint => ({
  id: `h${++n}`,
  lift_id,
  recorded_at,
  unit,
  sets_detail: sets.map(([reps, weight]) => ({ reps, weight })),
  volume: sets.reduce((s, [r, w]) => s + r * w, 0),
})
const lift = (id: string, name: string, muscle: string, unit: 'kg' | 'lb' = 'kg'): LiftRef => ({ id, exercise_name: name, muscle_group: muscle, unit })

const bench = lift('bench', 'Bench Press', 'Chest')
const benchHistory = [
  h('bench', '2026-08-20T16:00:00Z', [[5, 100]]), // e1RM 116.5
  h('bench', '2026-09-01T16:00:00Z', [[8, 100]]), // 126.5 (e1RM PR)
  h('bench', '2026-09-10T16:00:00Z', [[5, 105]]), // 122.5
  h('bench', '2026-09-15T16:00:00Z', [[3, 110]]), // 121
]

describe('buildE1rmMetric', () => {
  it('draws daily best e1RM with a marker on the PR day', () => {
    const m = buildE1rmMetric(bench, benchHistory, { today: TODAY, range: '3m' })
    expect(m.id).toBe('strength.e1rm.bench')
    expect(m.group).toBe('strength')
    expect(m.kind).toBe('line')
    expect(m.polarity).toBe('up-good')
    expect(m.series[0].points.map((p) => [p.date, p.value])).toEqual([
      ['2026-08-20', 116.5],
      ['2026-09-01', 126.5],
      ['2026-09-10', 122.5],
      ['2026-09-15', 121],
    ])
    expect(m.series[0].markers).toEqual([{ date: '2026-09-01', value: 126.5, label: 'PR' }])
    expect(m.value).toBe('121')
    expect(m.caption).toBe('best set 100 × 8')
    expect(m.delta).toEqual({ change: 4.5, percent: false, baseline: 'in 3 months', tone: 'good' })
    expect(m.stats).toContainEqual(['Sessions', '4'])
    expect(m.stats).toContainEqual(['Heaviest set', '110 kg × 3'])
  })

  it('judges the change inside the range: a drop from the range start is bad for up-good', () => {
    const m = buildE1rmMetric(bench, benchHistory, { today: TODAY, range: '4w' })
    // 4w starts 08-22, so the first point is 09-01 (126.5)
    expect(m.series[0].points[0].date).toBe('2026-09-01')
    expect(m.delta).toMatchObject({ change: -5.5, tone: 'bad', baseline: 'in 4 weeks' })
  })

  it("'all' starts at the first log", () => {
    const m = buildE1rmMetric(bench, benchHistory, { today: TODAY, range: 'all' })
    expect(m.series[0].points).toHaveLength(4)
    expect(m.delta?.baseline).toBe('over all time')
  })

  it('judges PRs against the whole history, not just the range', () => {
    const m = buildE1rmMetric(bench, benchHistory, { today: '2026-09-25', range: '4w' })
    expect(m.series[0].markers).toEqual([{ date: '2026-09-01', value: 126.5, label: 'PR' }])
    const later = buildE1rmMetric(bench, [...benchHistory, h('bench', '2026-10-20T16:00:00Z', [[1, 130]])], { today: '2026-10-25', range: '4w' })
    // 09-01 is outside the 4 weeks to 10-25; the 10-20 session is the new PR
    expect(later.series[0].markers?.map((x) => x.date)).toEqual(['2026-10-20'])
  })

  it('needs two days: empty with an explanation, no NaN', () => {
    const one = buildE1rmMetric(bench, [benchHistory[0]], { today: TODAY, range: '3m' })
    expect(one.value).toBeNull()
    expect(one.delta).toBeNull()
    expect(one.empty).toMatch(/two different days/)
    const none = buildE1rmMetric(bench, [], { today: TODAY, range: '3m' })
    expect(none.value).toBeNull()
    expect(none.series[0].points).toEqual([])
  })

  it('ignores other lifts and empty sets', () => {
    const rows = [...benchHistory, h('squat', '2026-09-02T16:00:00Z', [[5, 200]]), h('bench', '2026-09-03T16:00:00Z', [])]
    const m = buildE1rmMetric(bench, rows, { today: TODAY, range: '3m' })
    expect(m.series[0].points).toHaveLength(4)
  })

  it('takes the best of several entries on one local day', () => {
    const rows = [h('bench', '2026-09-01T14:00:00Z', [[5, 90]]), h('bench', '2026-09-01T18:00:00Z', [[5, 100]]), h('bench', '2026-09-08T14:00:00Z', [[5, 100]])]
    const m = buildE1rmMetric(bench, rows, { today: TODAY, range: '3m' })
    expect(m.series[0].points.map((p) => p.value)).toEqual([116.5, 116.5])
  })

  it('assigns a late-evening session to the local day, not the UTC day', () => {
    // 02:30Z on 09-02 is 22:30 EDT on 09-01
    const rows = [h('bench', '2026-09-02T02:30:00Z', [[5, 100]]), h('bench', '2026-09-08T14:00:00Z', [[5, 100]])]
    const m = buildE1rmMetric(bench, rows, { today: TODAY, range: '3m' })
    expect(m.series[0].points[0].date).toBe('2026-09-01')
  })

  it('converts lb lifts to the preferred unit', () => {
    const rows = [h('bench', '2026-09-01T16:00:00Z', [[1, 225]], 'lb'), h('bench', '2026-09-08T16:00:00Z', [[1, 230]], 'lb')]
    const kg = buildE1rmMetric(bench, rows, { today: TODAY, range: '3m' })
    expect(kg.unit).toBe('kg')
    expect(kg.series[0].points[0].value).toBeCloseTo(102.1, 1)
    const lb = buildE1rmMetric(bench, rows, { today: TODAY, range: '3m', weightUnit: 'lb' })
    expect(lb.unit).toBe('lb')
    expect(lb.series[0].points[0].value).toBe(225)
  })

  it('mixes units for the same lift correctly', () => {
    const rows = [h('bench', '2026-09-01T16:00:00Z', [[1, 100]], 'kg'), h('bench', '2026-09-08T16:00:00Z', [[1, 225]], 'lb')]
    const m = buildE1rmMetric(bench, rows, { today: TODAY, range: '3m', weightUnit: 'lb' })
    expect(m.series[0].points[0].value).toBeCloseTo(220.5, 0)
    expect(m.series[0].points[1].value).toBe(225)
  })
})

describe('topLifts', () => {
  const squat = lift('squat', 'Squat', 'Legs')
  const dead = lift('dead', 'Deadlift', 'Back')
  const unused = lift('curl', 'Curl', 'Biceps')
  const history = [
    ...benchHistory, // last 09-15
    h('squat', '2026-09-17T15:00:00Z', [[5, 150]]),
    h('dead', '2026-09-17T16:00:00Z', [[5, 180]]),
    h('dead', '2026-09-03T16:00:00Z', [[5, 170]]),
  ]
  it('sorts by recent activity then sessions, skipping untrained lifts', () => {
    expect(topLifts([bench, squat, dead, unused], history).map((l) => l.id)).toEqual(['dead', 'squat', 'bench'])
  })
  it('respects the limit', () => {
    expect(topLifts([bench, squat, dead], history, 2)).toHaveLength(2)
    expect(topLifts([bench, squat, dead], history, 0)).toEqual([])
  })
  it('builds one metric per top lift', () => {
    expect(buildE1rmMetrics([bench, squat, dead], history, { today: TODAY, range: '3m' }, 2).map((m) => m.id)).toEqual(['strength.e1rm.dead', 'strength.e1rm.squat'])
  })
})

describe('liftDayStats', () => {
  it('reports heaviest, volume and best set per day', () => {
    const [d] = liftDayStats(
      [
        h('bench', '2026-09-01T16:00:00Z', [
          [10, 60],
          [5, 100],
        ]),
      ],
      'kg',
    )
    expect(d.heaviest).toBe(100)
    expect(d.volume).toBe(1100)
    expect(d.bestSet).toEqual({ weight: 100, reps: 5 })
  })

  it('does not double-count volume when a lift was saved twice in one day', () => {
    const [d] = liftDayStats(
      [
        h('bench', '2026-09-01T15:00:00Z', [[10, 60]]),
        h('bench', '2026-09-01T16:00:00Z', [
          [10, 60],
          [5, 100],
        ]),
      ],
      'kg',
    )
    expect(d.volume).toBe(1100)
    expect(d.heaviest).toBe(100)
  })
})

const CANON = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Glutes', 'Core', 'Full Body']
const orderOf = (g: string) => (g === 'Other' ? 99 : CANON.indexOf(g))

describe('buildVolumeByMuscle', () => {
  const lifts = CANON.map((g, i) => lift(`l${i}`, `${g} lift`, g))
  // volume 900, 800, ... 100 in the week of 09-07
  const week = CANON.map((_, i) => h(`l${i}`, '2026-09-09T16:00:00Z', [[10, 90 - i * 10]]))
  const prior = [h('l0', '2026-09-01T16:00:00Z', [[10, 300]])] // 3000 in the week of 08-31

  it('keeps the top 7 groups in the app order, folding the rest into Other', () => {
    const m = buildVolumeByMuscle(lifts, [...week, ...prior], { today: TODAY, range: '4w' })
    expect(m.kind).toBe('stacked-bar')
    expect(m.bucket).toBe('week')
    expect(m.series.map((s) => s.label)).toEqual(['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Glutes', 'Other'])
    const other = m.series.find((s) => s.label === 'Other')!
    expect(other.points.find((p) => p.date === '2026-09-07')?.value).toBe(300) // Core 200 + Full Body 100
  })

  it('keeps series order stable when the volumes reorder', () => {
    const flipped = week.map((r, i) => h(r.lift_id, r.recorded_at, [[10, 10 + i * 10]]))
    const m = buildVolumeByMuscle(lifts, flipped, { today: TODAY, range: '4w' })
    const labels = m.series.map((s) => s.label)
    expect(labels).toEqual([...labels].sort((a, b) => orderOf(a) - orderOf(b)))
    expect(labels[labels.length - 1]).toBe('Other')
  })

  it('headlines the last full week against the 4-week average', () => {
    const m = buildVolumeByMuscle(lifts, [...week, ...prior], { today: TODAY, range: '4w' })
    expect(m.value).toBe('4,500')
    expect(m.caption).toBe('last full week')
    // baseline = only the week of 08-31 (3000); 4500 is +50%
    expect(m.delta).toEqual({ change: 50, percent: true, baseline: 'vs 4-wk avg', tone: 'good' })
  })

  it('marks the week in progress and leaves empty weeks null', () => {
    const m = buildVolumeByMuscle(lifts, [...week, ...prior, h('l0', '2026-09-16T16:00:00Z', [[5, 100]])], { today: TODAY, range: '4w' })
    const chest = m.series[0].points
    expect(chest.map((p) => p.date)).toEqual(['2026-08-17', '2026-08-24', '2026-08-31', '2026-09-07', '2026-09-14'])
    expect(chest[0].value).toBeNull()
    expect(chest[4].note).toBe('week in progress')
  })

  it('converts lb volume to kg', () => {
    const rows = [h('l0', '2026-09-09T16:00:00Z', [[10, 100]], 'lb'), h('l0', '2026-09-01T16:00:00Z', [[10, 100]], 'lb')]
    const m = buildVolumeByMuscle(lifts, rows, { today: TODAY, range: '4w' })
    expect(Number(m.value?.replace(',', ''))).toBeCloseTo(100 * 0.45359237 * 10, -1)
    expect(m.unit).toBe('kg')
  })

  it('folds lifts that no longer exist into Other', () => {
    const rows = [h('gone', '2026-09-09T16:00:00Z', [[10, 50]]), h('gone', '2026-09-01T16:00:00Z', [[10, 50]]), week[0]]
    const m = buildVolumeByMuscle(lifts, rows, { today: TODAY, range: '4w' })
    expect(m.series.map((s) => s.label)).toEqual(['Chest', 'Other'])
  })

  it('is empty without a full week of data, and never NaN', () => {
    const none = buildVolumeByMuscle(lifts, [], { today: TODAY, range: '4w' })
    expect(none.value).toBeNull()
    expect(none.empty).toBeTruthy()
    const thisWeekOnly = buildVolumeByMuscle(lifts, [h('l0', '2026-09-16T16:00:00Z', [[5, 100]])], { today: TODAY, range: '4w' })
    expect(thisWeekOnly.value).toBeNull()
    expect(JSON.stringify(thisWeekOnly)).not.toMatch(/NaN|Infinity/)
  })

  it("'all' spans from the first week", () => {
    const m = buildVolumeByMuscle(lifts, [...week, ...prior], { today: TODAY, range: 'all' })
    expect(m.series[0].points[0].date).toBe('2026-08-31')
  })

  it('honours a Sunday week start', () => {
    const m = buildVolumeByMuscle(lifts, [...week, ...prior], { today: TODAY, range: '4w', weekStart: 0 })
    expect(m.series[0].points.every((p) => new Date(`${p.date}T12:00:00`).getDay() === 0)).toBe(true)
  })

  it('orders custom group names after the app groups', () => {
    expect(orderGroups(['Zed', 'Legs', 'Alpha', 'Chest'])).toEqual(['Chest', 'Legs', 'Alpha', 'Zed'])
  })
})

describe('buildPrTimeline', () => {
  it('counts PR days per week, once per lift per day', () => {
    const m = buildPrTimeline([bench], benchHistory, { today: TODAY, range: '3m' })
    // 09-01 (1RM), 09-10 (heaviest 105), 09-15 (heaviest 110)
    expect(m.value).toBe('3')
    const byWeek = Object.fromEntries(m.series[0].points.map((p) => [p.date, p.value]))
    expect(byWeek['2026-08-31']).toBe(1)
    expect(byWeek['2026-09-07']).toBe(1)
    expect(byWeek['2026-09-14']).toBe(1)
    expect(byWeek['2026-08-17']).toBe(0)
    expect(m.caption).toBe('latest Bench Press · Sep 15')
  })

  it('ignores volume-only PRs', () => {
    const rows = [
      h('bench', '2026-09-01T16:00:00Z', [[5, 100]]),
      h('bench', '2026-09-08T16:00:00Z', [
        [5, 100],
        [5, 100],
      ]),
    ]
    expect(buildPrTimeline([bench], rows, { today: TODAY, range: '3m' }).value).toBe('0')
  })

  it('compares with the previous period only if the user was already lifting then', () => {
    const fresh = buildPrTimeline([bench], benchHistory, { today: TODAY, range: '3m' })
    expect(fresh.delta).toBeNull()
    const m = buildPrTimeline([bench], benchHistory, { today: TODAY, range: '4w' })
    expect(m.delta).toMatchObject({ change: 3, tone: 'good', baseline: 'vs previous 28 days' })
  })

  it('weeks before the first lift are null, not zero', () => {
    const m = buildPrTimeline([bench], benchHistory, { today: TODAY, range: '3m' })
    expect(m.series[0].points[0].value).toBeNull()
  })

  it('is empty with no history', () => {
    const m = buildPrTimeline([bench], [], { today: TODAY, range: '3m' })
    expect(m.value).toBeNull()
    expect(m.empty).toBeTruthy()
  })
})
