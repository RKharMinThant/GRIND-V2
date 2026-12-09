import type { CSSProperties, ReactNode } from 'react'

/**
 * The one metric row used across Today, Trends and Body (Apple Health "Summary" style).
 *
 *   [icon] Title (metric colour)                 detail  ›
 *   Value unit                                  [visual]
 *   caption / delta
 *
 * Full width, never a square tile. Rows stack in a `.metric-rows` container
 * (one column on phones, two on desktop).
 */
export type MetricTone = 'accent' | 'heart' | 'sleep' | 'strength' | 'activity' | 'warn' | 'good'

export type MetricRowProps = {
  title: string
  /** SVG children drawn on a 24x24 grid (strokes, round caps) */
  icon?: ReactNode
  tone?: MetricTone
  /** Small muted text at the top right, e.g. "Today" or "7:41" */
  detail?: ReactNode
  /** Headline value. Leave out for an empty row. */
  value?: ReactNode
  unit?: string
  /** One supporting line under the value (delta, target, context) */
  caption?: ReactNode
  /** Right-hand visual: a MiniSpark, a small bar, a day strip */
  visual?: ReactNode
  /** Shown instead of value + caption when there is no data */
  empty?: string
  ariaLabel?: string
  onOpen?: () => void
  className?: string
  style?: CSSProperties
}

export function MetricRow({
  title,
  icon,
  tone = 'accent',
  detail,
  value,
  unit,
  caption,
  visual,
  empty,
  ariaLabel,
  onOpen,
  className,
  style,
}: MetricRowProps) {
  const isEmpty = value == null
  const Tag = onOpen ? 'button' : 'div'
  return (
    <Tag
      {...(onOpen ? { type: 'button' as const, onClick: onOpen } : {})}
      className={`mrow${isEmpty ? ' mrow--empty' : ''}${className ? ` ${className}` : ''}`}
      data-tone={tone}
      aria-label={ariaLabel}
      style={style}
    >
      <span className="mrow-head">
        {icon && (
          <svg className="mrow-icon" viewBox="0 0 24 24" aria-hidden>
            {icon}
          </svg>
        )}
        <span className="mrow-title">{title}</span>
        {detail != null && <span className="mrow-detail">{detail}</span>}
        {onOpen && (
          <svg className="mrow-chev" viewBox="0 0 8 14" aria-hidden>
            <path d="M1.5 1.5 6.5 7l-5 5.5" />
          </svg>
        )}
      </span>
      <span className="mrow-body">
        <span className="mrow-main">
          {isEmpty ? (
            <span className="mrow-empty">{empty ?? 'No data yet'}</span>
          ) : (
            <>
              <span className="mrow-value">
                {value}
                {unit && <span className="mrow-unit">{unit}</span>}
              </span>
              {caption != null && <span className="mrow-caption">{caption}</span>}
            </>
          )}
        </span>
        {visual && (
          <span className="mrow-visual" aria-hidden>
            {visual}
          </span>
        )}
      </span>
    </Tag>
  )
}

/** Icon paths for the common metrics, on a 24 grid, for `icon` */
export const METRIC_ICONS = {
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="3" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </>
  ),
  flame: <path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9Z" />,
  fork: <path d="M7 3v8a2 2 0 0 0 2 2v8M7 3v5M11 3v5M17 21V3c-2 1-3 4-3 8h3" />,
  steps: <path d="M13 4l-2 6 4 3-1 7M8 8l-3 5 4 2" />,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />,
  scale: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M8.5 9a5 5 0 0 1 7 0M12 13l2-2" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l3 2" />
    </>
  ),
  dumbbell: <path d="M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11" />,
  bolt: <path d="M13 3 5 14h6l-1 7 8-11h-6l1-7Z" />,
} as const
