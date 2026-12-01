// Workout templates: named groups of tracked lifts with a sets x reps target.
// Pure helpers only (no network). The hook in hooks/useTemplates.ts persists them.
//
// Auto templates are derived from the user's history when they have no saved templates:
//   1. Take the split patterns from suggestSplits (the focus combos the user trains most).
//      Patterns done at least twice win; with no history of splits, the common ones (push, pull, legs...).
//   2. For each pattern, attach the tracked lifts whose muscle group matches its focus areas and
//      that were updated in the last RECENT_DAYS days, with sets x reps from the lift's current sets.

import { createId } from './id'
import { patternsEqual, suggestSplits } from './patterns'
import type { NextWorkout } from './verdict'
import {
  isRestLog,
  MUSCLE_GROUPS,
  parseFocusAreas,
  serializeFocusAreas,
  type Log,
  type TrackedLift,
  type WorkoutTemplate,
  type WorkoutTemplateItem,
} from '../types/database'

export const MAX_TEMPLATE_ITEMS = 30
export const MAX_TEMPLATE_NAME = 60
export const RECENT_DAYS = 90
const MAX_AUTO_TEMPLATES = 5
const MAX_AUTO_ITEMS = 8

const ALL_GROUPS: string[] = [...MUSCLE_GROUPS]

/** Which tracked-lift muscle groups train each focus area. */
const FOCUS_TO_GROUPS: Record<string, string[]> = {
  Chest: ['Chest'],
  Back: ['Back'],
  Shoulders: ['Shoulders'],
  Biceps: ['Biceps'],
  Triceps: ['Triceps'],
  Arms: ['Biceps', 'Triceps'],
  Forearms: ['Biceps'],
  Core: ['Core'],
  Abs: ['Core'],
  Legs: ['Legs', 'Glutes'],
  Quads: ['Legs'],
  Hamstrings: ['Legs'],
  Glutes: ['Glutes'],
  Calves: ['Legs'],
  'Full Body': ALL_GROUPS,
  Mobility: [],
}

/** Muscle groups, in focus order and without repeats, that a set of focus areas trains. */
export function muscleGroupsForFocuses(focuses: string[]): string[] {
  const out: string[] = []
  for (const f of focuses) {
    for (const g of FOCUS_TO_GROUPS[f] ?? []) if (!out.includes(g)) out.push(g)
  }
  return out
}

const DAY_MS = 86_400_000

function focusKey(focuses: string[]): string {
  return [...focuses].map((f) => f.trim()).filter(Boolean).sort().join('|')
}

function itemFromLift(lift: TrackedLift): WorkoutTemplateItem {
  const detail = lift.sets_detail ?? []
  return {
    lift_id: lift.id,
    sets: clampInt(detail.length || lift.sets, 1, 20, 3),
    reps: clampInt(detail[0]?.reps ?? lift.reps, 1, 100, 8),
  }
}

function clampInt(n: unknown, min: number, max: number, fallback: number): number {
  const v = Math.floor(Number(n))
  if (!Number.isFinite(v)) return fallback
  return Math.min(max, Math.max(min, v))
}

function recentLogName(logs: Log[], focuses: string[]): string | null {
  let best: Log | null = null
  for (const l of logs) {
    if (isRestLog(l.workout) || !l.workout.trim()) continue
    if (!patternsEqual(parseFocusAreas(l.focus_areas), focuses)) continue
    if (!best || l.log_date > best.log_date) best = l
  }
  const name = best?.workout.trim() ?? ''
  return name && name.length <= 40 ? name : null
}

/** Templates learned from history. Pure; ids are stable (`auto:<focus key>`). */
export function deriveAutoTemplates(
  logs: Log[],
  lifts: TrackedLift[],
  now: number = Date.now(),
): WorkoutTemplate[] {
  if (!lifts.length) return []
  const splits = suggestSplits(logs, 12).filter((p) => !p.rest && p.focuses.length > 0)
  const mine = splits.filter((p) => p.source === 'you')
  const repeated = mine.filter((p) => (p.count ?? 0) >= 2)
  const chosen = (repeated.length ? repeated : mine.length ? mine : splits).slice(0, MAX_AUTO_TEMPLATES * 2)

  const cutoff = now - RECENT_DAYS * DAY_MS
  const iso = new Date(now).toISOString()
  const out: WorkoutTemplate[] = []
  const seen = new Set<string>()

  for (const p of chosen) {
    if (out.length >= MAX_AUTO_TEMPLATES) break
    const key = focusKey(p.focuses)
    if (seen.has(key)) continue
    const groups = muscleGroupsForFocuses(p.focuses)
    const matched = lifts
      .filter((l) => groups.includes(l.muscle_group) && Date.parse(l.updated_at) >= cutoff)
      .sort(
        (a, b) =>
          groups.indexOf(a.muscle_group) - groups.indexOf(b.muscle_group) ||
          a.sort_order - b.sort_order ||
          a.exercise_name.localeCompare(b.exercise_name),
      )
      .slice(0, MAX_AUTO_ITEMS)
    if (!matched.length) continue
    seen.add(key)
    out.push({
      id: `auto:${key}`,
      user_id: lifts[0].user_id,
      name: (p.source === 'you' && recentLogName(logs, p.focuses)) || p.label,
      workout_type: p.type ?? 'Strength',
      focus_areas: serializeFocusAreas(p.focuses),
      items: matched.map(itemFromLift),
      source: 'auto',
      position: out.length,
      last_used_at: null,
      created_at: iso,
      updated_at: iso,
    })
  }
  return out
}

