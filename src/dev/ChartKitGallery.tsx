// Dev-only: every chart-kit component with realistic fake data. /preview?screen=chart-kit&theme=light|dark
import { useMemo, useState } from 'react'
import { DataCard, MetricChartPanel, RangeControl, TimeChart } from '../components/charts/kit'
import { RANGES, type Metric, type RangeId, type Series } from '../lib/metrics/types'

const DAY = 86_400_000
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
const END = Date.UTC(2026, 10, 30)

/** Deterministic pseudo-random so screenshots are stable */
function rng(seed: number) {
  let s = seed
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296
}

function days(n: number, f: (i: number, r: () => number) => number | null, seed = 7) {
  const r = rng(seed)
  return Array.from({ length: n }, (_, i) => ({ date: iso(END - (n - 1 - i) * DAY), value: f(i, r) }))
}

function weeks(n: number, f: (i: number, r: () => number) => number | null, seed = 3) {
  const r = rng(seed)
  const monday = END - ((new Date(END).getUTCDay() + 6) % 7) * DAY
  return Array.from({ length: n }, (_, i) => ({ date: iso(monday - (n - 1 - i) * 7 * DAY), value: f(i, r) }))
}

const oneRm: Series = (() => {
  const points = weeks(26, (i, r) => (i >= 9 && i <= 11 ? null : Math.round((92 + i * 0.9 + r() * 4) * 2) / 2))
  return {
    id: 'bench-1rm',
    label: 'Bench 1RM',
    unit: 'kg',
    points,
    markers: [points[3], points[14], points[25]].map((p) => ({ date: p.date, value: p.value as number, label: `PR ${p.value} kg` })),
  }
})()

const GROUPS = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core']
const volume: Series[] = GROUPS.map((g, gi) => ({
  id: g.toLowerCase(),
  label: g,
  unit: 'kg',
  points: weeks(16, (i, r) => (i === 6 ? null : Math.round((2200 + gi * 900) * (0.6 + r() * 0.8) * (gi === 2 ? 1.6 : 1)))),
}))

const calories: Series = { id: 'kcal', label: 'Calories', unit: 'kcal', points: days(30, (_, r) => Math.round(2100 + r() * 900)) }
const bodyWeight: Series = { id: 'bw', label: 'Body weight', unit: 'kg', points: days(90, (i, r) => (r() < 0.12 ? null : Math.round((82.4 - i * 0.04 + (r() - 0.5) * 1.2) * 10) / 10)) }
const sparse: Series = { id: 'hr', label: 'Resting HR', unit: 'bpm', points: [{ date: '2026-09-04', value: 58 }, { date: '2026-10-11', value: 56 }, { date: '2026-11-20', value: 57 }] }
const single: Series = { id: 'one', label: 'Weigh-in', unit: 'kg', points: [{ date: '2026-11-28', value: 81.4 }] }
const dense: Series = { id: 'steps', label: 'Steps', unit: 'steps', points: days(500, (_, r) => Math.round(4000 + r() * 9000)) }
const twoSeries: Series[] = [
  { id: 'a', label: 'Squat', unit: 'kg', points: days(28, (i, r) => Math.round((120 + i * 0.6 + r() * 5) * 2) / 2) },
  { id: 'b', label: 'Deadlift', unit: 'kg', points: days(28, (i, r) => Math.round((150 + i * 0.4 + r() * 6) * 2) / 2) },
]
const allNull: Series = { id: 'n', label: 'Nothing', unit: 'kg', points: days(10, () => null) }

const base: Omit<Metric, 'id' | 'title' | 'value' | 'unit' | 'delta' | 'series' | 'kind'> = { group: 'strength', polarity: 'up-good', bucket: 'week' }

