import type { ReactNode } from 'react'

type Props = {
  title: string
  /** Line under the title, e.g. the muscle group */
  subtitle?: ReactNode
  /** Title of the tab this page was opened from (the Back label) */
  backLabel: string
  onBack: () => void
  children: ReactNode
}

/**
 * A pushed page: Back (chevron + the previous tab's title), a large title, then content.
 * Content blocks use `.dp-left` / `.dp-right` columns: one column on phones (ordered with `order`),
 * two from 1024px.
 */
export function DetailPage({ title, subtitle, backLabel, onBack, children }: Props) {
  return (
    <div className="page detail-page">
      <header className="detail-head">
        <button type="button" className="set-back detail-back" onClick={onBack} aria-label={`Back to ${backLabel}`}>
          <svg viewBox="0 0 12 20" aria-hidden>
            <path d="M10 2 2 10l8 8" />
          </svg>
          {backLabel}
        </button>
        <h1 className="page-title detail-title">{title}</h1>
        {subtitle && <p className="detail-sub">{subtitle}</p>}
      </header>
      {children}
    </div>
  )
}

/** The columns of a detail page. Wrap `.dp-block`s (with an `order`) inside. */
export function DetailColumns({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <div className="dp-grid">
      <div className="dp-left">{left}</div>
      {right && <div className="dp-right">{right}</div>}
    </div>
  )
}

/** One block of a detail page; `order` is the position on phones, where the columns collapse. */
export function DetailBlock({ order, children, className }: { order: number; children: ReactNode; className?: string }) {
  return (
    <div className={`dp-block${className ? ` ${className}` : ''}`} style={{ order }}>
      {children}
    </div>
  )
}

/** Stats as one inset grouped list: label left, value right */
export function StatsCard({ stats, label = 'Stats' }: { stats: [string, string][]; label?: string }) {
  if (!stats.length) return null
  return (
    <dl className="list-group dp-stats" aria-label={label}>
      {stats.map(([k, v]) => (
        <div key={k} className="list-row">
          <dt>{k}</dt>
          <dd className="list-row-value">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A load failure with a way out: the message and a retry. Reuses the Trends error style. */
export function DetailError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="tr-error" role="alert">
      <span>Could not load everything: {message}</span>
      {onRetry && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

/** First-run state for a page with nothing to chart yet. */
export function DetailEmpty({ title, text, actionLabel, onAction }: { title: string; text: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <div className="empty">
      <div className="empty-mark" aria-hidden>
        <svg viewBox="0 0 24 24">
          <path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6" />
        </svg>
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
      {actionLabel && onAction && (
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={onAction}>
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  )
}
