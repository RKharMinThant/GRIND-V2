import type { Metric } from '../../../lib/metrics/types'
import { isolatedPoints, runPaths, segmentRuns, type XY } from './helpers'
import { toDay } from './format'

/** Values for the card sparkline: last `count` buckets (stacked series are summed) */
export function sparkValues(metric: Pick<Metric, 'series' | 'kind'>, count = 12): (number | null)[] {
  const { series, kind } = metric
  if (!series.length) return []
  if (kind === 'stacked-bar' && series.length > 1) {
    const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort()
    const maps = series.map((s) => new Map(s.points.map((p) => [p.date, p.value] as const)))
    return dates.slice(-count).map((d) => {
      const vs = maps.map((m) => m.get(d) ?? null)
      return vs.every((v) => v == null) ? null : vs.reduce<number>((a, v) => a + (v ?? 0), 0)
    })
  }
  return [...series[0].points].sort((a, b) => toDay(a.date) - toDay(b.date)).slice(-count).map((p) => p.value)
}

type Props = { values: (number | null)[]; bars?: boolean; muted?: boolean; height?: number }

const W = 100
const H = 32

/** Tiny stretchy chart for cards: square-ended bars or a 2px line with a ringed end dot */
export function MiniSpark({ values, bars = false, muted = false, height = 36 }: Props) {
  const nums = values.filter((v): v is number => v != null)
  const lo = bars ? 0 : Math.min(...nums)
  const hi = Math.max(...nums, lo + 1e-9)
  const span = hi - lo || 1
  const n = values.length
  const y = (v: number) => H - 3 - ((v - lo) / span) * (H - 6)
  const last = (() => {
    for (let i = n - 1; i >= 0; i--) if (values[i] != null) return i
    return -1
  })()

  let body: React.ReactNode = null
  if (bars) {
    const slot = W / Math.max(n, 1)
    const bw = Math.max(1, slot - 1.5)
    body = values.map((v, i) =>
      v == null || v <= 0 ? null : (
        <rect key={i} x={i * slot + (slot - bw) / 2} y={y(v)} width={bw} height={H - y(v)} className={i === last ? 'ms-bar ms-bar--last' : 'ms-bar'} />
      ),
    )
  } else {
    const xAt = (i: number) => (n <= 1 ? W / 2 : 2 + (i / (n - 1)) * (W - 4))
    const runs = segmentRuns(values.map<XY | null>((v, i) => (v == null ? null : { x: xAt(i), y: y(v) })))
    body = (
      <>
        {runPaths(runs).map((d, i) => (
          <path key={i} d={d} className="ms-line" vectorEffect="non-scaling-stroke" />
        ))}
        {isolatedPoints(runs).map((p, i) => (
          <rect key={`d${i}`} x={p.x - 1.2} y={p.y - 1.2} width={2.4} height={2.4} className="ms-line-dot" />
        ))}
      </>
    )
  }

  const dotLeft = !bars && last >= 0 ? (n <= 1 ? 50 : 2 + (last / (n - 1)) * (W - 4)) : 0
  return (
    <div className={`ms${muted ? ' ms--muted' : ''}`} style={{ height }} aria-hidden>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {body}
      </svg>
      {!bars && last >= 0 && nums.length > 0 && <span className="ms-dot" style={{ left: `${dotLeft}%`, top: `${(y(values[last] as number) / H) * 100}%` }} />}
    </div>
  )
}
