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

type Metric = 'accent' | 'heart' | 'sleep' | 'strength' | 'activity' | 'warn'

const ICONS: Record<string, ReactNode> = {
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
  age: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l3 2" />
    </>
  ),
}

const META: Record<string, { metric: Metric; icon: keyof typeof ICONS }> = {
  'This week': { metric: 'accent', icon: 'calendar' },
  Streak: { metric: 'warn', icon: 'flame' },
  Calories: { metric: 'strength', icon: 'fork' },
  Steps: { metric: 'activity', icon: 'steps' },
  Sleep: { metric: 'sleep', icon: 'moon' },
  Readiness: { metric: 'heart', icon: 'heart' },
  'Body weight': { metric: 'sleep', icon: 'scale' },
  'GRIND Age': { metric: 'accent', icon: 'age' },
}

/** One compact tile in the Today grid. The whole tile is the button. */
export function TodayCard({ title, value, unit, caption, progress, days, empty, ariaLabel, tone, onOpen }: TodayCardProps) {
  const isEmpty = value == null
  const meta = META[title] ?? { metric: 'accent' as Metric, icon: 'calendar' }
  return (
    <button
      type="button"
      className={`dc tc${isEmpty ? ' dc--empty' : ''}`}
      data-tone={tone}
      data-metric={meta.metric}
      aria-label={ariaLabel ?? (isEmpty ? `${title}. ${empty ?? ''}` : undefined)}
      onClick={onOpen}
    >
      <span className="tc-head">
        <svg className="tc-icon" viewBox="0 0 24 24" aria-hidden>
          {ICONS[meta.icon]}
        </svg>
        <span className="dc-title">{title}</span>
        <svg className="tc-chevron" viewBox="0 0 12 12" aria-hidden>
          <path d="M4 1.5 8.5 6 4 10.5" />
        </svg>
      </span>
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
