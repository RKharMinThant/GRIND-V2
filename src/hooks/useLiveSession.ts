import { useCallback, useEffect, useState } from 'react'
import { clearDraft, loadDraft, saveDraft, type SessionDraft } from '../lib/session'

export type LiveSession = {
  draft: SessionDraft | null
  start: (d: SessionDraft) => void
  /** Apply a pure update from lib/session. Ignored when no session is running. */
  update: (fn: (d: SessionDraft) => SessionDraft) => void
  discard: () => void
}

/**
 * The one in-progress workout. Held in state, mirrored to localStorage (scoped by user) on every
 * change so a closed or killed app can resume it. Storage failures never break the session.
 */
export function useLiveSession(userId: string | undefined): LiveSession {
  const [state, setState] = useState<{ uid: string | undefined; draft: SessionDraft | null }>({ uid: undefined, draft: null })

  useEffect(() => {
    setState({ uid: userId, draft: userId ? loadDraft(userId) : null })
  }, [userId])

  const { uid, draft } = state
  useEffect(() => {
    if (!uid || uid !== userId) return
    if (draft) saveDraft(uid, draft)
    else clearDraft(uid)
  }, [uid, userId, draft])

  const start = useCallback((d: SessionDraft) => setState((s) => ({ ...s, draft: d })), [])
  const update = useCallback(
    (fn: (d: SessionDraft) => SessionDraft) => setState((s) => (s.draft ? { ...s, draft: fn(s.draft) } : s)),
    [],
  )
  const discard = useCallback(() => setState((s) => ({ ...s, draft: null })), [])

  return { draft, start, update, discard }
}

/**
 * Wall-clock "now" that re-renders while `active`. Timers read timestamps, not counts, so a
 * throttled or suspended tab simply catches up on the next tick or when it becomes visible.
 */
export function useNow(active: boolean, intervalMs = 500): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const tick = () => setNow(Date.now())
    tick()
    const id = window.setInterval(tick, intervalMs)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('focus', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('focus', tick)
    }
  }, [active, intervalMs])
  return now
}
