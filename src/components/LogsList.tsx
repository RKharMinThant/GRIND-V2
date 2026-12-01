import { useMemo, useState } from 'react'
import { friendlyDate, monthKey, monthLabelFromKey } from '../lib/dates'
import type { Log } from '../types/database'
import { WORKOUT_TYPES } from '../types/database'
import { LogCard } from './LogCard'

type Props = {
  logs: Log[]
  photoUrls: Record<string, string>
  onOpenLog: (id: string) => void
  /** Show only this day (set from the desktop calendar) */
  dateFilter?: string | null
  onClearDate?: () => void
}

/** The List view of the History page: search, type filter, entries grouped by month. */
export function LogsList({ logs, photoUrls, onOpenLog, dateFilter, onClearDate }: Props) {
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('all')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return logs.filter((l) => {
      if (dateFilter && l.log_date !== dateFilter) return false
      if (typeFilter !== 'all' && l.workout_type !== typeFilter) return false
      if (!q) return true
      return (
        l.workout.toLowerCase().includes(q) ||
        (l.meal?.toLowerCase().includes(q) ?? false) ||
        (l.notes?.toLowerCase().includes(q) ?? false) ||
        (l.workout_type?.toLowerCase().includes(q) ?? false)
      )
    })
  }, [logs, query, typeFilter, dateFilter])

  const groups = useMemo(() => {
    const map = new Map<string, Log[]>()
    for (const log of filtered) {
      const key = monthKey(log.log_date)
      const list = map.get(key) ?? []
      list.push(log)
      map.set(key, list)
    }
    return [...map.entries()]
  }, [filtered])

  return (
    <div className="history-list">
      <label className="search-field">
        <svg viewBox="0 0 24 24" aria-hidden>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          className="search-input"
          type="search"
          placeholder="Search workouts, fuel, notes"
          aria-label="Search history"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>

      {dateFilter && (
        <div className="date-filter">
          <span className="date-filter-label">Showing {friendlyDate(dateFilter)}</span>
          <button type="button" className="date-filter-clear" onClick={onClearDate}>
            Show all
          </button>
        </div>
      )}

      <div className="filter-row">
        <button
          type="button"
          className={`filter-chip ${typeFilter === 'all' ? 'active' : ''}`}
          onClick={() => setTypeFilter('all')}
        >
          All
        </button>
        {WORKOUT_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            className={`filter-chip ${typeFilter === t ? 'active' : ''}`}
            onClick={() => setTypeFilter(t)}
          >
            {t}
          </button>
        ))}
      </div>

      {groups.length === 0 ? (
        <div className="empty">
          <div className="empty-mark" aria-hidden>
            <svg viewBox="0 0 24 24">
              <rect x="3" y="5" width="18" height="16" rx="3" />
              <path d="M16 3v4M8 3v4M3 11h18" />
            </svg>
          </div>
          <h3>Nothing here</h3>
          <p>
            {logs.length === 0
              ? 'Log a session to build your journal.'
              : 'No entries match this filter.'}
          </p>
        </div>
      ) : (
        groups.map(([key, items]) => (
          <section className="month-group" key={key}>
            <div className="section-header">
              <h2>{monthLabelFromKey(key)}</h2>
              <span className="month-group-count">
                {items.length} entr{items.length === 1 ? 'y' : 'ies'}
              </span>
            </div>
            <div className="list-group logs-grid">
              {items.map((log) => (
                <LogCard key={log.id} log={log} photoUrl={photoUrls[log.id]} onOpen={onOpenLog} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  )
}
