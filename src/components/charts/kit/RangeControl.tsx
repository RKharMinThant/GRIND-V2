import { RANGES, type RangeId } from '../../../lib/metrics/types'

type Props = {
  value: RangeId
  onChange: (r: RangeId) => void
  /** Subset of ranges to offer (default: all) */
  ranges?: RangeId[]
  className?: string
}

/** Segmented range picker reusing the global .segmented styles */
export function RangeControl({ value, onChange, ranges, className }: Props) {
  const items = ranges ? RANGES.filter((r) => ranges.includes(r.id)) : RANGES
  return (
    <div className={`segmented tc-range-control${className ? ` ${className}` : ''}`} role="group" aria-label="Time range">
      {items.map((r) => (
        <button key={r.id} type="button" aria-pressed={r.id === value} onClick={() => onChange(r.id)}>
          {r.label}
        </button>
      ))}
    </div>
  )
}
