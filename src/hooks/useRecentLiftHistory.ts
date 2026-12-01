import { useEffect, useState } from 'react'
import { fetchRecentLiftHistory } from '../lib/metrics/queries'
import type { LiftHistoryPoint } from '../lib/overload'

/**
 * A small window of lift history for Today's verdict, loaded on its own so the verdict does not
 * depend on the Trends page having been opened. `refreshKey` re-reads it after lifts change.
 */
export function useRecentLiftHistory(userId: string | undefined, days: number, refreshKey: unknown): LiftHistoryPoint[] {
  const [state, setState] = useState<{ userId: string | undefined; rows: LiftHistoryPoint[] }>({ userId: undefined, rows: [] })
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    fetchRecentLiftHistory(userId, days)
      .then((rows) => !cancelled && setState({ userId, rows }))
      .catch(() => {
        /* the verdict simply has no load signal */
      })
    return () => {
      cancelled = true
    }
  }, [userId, days, refreshKey])
  return state.userId === userId ? state.rows : []
}
