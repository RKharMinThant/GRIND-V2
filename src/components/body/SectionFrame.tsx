import type { ReactNode } from 'react'
import { METRIC_ICONS } from '../MetricRow'

const TONE_ICON = { activity: METRIC_ICONS.steps, heart: METRIC_ICONS.heart, sleep: METRIC_ICONS.moon, vitals: METRIC_ICONS.bolt } as const

type Props = {
  title: string
  tone?: 'activity' | 'heart' | 'sleep' | 'vitals'
  meta?: ReactNode
  loading: boolean
  error: string | null
  empty: boolean
  onRetry: () => void
  children: ReactNode
}

/** Section header + card for a Body section: skeleton while loading, inline retry on error, hidden when empty. */
export function SectionFrame({ title, tone, meta, loading, error, empty, onRetry, children }: Props) {
  if (!loading && !error && empty) return null
  return (
    <section className="body-section" data-tone={tone} aria-label={title} aria-busy={loading}>
      <div className="section-header">
        <h2>
          {tone && (
            <svg className="body-section-icon" viewBox="0 0 24 24" aria-hidden>
              {TONE_ICON[tone]}
            </svg>
          )}
          {title}
        </h2>
        {meta && <div className="body-section-meta">{meta}</div>}
      </div>
      <div className="card body-card">
        {error ? (
          <div className="body-section-error">
            <span>
              Couldn't load {title.toLowerCase()}
              <small>{error}</small>
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
              Retry
            </button>
          </div>
        ) : loading && empty ? (
          <div className="body-skeleton" aria-hidden>
            <span />
            <span />
            <span />
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  )
}
