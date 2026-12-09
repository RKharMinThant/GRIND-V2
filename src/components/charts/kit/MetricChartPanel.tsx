import type { Metric, RangeId } from '../../../lib/metrics/types'
import { DeltaLine } from './DeltaLine'
import { describeDelta, formatBucketDate } from './format'
import { RangeControl } from './RangeControl'
import { metricTint } from './palette'
import { TimeChart } from './TimeChart'

type Props = {
  metric: Metric
  range: RangeId
  onRange: (r: RangeId) => void
  ranges?: RangeId[]
  height?: number
  /** Draw the stats grid under the chart (default true); false when the page shows them elsewhere */
  showStats?: boolean
  locale?: string
  className?: string
}

/** Full chart block for a metric's detail page */
export function MetricChartPanel({ metric, range, onRange, ranges, height = 240, showStats = true, locale, className }: Props) {
  const d = metric.delta ? describeDelta(metric.delta, metric.unit, locale) : null
  const kind = metric.kind === 'line' ? 'line' : metric.kind === 'stacked-bar' ? 'stacked-bar' : 'bar'
  const hasData = metric.series.some((s) => s.points.some((p) => p.value != null))
  const dates = metric.series.flatMap((s) => s.points.map((p) => p.date)).sort()
  const span = dates.length ? `${formatBucketDate(dates[0], metric.bucket, locale)} – ${formatBucketDate(dates[dates.length - 1], metric.bucket, locale)}` : ''
  return (
    <div className={`mcp${className ? ` ${className}` : ''}`} style={metricTint(metric)}>
      <RangeControl value={range} onChange={onRange} ranges={ranges} className="segmented--full" />

      <header className="mcp-head" aria-label={metric.title}>
        <div className="mcp-title">{headlineLabel(metric)}</div>
        <div className="mcp-value">
          {metric.value ?? '—'}
          {metric.value != null && metric.unit && <span className="dc-unit">{metric.unit}</span>}
        </div>
        {span && hasData && <div className="mcp-span">{span}</div>}
        {d && <DeltaLine d={d} />}
        {metric.caption && <div className="dc-caption">{metric.caption}</div>}
      </header>

      <section className="card mcp-card" aria-label={`${metric.title} chart`}>
        {hasData ? (
          <TimeChart
            series={metric.series}
            kind={kind}
            bucket={metric.bucket}
            reference={metric.reference}
            polarity={metric.polarity}
            height={height}
            title={metric.title}
            locale={locale}
            showRange={false}
          />
        ) : (
          <div className="tc-empty tc-empty--panel" style={{ height }}>
            {metric.empty ?? 'No data in this range'}
          </div>
        )}
      </section>

      {showStats && metric.stats && metric.stats.length > 0 && (
        <dl className="list-group mcp-stats">
          {metric.stats.map(([k, v]) => (
            <div key={k} className="list-row">
              <dt>{k}</dt>
              <dd className="list-row-value">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

/** Counts and volume are totals; line metrics that track a latest reading say so; the rest are averages */
const TOTALS = new Set(['strength.prs', 'strength.volume', 'consistency.heatmap'])
function headlineLabel(metric: Metric): string {
  if (TOTALS.has(metric.id)) return 'Total'
  if (metric.id.startsWith('strength.e1rm.') || metric.id === 'consistency.streak') return 'Latest'
  return 'Average'
}
