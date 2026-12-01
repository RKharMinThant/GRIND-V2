import type { Metric, RangeId } from '../../../lib/metrics/types'
import { DeltaLine } from './DeltaLine'
import { describeDelta } from './format'
import { RangeControl } from './RangeControl'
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
  return (
    <section className={`card mcp${className ? ` ${className}` : ''}`} aria-label={metric.title}>
      <header className="mcp-head">
        <div className="mcp-title">{metric.title}</div>
        <div className="mcp-value">
          {metric.value ?? '—'}
          {metric.value != null && metric.unit && <span className="dc-unit">{metric.unit}</span>}
        </div>
        {d && <DeltaLine d={d} />}
        {metric.caption && <div className="dc-caption">{metric.caption}</div>}
      </header>

      <RangeControl value={range} onChange={onRange} ranges={ranges} className="segmented--full" />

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
        />
      ) : (
        <div className="tc-empty tc-empty--panel" style={{ height }}>
          {metric.empty ?? 'No data in this range'}
        </div>
      )}

      {showStats && metric.stats && metric.stats.length > 0 && (
        <dl className="mcp-stats">
          {metric.stats.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
