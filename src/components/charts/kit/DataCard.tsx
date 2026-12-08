import type { Metric } from '../../../lib/metrics/types'
import { DeltaLine } from './DeltaLine'
import { describeDelta } from './format'
import { MiniSpark, sparkValues } from './MiniSpark'
import { groupIconPath, metricTint } from './palette'

type Props = {
  metric: Metric
  onOpen?: (metric: Metric) => void
  locale?: string
  className?: string
}

function DataCardBase({ metric, onOpen, locale, className }: Props) {
  const empty = metric.value == null
  const d = metric.delta ? describeDelta(metric.delta, metric.unit, locale) : null
  const values = sparkValues(metric, 10)
  const bars = metric.kind === 'bar' || metric.kind === 'stacked-bar' || metric.kind === 'heatmap'

  const label = empty
    ? `${metric.title}. ${metric.empty ?? 'No data yet'}`
    : [
        `${metric.title}: ${metric.value}${metric.unit ? ` ${metric.unit}` : ''}`,
        d ? (d.flat ? `no change ${d.baseline}` : `${d.word} ${d.text} ${d.baseline}`) : null,
        metric.caption ?? null,
      ]
        .filter(Boolean)
        .join('. ')

  return (
    <button
      type="button"
      className={`dc${empty ? ' dc--empty' : ''}${className ? ` ${className}` : ''}`}
      aria-label={label}
      style={metricTint(metric)}
      onClick={() => onOpen?.(metric)}
    >
      <span className="dc-head">
        <span className="dc-title">
          <svg viewBox="0 0 24 24" className="dc-icon" aria-hidden>
            <path d={groupIconPath(metric.group)} />
          </svg>
          {metric.title}
        </span>
        <svg viewBox="0 0 8 14" className="dc-chev" aria-hidden>
          <path d="M1 1l6 6-6 6" />
        </svg>
      </span>
      {empty ? (
        <>
          <span className="dc-value dc-value--empty">—</span>
          <span className="dc-empty-text">{metric.empty ?? 'No data yet'}</span>
        </>
      ) : (
        <>
          <span className="dc-value">
            {metric.value}
            {metric.unit && <span className="dc-unit">{metric.unit}</span>}
          </span>
          {d ? (
            <DeltaLine d={d} />
          ) : (
            <span className="dc-delta is-flat">
              <span className="dc-baseline">No comparison yet</span>
            </span>
          )}
          {metric.caption && <span className="dc-caption">{metric.caption}</span>}
        </>
      )}
      <MiniSpark values={empty ? [3, 5, 4, 6, 5, 7, 6, 8] : values} bars={bars} muted={empty} />
    </button>
  )
}

function DataCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={`dc dc--skeleton${className ? ` ${className}` : ''}`} aria-busy="true" aria-label="Loading">
      <span className="dc-sk dc-sk--title" />
      <span className="dc-sk dc-sk--value" />
      <span className="dc-sk dc-sk--delta" />
      <span className="dc-sk dc-sk--spark" />
    </div>
  )
}

export const DataCard = Object.assign(DataCardBase, { Skeleton: DataCardSkeleton })
