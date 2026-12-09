import type { Metric } from '../../../lib/metrics/types'
import { METRIC_ICONS, MetricRow, type MetricTone } from '../../MetricRow'
import { describeDelta } from './format'
import { MiniSpark, sparkValues } from './MiniSpark'

type Props = {
  metric: Metric
  onOpen?: (metric: Metric) => void
  locale?: string
  className?: string
}

function toneOf(m: Pick<Metric, 'group' | 'id'>): MetricTone {
  if (m.group === 'strength') return 'strength'
  if (m.group === 'nutrition') return 'good'
  if (m.group === 'body') return 'activity'
  if (m.group === 'health') {
    if (m.id.includes('sleep')) return 'sleep'
    if (m.id.includes('steps')) return 'activity'
    return 'heart'
  }
  return 'accent'
}

function iconOf(m: Pick<Metric, 'group' | 'id'>) {
  if (m.group === 'strength') return METRIC_ICONS.dumbbell
  if (m.group === 'nutrition') return METRIC_ICONS.fork
  if (m.group === 'body') return METRIC_ICONS.scale
  if (m.group === 'health') {
    if (m.id.includes('sleep')) return METRIC_ICONS.moon
    if (m.id.includes('steps')) return METRIC_ICONS.steps
    return METRIC_ICONS.heart
  }
  return METRIC_ICONS.calendar
}

/** A Trends metric as a full-width MetricRow: value, one context line and a sparkline */
function DataCardBase({ metric, onOpen, locale, className }: Props) {
  const empty = metric.value == null
  const d = metric.delta ? describeDelta(metric.delta, metric.unit, locale) : null
  const bars = metric.kind === 'bar' || metric.kind === 'stacked-bar' || metric.kind === 'heatmap'

  const deltaText = d ? (d.flat ? `No change ${d.baseline}` : `${d.glyph} ${d.text} ${d.baseline}`) : 'No comparison yet'
  const caption = metric.caption ? (
    <>
      {deltaText}
      <br />
      {metric.caption}
    </>
  ) : (
    deltaText
  )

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
    <MetricRow
      title={metric.title}
      icon={iconOf(metric)}
      tone={toneOf(metric)}
      value={empty ? undefined : metric.value}
      unit={metric.unit || undefined}
      caption={caption}
      empty={metric.empty ?? 'No data yet'}
      visual={empty ? undefined : <MiniSpark values={sparkValues(metric, 10)} bars={bars} />}
      ariaLabel={label}
      onOpen={() => onOpen?.(metric)}
      className={className}
    />
  )
}

function DataCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={`mrow mrow--skeleton${className ? ` ${className}` : ''}`} aria-busy="true" aria-label="Loading">
      <span className="dc-sk dc-sk--title" />
      <span className="dc-sk dc-sk--value" />
      <span className="dc-sk dc-sk--delta" />
    </div>
  )
}

export const DataCard = Object.assign(DataCardBase, { Skeleton: DataCardSkeleton })
