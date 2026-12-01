import { useCallback, useEffect, useMemo, useState } from 'react'
import { createId } from '../lib/id'
import { supabase } from '../lib/supabase'
import { deriveAutoTemplates, isAutoId, isMissingTableError, MAX_TEMPLATE_NAME, normalizeTemplate } from '../lib/templates'
import type { Log, TrackedLift, WorkoutTemplate } from '../types/database'

const COLUMNS = 'id, user_id, name, workout_type, focus_areas, items, source, position, last_used_at, created_at, updated_at'

export type TemplatesState = {
  /** Saved templates, or templates learned from history while there are none saved */
  templates: WorkoutTemplate[]
  loading: boolean
  /** True when the workout_templates table is not in the database yet; edits then live in memory only */
  memoryOnly: boolean
  /** Create or update. Saving an auto template makes it (and the other auto ones) the user's own. */
  saveTemplate: (t: WorkoutTemplate) => Promise<WorkoutTemplate>
  /** Delete a saved template. Auto templates cannot be deleted. */
  deleteTemplate: (id: string) => Promise<void>
  /** Record that a session started from this template */
  markUsed: (id: string) => void
  refresh: () => Promise<void>
}

/**
 * Workout templates. Degrades quietly when migration 026 is not applied: reads fall back to
 * templates derived from history, and edits are held in memory for the session.
 */
export function useTemplates(userId: string | undefined, logs: Log[], lifts: TrackedLift[]): TemplatesState {
  const [rows, setRows] = useState<WorkoutTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [memoryOnly, setMemoryOnly] = useState(false)
  /** Last-used stamps for auto templates, which are never written to the database */
  const [autoUsed, setAutoUsed] = useState<Record<string, string>>({})

  const refresh = useCallback(async () => {
    if (!userId) {
      setRows([])
      setLoading(false)
      return
    }
    const { data, error, status } = await supabase
      .from('workout_templates')
      .select(COLUMNS)
      .eq('user_id', userId)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true })
    if (error) {
      if (isMissingTableError({ ...error, status })) setMemoryOnly(true)
      else console.warn('workout_templates select', error.message)
      setLoading(false)
      return
    }
    setMemoryOnly(false)
    setRows(((data as Record<string, unknown>[]) ?? []).map(normalizeTemplate))
    setLoading(false)
  }, [userId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const auto = useMemo(() => deriveAutoTemplates(logs, lifts), [logs, lifts])

  const templates = useMemo(() => {
    if (rows.length) return rows
    return auto.map((t) => (autoUsed[t.id] ? { ...t, last_used_at: autoUsed[t.id] } : t))
  }, [rows, auto, autoUsed])

  const persist = useCallback(
    async (list: WorkoutTemplate[]): Promise<WorkoutTemplate[]> => {
      if (!userId) throw new Error('Not signed in')
      if (memoryOnly) return list
      const payload = list.map((t) => ({
        id: t.id,
        user_id: userId,
        name: t.name,
        workout_type: t.workout_type,
        focus_areas: t.focus_areas,
        items: t.items,
        source: 'user' as const,
        position: t.position,
      }))
      const { data, error, status } = await supabase.from('workout_templates').upsert(payload).select(COLUMNS)
      if (error) {
        if (isMissingTableError({ ...error, status })) {
          setMemoryOnly(true)
          return list
        }
        throw new Error(error.message)
      }
      const saved = ((data as Record<string, unknown>[]) ?? []).map(normalizeTemplate)
      return list.map((t) => saved.find((s) => s.id === t.id) ?? t)
    },
    [userId, memoryOnly],
  )

  const saveTemplate = useCallback(
    async (t: WorkoutTemplate): Promise<WorkoutTemplate> => {
      if (!userId) throw new Error('Not signed in')
      const name = t.name.trim().slice(0, MAX_TEMPLATE_NAME)
      if (!name) throw new Error('Give the template a name')
      const fromAuto = isAutoId(t.id)
      const edited: WorkoutTemplate = {
        ...t,
        id: fromAuto ? createId() : t.id,
        name,
        user_id: userId,
        source: 'user',
        updated_at: new Date().toISOString(),
      }
      // Promoting one auto template keeps its siblings, now editable, so the list does not shrink.
      // The first template saved while only suggestions are showing promotes them too, or they would vanish.
      const showingAuto = rows.length === 0 && templates.some((x) => isAutoId(x.id))
      const siblings: WorkoutTemplate[] = fromAuto || showingAuto
        ? templates.filter((x) => x.id !== t.id && isAutoId(x.id)).map((x) => ({ ...x, id: createId(), user_id: userId, source: 'user' as const }))
        : []
      const stored = await persist([edited, ...siblings])
      setRows((prev) => {
        const base = fromAuto ? [] : prev
        const merged = [...base]
        for (const s of stored) {
          const i = merged.findIndex((x) => x.id === s.id)
          if (i >= 0) merged[i] = s
          else merged.push(s)
        }
        return merged.sort((a, b) => a.position - b.position)
      })
      return stored[0]
    },
    [userId, templates, rows.length, persist],
  )

  const deleteTemplate = useCallback(
    async (id: string) => {
      if (!userId) throw new Error('Not signed in')
      if (isAutoId(id)) return
      if (!memoryOnly) {
        const { error, status } = await supabase.from('workout_templates').delete().eq('id', id).eq('user_id', userId)
        if (error) {
          if (isMissingTableError({ ...error, status })) setMemoryOnly(true)
          else throw new Error(error.message)
        }
      }
      setRows((prev) => prev.filter((t) => t.id !== id))
    },
    [userId, memoryOnly],
  )

  const markUsed = useCallback(
    (id: string) => {
      const stamp = new Date().toISOString()
      if (isAutoId(id)) {
        setAutoUsed((prev) => ({ ...prev, [id]: stamp }))
        return
      }
      setRows((prev) => prev.map((t) => (t.id === id ? { ...t, last_used_at: stamp } : t)))
      if (!userId || memoryOnly) return
      void supabase
        .from('workout_templates')
        .update({ last_used_at: stamp })
        .eq('id', id)
        .eq('user_id', userId)
        .then(({ error }) => {
          if (error && !isMissingTableError(error)) console.warn('workout_templates last_used_at', error.message)
        })
    },
    [userId, memoryOnly],
  )

  return { templates, loading, memoryOnly, saveTemplate, deleteTemplate, markUsed, refresh }
}
