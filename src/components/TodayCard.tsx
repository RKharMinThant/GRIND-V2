import type { ReactNode } from 'react'

export type TodayCardProps = {
  title: string
  /** Headline number. Leave out for an empty card. */
  value?: ReactNode
  unit?: string
  caption?: ReactNode
  /** 0..1 fills a thin gauge under the value */
  progress?: number
  /** Seven-day strip, one entry per day */
  days?: { on: boolean; today: boolean }[]
  /** Empty state: one line that says what to do */
  empty?: string
  /** Screen-reader sentence; falls back to title + value */
  ariaLabel?: string
  tone?: 'accent' | 'good' | 'warn'
  onOpen: () => void
}

/** One compact tile in the Today grid. The whole tile is the button. */
export function TodayCard({ title, value, unit, caption, progress, days, empty, ariaLabel, tone, onOpen }: TodayCardProps) {
  const isEmpty = value == null
  return (
    <button
      type="button"
      className={`dc tc${isEmpty ? ' dc--empty' : ''}`}
      data-tone={tone}
      aria-label={ariaLabel ?? (isEmpty ? `${title}. ${empty ?? ''}` : undefined)}
      onClick={onOpen}
    >
      <span className="dc-title">{title}</span>
      {isEmpty ? (
        <span className="dc-empty-text tc-empty">{empty}</span>
      ) : (
        <>
          <span className="dc-value">
            {value}
            {unit && <span className="dc-unit">{unit}</span>}
          </span>
          {caption && <span className="dc-caption">{caption}</span>}
        </>
      )}
      {days && (
        <span className="tc-days" aria-hidden>
          {days.map((d, i) => (
            <span key={i} className={`tc-day${d.on ? ' on' : ''}${d.today ? ' today' : ''}`} />
          ))}
        </span>
      )}
      {progress != null && (
        <span className="tc-bar" aria-hidden>
          <span style={{ width: `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%` }} />
        </span>
      )}
    </button>
  )
}
