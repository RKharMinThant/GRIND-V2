import { useEffect, useRef, useState } from 'react'
import { createId } from '../../lib/id'
import { useNow } from '../../hooks/useLiveSession'
import { LiveSession } from './LiveSession'
import { SessionSummary, type SaveState } from './SessionSummary'
import type { LiftHistoryPoint } from '../../lib/overload'
import {
  buildLiftSaves,
  doneSets,
  durationLabel,
  finishDraft,
  hasDoneSets,
  sessionDurationMin,
  sessionFocusAreas,
  sessionPrs,
  sessionTitle,
  setNotes,
  type LiftSave,
  type SessionDraft,
  type SessionPr,
} from '../../lib/session'
import type { WeightUnit } from '../../lib/strength'
import { serializeFocusAreas, type Log, type LogInsert, type TrackedLift } from '../../types/database'

type Props = {
  draft: SessionDraft | null
  lifts: TrackedLift[]
  /** Tracked lifts still loading: saving waits, so no lift looks missing */
  liftsLoading?: boolean
  weightUnit: WeightUnit
  /** Full history of one lift, for PR checks at the summary */
  fetchHistory: (liftId: string) => Promise<LiftHistoryPoint[]>
  onUpdate: (fn: (d: SessionDraft) => SessionDraft) => void
  onMinimize: () => void
  /** Drop the session for good (after the confirm in this component) */
  onDiscard: () => void
  /** Create the log row (useLogs.createLog) */
  /** Create the log row with this client-generated id; a repeat call with the same id must return the same row */
  onSaveLog: (data: LogInsert, id: string) => Promise<Log>
  /** Update one tracked lift (useTrackedLifts.updateLift) */
  onSaveLift: (liftId: string, input: LiftSave['input']) => Promise<unknown>
  /** Called once the log and every lift saved: the draft can go */
  onSaved: (log: Log) => void
  onShare: (log: Log) => void
  onDone: () => void
}

type Saved = { draft: SessionDraft; log: Log; prs: SessionPr[]; skipped: string[] }

