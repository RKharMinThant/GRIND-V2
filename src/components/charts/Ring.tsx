import type { CSSProperties } from 'react'
import type { RingTone } from './tones'

type Props = {
  /** 0..1 fills the ring; above 1 the head overlaps the tail (Apple-style), up to 2 laps */
  progress: number
  size?: number
  label: string
  sublabel?: string
  ariaLabel: string
  /** Metric colour. Defaults to the brand accent. */
  tone?: RingTone
  /** Stroke width as a fraction of the diameter (Activity-style thick round-capped ring) */
  thickness?: number
  /** Centre label in the display face (SF Pro Display), at a larger scale */
  display?: boolean
}

/** Progress ring with a centered number — styled like Apple's Activity rings. */
export function Ring({
  progress,
  size = 96,
  label,
  sublabel,
  ariaLabel,
  tone,
  thickness = 0.14,
  display = false,
}: Props) {
  const raw = Number.isFinite(progress) ? Math.min(2, Math.max(0, progress)) : 0
  const arc = Math.min(1, raw)
  const stroke = Math.round(size * thickness * 10) / 10
  const r = (size - stroke) / 2
  // Shrink the centre label as it gets longer so "12,345" still fits inside the ring
  // The display face is a touch larger
  const labelScale = Math.min(0.32, 1.05 / Math.max(label.length, 1)) * (display ? 1.05 : 1)

  const style = {
    width: size,
    height: size,
    '--ring-size': `${size}px`,
    '--ring-w': `${stroke}px`,
    '--ring-p': arc,
    '--ring-end': raw,
    '--ring-label-scale': labelScale,
  } as CSSProperties

  return (
    <div className="ring" data-tone={tone} style={style} role="img" aria-label={ariaLabel}>
      <svg className="ring-svg" viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        {raw > 0 && (
          <circle
            className="ring-arc"
            cx={size / 2}
            cy={size / 2}
            r={r}
            strokeWidth={stroke}
            pathLength={100}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
        {raw > 1 && (
          <circle
            className="ring-arc ring-arc--lap"
            cx={size / 2}
            cy={size / 2}
            r={r}
            strokeWidth={stroke}
            pathLength={100}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      <div className="ring-center">
        <span className={display ? 'ring-label t-display' : 'ring-label num'}>{label}</span>
        {sublabel && <span className="ring-sub">{sublabel}</span>}
      </div>
    </div>
  )
}
