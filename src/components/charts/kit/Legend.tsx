import type { Series } from '../../../lib/metrics/types'
import { seriesColor } from './palette'

/** Swatch + label in text tokens (never series colour). Renders nothing for a single series. */
export function Legend({ series, kind }: { series: Series[]; kind: 'line' | 'bar' | 'stacked-bar' }) {
  if (series.length < 2) return null
  return (
    <ul className="tc-legend">
      {series.map((s, i) => (
        <li key={s.id}>
          <i className={`tc-sw${kind === 'line' ? ' tc-sw--line' : ''}`} style={{ background: seriesColor(kind, series.length, i) }} aria-hidden />
          {s.label}
        </li>
      ))}
    </ul>
  )
}