/** The live session and its finish screen, as one full-screen layer. Owns the save sequence. */
export function SessionHost({ draft, lifts, liftsLoading = false, weightUnit, fetchHistory, onUpdate, onMinimize, onDiscard, onSaveLog, onSaveLift, onSaved, onShare, onDone }: Props) {
  const now = useNow(true)
  const [prs, setPrs] = useState<SessionPr[] | null>(null)
  const [save, setSave] = useState<SaveState>({ status: 'idle' })
  const [saved, setSaved] = useState<Saved | null>(null)
  const logRef = useRef<Log | null>(null)
  const savingRef = useRef(false)
  const skippedRef = useRef<string[]>([])
  const historyRef = useRef<{ liftId: string; history: LiftHistoryPoint[] }[]>([])

  const draftRef = useRef(draft)
  draftRef.current = draft

  const summary = draft?.endedAt != null
  const ended = summary ? draft : null

  // New session: forget the previous save progress
  const draftId = draft?.id
  useEffect(() => {
    // Null means the draft was just cleared after a save: keep the saved view on screen
    if (!draftId) return
    logRef.current = null
    skippedRef.current = []
    historyRef.current = []
    setSaved(null)
    // A draft resumed after the log was saved: only the lifts are left to retry
    if (draftRef.current?.logSaved) {
      const d = draftRef.current
      const left = buildLiftSaves(d).filter((l) => !(d.savedLiftIds ?? []).includes(l.liftId)).map((l) => l.name)
      setSave(left.length ? { status: 'partial', failed: left } : { status: 'idle' })
    } else {
      setSave({ status: 'idle' })
    }
  }, [draftId])

  /** Ticked sets compared with each lift's history (fetched once per lift, before anything is saved) */
  async function computePrs(d: SessionDraft): Promise<SessionPr[]> {
    const ids = d.lifts.filter((l) => doneSets(l).length).map((l) => l.liftId)
    const entries = await Promise.all(
      ids.map(async (id) => {
        const cached = historyRef.current.find((h) => h.liftId === id)
        if (cached) return cached
        const history = await fetchHistory(id).catch((): LiftHistoryPoint[] => [])
        const entry = { liftId: id, history }
        historyRef.current.push(entry)
        return entry
      }),
    )
    return sessionPrs(d, Object.fromEntries(entries.map((e) => [e.liftId, e.history])))
  }

  // PRs: compare ticked sets with each lift's history
  const setsKey = ended ? JSON.stringify(ended.lifts.map((l) => [l.liftId, doneSets(l)])) : ''
  useEffect(() => {
    if (!ended || save.status === 'saved') return
    let cancelled = false
    setPrs(null)
    void computePrs(ended).then((r) => {
      if (!cancelled) setPrs(r)
    })
    return () => {
      cancelled = true
    }
    // The ticked sets drive this; the whole draft changes on every keystroke in the notes box
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setsKey, ended?.id, save.status === 'saved'])

  if (!draft && !saved) return null

  function discard() {
    if (draft && hasDoneSets(draft) && !window.confirm('Discard this workout? Your ticked sets will be lost.')) return
    onDiscard()
  }

  async function runSave() {
    if (!draft || savingRef.current) return
    savingRef.current = true
    setSave({ status: 'saving' })
    try {
      // Records are compared before this session's own history rows exist
      const finalPrs = prs ?? (await computePrs(draft))
      // The log id is fixed (and stored in the draft) before the first insert, so a retry never writes a second log
      let logId = draft.logId
      if (!logId) {
        const fresh = createId()
        logId = fresh
        onUpdate((d) => (d.logId ? d : { ...d, logId: fresh }))
      }
      if (!logRef.current) {
        logRef.current = await onSaveLog(
          {
            log_date: draft.date,
            workout: sessionTitle(draft),
            workout_type: draft.workoutType || 'Strength',
            focus_areas: serializeFocusAreas(sessionFocusAreas(draft)),
            duration: durationLabel(sessionDurationMin(draft, now)),
            notes: draft.notes.trim() || null,
          },
          logId,
        )
        if (!draft.logSaved) onUpdate((d) => ({ ...d, logSaved: true }))
      }
      const log = logRef.current
      const already = new Set(draft.savedLiftIds ?? [])
      const todo = buildLiftSaves(draft).filter((s) => !already.has(s.liftId))
      // A lift deleted mid-session cannot be updated: skip it and say so, rather than retry forever
      const present = todo.filter((s) => lifts.some((l) => l.id === s.liftId))
      const missing = todo.filter((s) => !lifts.some((l) => l.id === s.liftId))
      skippedRef.current = [...new Set([...skippedRef.current, ...missing.map((m) => m.name)])]
      const results = await Promise.allSettled(present.map((s) => onSaveLift(s.liftId, s.input)))
      const failed: string[] = []
      const landed = missing.map((m) => m.liftId)
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') landed.push(present[i].liftId)
        else failed.push(present[i].name)
      })
      if (landed.length) onUpdate((d) => ({ ...d, savedLiftIds: [...new Set([...(d.savedLiftIds ?? []), ...landed])] }))
      if (failed.length) {
        setSave({ status: 'partial', failed })
        return
      }
      setSaved({ draft, log, prs: finalPrs, skipped: skippedRef.current })
      setSave({ status: 'saved' })
      onSaved(log)
    } catch (e) {
      setSave({ status: 'error', message: e instanceof Error ? e.message : 'Could not save the workout' })
    } finally {
      savingRef.current = false
    }
  }

  const view = saved?.draft ?? draft
  if (!view) return null

  if (saved || summary) {
    return (
      <SessionSummary
        draft={view}
        now={now}
        weightUnit={weightUnit}
        prs={saved ? saved.prs : prs}
        save={save}
        skipped={saved?.skipped ?? []}
        logSaved={view.logSaved === true}
        saveDisabled={liftsLoading}
        unticked={view.lifts.reduce((n, l) => n + l.sets.filter((s) => !s.done).length, 0)}
        onNotes={(v) => onUpdate((d) => setNotes(d, v, Date.now()))}
        onBack={() => onUpdate((d) => ({ ...d, endedAt: null, updatedAt: Date.now() }))}
        onSave={() => void runSave()}
        onDiscard={discard}
        onShare={() => saved && onShare(saved.log)}
        onDone={onDone}
      />
    )
  }

  return (
    <LiveSession
      draft={view}
      now={now}
      lifts={lifts}
      onUpdate={onUpdate}
      onFinish={() => onUpdate((d) => finishDraft(d, Date.now()))}
      onMinimize={onMinimize}
      onDiscard={discard}
    />
  )
}