export function isAutoId(id: string): boolean {
  return id.startsWith('auto:')
}

/** Clean rows from the database: drop malformed items, clamp numbers. */
export function normalizeTemplate(row: Record<string, unknown>): WorkoutTemplate {
  const rawItems = Array.isArray(row.items) ? row.items : []
  const items: WorkoutTemplateItem[] = []
  for (const it of rawItems) {
    const o = it as Record<string, unknown>
    if (!o || typeof o.lift_id !== 'string' || !o.lift_id) continue
    if (items.some((x) => x.lift_id === o.lift_id)) continue
    items.push({ lift_id: o.lift_id, sets: clampInt(o.sets, 1, 20, 3), reps: clampInt(o.reps, 1, 100, 8) })
  }
  return {
    id: String(row.id),
    user_id: String(row.user_id ?? ''),
    name: String(row.name ?? '').trim() || 'Workout',
    workout_type: typeof row.workout_type === 'string' ? row.workout_type : null,
    focus_areas: typeof row.focus_areas === 'string' ? row.focus_areas : null,
    items,
    source: row.source === 'auto' ? 'auto' : 'user',
    position: Number(row.position) || 0,
    last_used_at: typeof row.last_used_at === 'string' ? row.last_used_at : null,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  }
}

/** True when PostgREST / Postgres says the table (or its schema cache entry) does not exist yet. */
export function isMissingTableError(err: { code?: string; message?: string; status?: number } | null | undefined): boolean {
  if (!err) return false
  if (err.code === 'PGRST205' || err.code === '42P01') return true
  if (err.status === 404) return true
  return false
}

/** A blank user template with a fresh id (used before it is saved). */
export function newTemplateDraft(userId: string, position: number): WorkoutTemplate {
  const iso = new Date().toISOString()
  return {
    id: createId(),
    user_id: userId,
    name: '',
    workout_type: 'Strength',
    focus_areas: null,
    items: [],
    source: 'user',
    position,
    last_used_at: null,
    created_at: iso,
    updated_at: iso,
  }
}

// ── Item editing (immutable) ───────────────────────────────────────────────────

export function addTemplateItem(items: WorkoutTemplateItem[], lift: TrackedLift): WorkoutTemplateItem[] {
  if (items.length >= MAX_TEMPLATE_ITEMS || items.some((i) => i.lift_id === lift.id)) return items
  return [...items, itemFromLift(lift)]
}

export function removeTemplateItem(items: WorkoutTemplateItem[], liftId: string): WorkoutTemplateItem[] {
  return items.filter((i) => i.lift_id !== liftId)
}

export function moveTemplateItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items
  const next = [...items]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

export function setTemplateItem(
  items: WorkoutTemplateItem[],
  liftId: string,
  patch: { sets?: number; reps?: number },
): WorkoutTemplateItem[] {
  return items.map((i) =>
    i.lift_id === liftId
      ? {
          ...i,
          sets: patch.sets === undefined ? i.sets : clampInt(patch.sets, 1, 20, i.sets),
          reps: patch.reps === undefined ? i.reps : clampInt(patch.reps, 1, 100, i.reps),
        }
      : i,
  )
}

/** Focus areas for a template, preferring what it stores and falling back to its lifts' muscle groups. */
export function templateFocuses(t: WorkoutTemplate, lifts: TrackedLift[]): string[] {
  const stored = parseFocusAreas(t.focus_areas)
  if (stored.length) return stored
  const out: string[] = []
  for (const item of t.items) {
    const g = lifts.find((l) => l.id === item.lift_id)?.muscle_group
    if (g && !out.includes(g)) out.push(g)
  }
  return out
}

/** Items whose lift still exists, in order. */
export function templateLifts(t: WorkoutTemplate, lifts: TrackedLift[]): { item: WorkoutTemplateItem; lift: TrackedLift }[] {
  const out: { item: WorkoutTemplateItem; lift: TrackedLift }[] = []
  for (const item of t.items) {
    const lift = lifts.find((l) => l.id === item.lift_id)
    if (lift) out.push({ item, lift })
  }
  return out
}

/**
 * The template to start from "next up". Matches the verdict's next workout by focus areas, then by
 * name; with no rotation known, the template used least recently (never used first). Null when there are none.
 */
export function pickNextTemplate(templates: WorkoutTemplate[], next: NextWorkout | null): WorkoutTemplate | null {
  const usable = templates.filter((t) => t.items.length > 0)
  if (!usable.length) return null
  if (next) {
    const byFocus = usable.find((t) => {
      const f = parseFocusAreas(t.focus_areas)
      return f.length > 0 && patternsEqual(f, next.focuses)
    })
    if (byFocus) return byFocus
    const label = next.label.trim().toLowerCase()
    const byName = usable.find((t) => t.name.trim().toLowerCase() === label)
    if (byName) return byName
  }
  return [...usable].sort((a, b) => {
    const au = a.last_used_at ? Date.parse(a.last_used_at) : 0
    const bu = b.last_used_at ? Date.parse(b.last_used_at) : 0
    return au - bu || a.position - b.position
  })[0]
}