const metrics: Metric[] = [
  { ...base, id: 'm1', title: 'Bench 1RM', value: '112.5', unit: 'kg', caption: 'best set 92.5 × 7', kind: 'line', series: [oneRm], delta: { change: 2.5, percent: false, baseline: 'vs last month', tone: 'good' } },
  { ...base, id: 'm2', group: 'health', title: 'Resting HR', value: '58', unit: 'bpm', caption: '7-day average', polarity: 'down-good', kind: 'line', bucket: 'day', series: [{ ...sparse, points: days(14, (i, r) => 54 + Math.round(r() * 6 + i * 0.2)) }], delta: { change: 3, percent: false, baseline: 'vs 4-wk avg', tone: 'bad' } },
  { ...base, id: 'm3', group: 'body', title: 'Body weight', value: '80.2', unit: 'kg', caption: 'steady', polarity: 'neutral', kind: 'line', bucket: 'day', series: [bodyWeight], delta: { change: 0, percent: false, baseline: 'vs last week', tone: 'flat' } },
  { ...base, id: 'm4', group: 'nutrition', title: 'Calories', value: '2,540', unit: 'kcal', caption: 'goal 2,600', kind: 'bar', bucket: 'day', series: [calories], delta: { change: -4, percent: true, baseline: 'vs last week', tone: 'good' } },
  { ...base, id: 'm5', group: 'consistency', title: 'Weekly volume', value: '18,420', unit: 'kg', kind: 'stacked-bar', series: volume, delta: { change: 12, percent: true, baseline: 'vs 4-wk avg', tone: 'good' } },
  { ...base, id: 'm6', title: 'Squat 1RM', value: null, unit: 'kg', kind: 'line', series: [], delta: null, empty: 'Log two sessions of this lift to see a trend' },
]

export function ChartKitGallery() {
  const [range, setRange] = useState<RangeId>('3m')
  const [panelRange, setPanelRange] = useState<RangeId>('6m')

  const panelMetric = useMemo<Metric>(() => {
    const days = RANGES.find((r) => r.id === panelRange)?.days
    const keep = (s: Series): Series => ({
      ...s,
      points: days ? s.points.slice(-Math.ceil(days / 7)) : s.points,
    })
    return {
      ...metrics[0],
      series: metrics[0].series.map(keep),
      stats: [['Best', '115 kg'], ['Sessions', '14'], ['Avg / wk', '1.6'], ['PRs', '3']],
    }
  }, [panelRange])

  const wrap: React.CSSProperties = { display: 'grid', gap: 16, padding: 16, maxWidth: 1080, margin: '0 auto' }
  const h: React.CSSProperties = { fontFamily: 'var(--font-num)', fontSize: 11, letterSpacing: 'var(--ls-label)', textTransform: 'uppercase', color: 'var(--muted)', margin: '8px 0 0' }
  const card: React.CSSProperties = { padding: 14 }

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh', color: 'var(--text)' }}>
      <div style={wrap}>
        <h1 style={{ fontFamily: 'var(--font-display)', margin: 0 }}>Chart kit</h1>
        <RangeControl value={range} onChange={setRange} />

        <p style={h}>Data cards</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10 }}>
          {metrics.map((m) => (
            <DataCard key={m.id} metric={m} onOpen={() => {}} />
          ))}
          <DataCard.Skeleton />
        </div>

        <p style={h}>Line: 1RM with PR markers and a gap</p>
        <div className="card" style={card}>
          <TimeChart title="Bench 1RM" series={[oneRm]} kind="line" bucket="week" />
        </div>

        <p style={h}>Stacked bar: weekly volume by muscle group</p>
        <div className="card" style={card}>
          <TimeChart title="Weekly volume" series={volume} kind="stacked-bar" bucket="week" height={260} />
        </div>

        <p style={h}>Bar with goal reference</p>
        <div className="card" style={card}>
          <TimeChart title="Calories" series={[calories]} kind="bar" bucket="day" reference={{ value: 2600, label: 'Goal 2,600', kind: 'goal' }} />
        </div>

        <p style={h}>Line with average reference, null gaps</p>
        <div className="card" style={card}>
          <TimeChart title="Body weight" series={[bodyWeight]} kind="line" bucket="day" reference={{ value: 80.9, label: 'Avg 80.9', kind: 'average' }} />
        </div>

        <p style={h}>Two lines, direct labels</p>
        <div className="card" style={card}>
          <TimeChart title="Squat and deadlift" series={twoSeries} kind="line" bucket="day" />
        </div>

        <p style={h}>Sparse (3 points), single point, all null, 500 bars</p>
        <div className="card" style={card}>
          <TimeChart title="Resting HR" series={[sparse]} kind="line" bucket="day" height={160} />
        </div>
        <div className="card" style={card}>
          <TimeChart title="One weigh-in" series={[single]} kind="line" bucket="day" height={160} />
        </div>
        <div className="card" style={card}>
          <TimeChart title="Empty" series={[allNull]} kind="line" bucket="day" height={120} />
        </div>
        <div className="card" style={card}>
          <TimeChart title="Steps" series={[dense]} kind="bar" bucket="day" height={160} />
        </div>

        <p style={h}>Metric chart panel</p>
        <MetricChartPanel metric={panelMetric} range={panelRange} onRange={setPanelRange} />
      </div>
    </div>
  )
}
