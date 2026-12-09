import type { CSSProperties } from 'react'

export type RingSpec = {
  /** 0..1; values above 1 are clamped */
  progress: number
  tone: 'accent' | 'strength' | 'activity'
}

type Props = {
  /** Outer to inner */
  rings: RingSpec[]
  size?: number
  ariaLabel: string
}

const STROKE = 10
const GAP = 3

/** Three concentric Apple Activity-style rings: round caps, dim same-hue tracks. */
export function ActivityRings({ rings, size = 96, ariaLabel }: Props) {
  const c = size / 2
  return (
    <svg className="arings" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={ariaLabel}>
      {rings.map((ring, i) => {
        const r = (size - STROKE) / 2 - i * (STROKE + GAP)
        const p = Number.isFinite(ring.progress) ? Math.max(0, Math.min(1, ring.progress)) : 0
        return (
          <g key={i} className="arings-ring" data-tone={ring.tone} style={{ '--i': i } as CSSProperties}>
            <circle className="arings-track" cx={c} cy={c} r={r} strokeWidth={STROKE} />
            {p > 0 && (
              <circle
                className="arings-arc"
                cx={c}
                cy={c}
                r={r}
                strokeWidth={STROKE}
                pathLength={100}
                strokeDasharray={`${Math.max(p * 100, 0.5)} 100`}
                transform={`rotate(-90 ${c} ${c})`}
              />
            )}
          </g>
        )
      })}
    </svg>
  )
}
