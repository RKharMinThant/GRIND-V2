import { useId } from 'react'
import { MARK, WORDMARK, type LogoGeometry } from './logoGeometry'

type Props = {
  /** 'wordmark' = GRIND, 'mark' = the cut G on its own */
  variant?: 'wordmark' | 'mark'
  /** Rendered height in px; width follows the aspect ratio */
  height?: number
  className?: string
  /** Accessible name; the logo is decorative when this is empty */
  title?: string
}

/**
 * The GRIND logo: one straight cut through the letters, the top piece slid a little along the cut in
 * lime, casting a soft shadow on the larger piece. Colours follow the theme through CSS tokens
 * (--logo-body, --logo-cut, --logo-shadow).
 */
export function Logo({ variant = 'wordmark', height = 24, className, title = 'GRIND' }: Props) {
  const g: LogoGeometry = variant === 'mark' ? MARK : WORDMARK
  const id = useId().replace(/:/g, '')
  const width = (g.vb.w / g.vb.h) * height
  return (
    <svg
      className={className ? `brand-logo ${className}` : 'brand-logo'}
      width={width}
      height={height}
      viewBox={`${g.vb.x} ${g.vb.y} ${g.vb.w} ${g.vb.h}`}
      role={title ? 'img' : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <defs>
        <clipPath id={`${id}t`}>
          <polygon points={g.top} />
        </clipPath>
        <clipPath id={`${id}b`}>
          <polygon points={g.bottom} />
        </clipPath>
        <linearGradient id={`${id}s`} gradientUnits="userSpaceOnUse" {...g.shadow}>
          <stop offset="0" style={{ stopColor: '#000', stopOpacity: 'var(--logo-shadow)' }} />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id}b)`}>
        <path d={g.d} style={{ fill: 'var(--logo-body)' }} />
        <path d={g.d} fill={`url(#${id}s)`} />
      </g>
      <g transform={`translate(${g.slide.x} ${g.slide.y})`}>
        <g clipPath={`url(#${id}t)`}>
          <path d={g.d} style={{ fill: 'var(--logo-cut)' }} />
        </g>
      </g>
    </svg>
  )
}
