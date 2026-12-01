// Live workout session: pure state helpers. No React, no network.
//
// Progression rule (suggestNext)
//   Target reps = the template's reps for the lift, or, with no template, the first set's reps last time.
//   If EVERY set last time reached the target reps -> suggest +2.5 kg (+5 lb) for barbell / machine lifts
//   and +1 kg (+2.5 lb) for dumbbell lifts (name contains "dumbbell" or "db"). Otherwise repeat last weight.
//   The bump applies to each set's own weight, so ramps and drop sets keep their shape.
//   Bodyweight lifts (all weights 0) never get a weight bump.
//
// Rest timer rule (restSecondsFor)
//   120 s for compound lifts (squat, deadlift, bench, presses, rows, pulls, dips, lunges, thrusts),
//   90 s for everything else. Isolation words (curl, extension, raise, fly, ...) win over compound words.
//   The timer stores an end timestamp, never a tick count, so it survives backgrounding.

import { toLocalDateString } from './dates'
import { createId } from './id'
import { getLiftSets, volumeOf, type LiftHistoryPoint } from './overload'
import { convertSets, newPrKinds, type PrKind, type WeightUnit } from './strength'
import {
  parseFocusAreas,
  type LiftSet,
  type TrackedLift,
  type TrackedLiftInput,
  type WorkoutTemplate,
} from '../types/database'

export const DRAFT_STALE_MS = 12 * 3_600_000
export const REST_COMPOUND_SEC = 120
export const REST_ISOLATION_SEC = 90
export const REST_STEP_SEC = 15
const MAX_SETS = 20

// ── Types ─────────────────────────────────────────────────────────────────────

/** Inputs hold text so "92." and "" survive mid-typing; numbers come from toNum. */
export type SessionSet = { id: string; weight: string; reps: string; done: boolean }

export type Suggestion = {
  sets: LiftSet[]
  reason: string
  progressed: boolean
  /** Weight added per set (0 when repeating) */
  bump: number
}

export type SessionLift = {
  key: string
  liftId: string
  name: string
  muscleGroup: string
  unit: WeightUnit
  targetSets: number | null
  targetReps: number | null
  last: LiftSet[]
  suggestion: Suggestion
  sets: SessionSet[]
  restSec: number
}

export type SessionRest = { id: string; endsAt: number; total: number; liftKey: string }

export type SessionDraft = {
  v: 1
  id: string
  startedAt: number
  updatedAt: number
  /** Set when the user taps Finish; freezes the duration */
  endedAt: number | null
  /** Local date the session started, YYYY-MM-DD */
  date: string
  templateId: string | null
  name: string
  workoutType: string | null
  focusAreas: string[]
  lifts: SessionLift[]
  rest: SessionRest | null
  notes: string
  /** Client-generated id of the log row, fixed before the first insert so a retry cannot create a second log */
  logId?: string
  /** True once the log row is confirmed saved; the session can no longer be edited or discarded */
  logSaved?: boolean
  /** Lift ids whose tracked-lift update already landed */
  savedLiftIds?: string[]
}

// ── Small helpers ─────────────────────────────────────────────────────────────

/** Text -> non-negative number. Accepts a decimal comma. */
export function toNum(s: string): number {
  const n = Number(String(s).trim().replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Strip anything that is not part of a number; keep one decimal separator. */
export function cleanNumberInput(raw: string, decimal: boolean): string {
  if (!decimal) return raw.replace(/\D/g, '').slice(0, 3)
  let out = raw.replace(/[^\d.,]/g, '').replace(',', '.')
  const dot = out.indexOf('.')
  if (dot >= 0) out = out.slice(0, dot + 1) + out.slice(dot + 1).replace(/\./g, '').slice(0, 2)
  return out.slice(0, 7)
}

export function fmtNum(n: number): string {
  return String(Math.round(n * 100) / 100)
}

export function isDumbbell(name: string): boolean {
  return /dumbbell|\bdb\b/i.test(name)
}

/** Weight added when progressing. */
export function progressionStep(unit: WeightUnit, name: string): number {
  const db = isDumbbell(name)
  if (unit === 'lb') return db ? 2.5 : 5
  return db ? 1 : 2.5
}

/** Step for the weight stepper buttons: same as the progression step. */
export const weightStep = progressionStep

const ISOLATION = /curl|extension|raise|fly|flye|kickback|pushdown|push-down|crunch|shrug|calf|wrist|face pull|pec deck/i
const COMPOUND = /squat|deadlift|bench|press|row|pull-?up|chin-?up|pulldown|dip|lunge|clean|snatch|thrust|good morning/i

export function restSecondsFor(name: string): number {
  if (ISOLATION.test(name)) return REST_ISOLATION_SEC
  return COMPOUND.test(name) ? REST_COMPOUND_SEC : REST_ISOLATION_SEC
}

// ── Last time and progression ─────────────────────────────────────────────────

/** "90 × 8 · 8 · 6": one weight, then the reps; a new weight starts a new group. */
export function formatLastTime(sets: LiftSet[]): string {
  if (!sets.length) return ''
  const groups: { weight: number; reps: number[] }[] = []
  for (const s of sets) {
    const g = groups[groups.length - 1]
    if (g && g.weight === s.weight) g.reps.push(s.reps)
    else groups.push({ weight: s.weight, reps: [s.reps] })
  }
  return groups
    .map((g) => (g.weight > 0 ? `${fmtNum(g.weight)} × ${g.reps.join(' · ')}` : g.reps.join(' · ')))
    .join('  ·  ')
}

/** What a lift did last time: its current sets, or its newest history point when those are empty. */
export function lastTimeSets(lift: TrackedLift, history: LiftHistoryPoint[] = []): LiftSet[] {
  const own = getLiftSets(lift)
  if (own.length) return own
  const newest = [...history].filter((h) => h.lift_id === lift.id).sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))[0]
  return newest?.sets_detail ?? []
}

export function suggestNext(args: {
  last: LiftSet[]
  unit: WeightUnit
  name: string
  targetSets?: number | null
  targetReps?: number | null
}): Suggestion {
  const { last, unit, name } = args
  const count = Math.max(1, Math.min(MAX_SETS, args.targetSets ?? (last.length || 3)))
  if (!last.length) {
    const reps = args.targetReps ?? 8
    return {
      sets: Array.from({ length: count }, () => ({ reps, weight: 0 })),
      reason: 'First time. Pick a starting weight.',
      progressed: false,
      bump: 0,
    }
  }
  const targetReps = args.targetReps ?? last[0].reps
  const hitAll = last.every((s) => s.reps >= targetReps)
  const weighted = last.some((s) => s.weight > 0)
  const bump = hitAll && weighted ? progressionStep(unit, name) : 0
  const sets: LiftSet[] = Array.from({ length: count }, (_, i) => {
    const base = last[Math.min(i, last.length - 1)]
    return {
      reps: args.targetReps ?? base.reps,
      weight: base.weight > 0 ? Math.round((base.weight + bump) * 100) / 100 : 0,
    }
  })
  let reason: string
  if (!weighted) {
    reason = hitAll ? 'Bodyweight. Aim for more reps.' : 'Repeat last time and add reps.'
  } else if (bump > 0) {
    reason = `All reps hit last time → +${fmtNum(bump)} ${unit}`
  } else {
    const top = Math.max(...last.map((s) => s.weight))
    reason = `Missed reps last time → repeat ${fmtNum(top)} ${unit}`
  }
  return { sets, reason, progressed: bump > 0, bump }
}

// ── Building a session ────────────────────────────────────────────────────────

function newSet(weight: number, reps: number): SessionSet {
  return { id: createId(), weight: weight > 0 ? fmtNum(weight) : '', reps: reps > 0 ? String(reps) : '', done: false }
}

export function liftBlock(
  lift: TrackedLift,
  opts: { targetSets?: number | null; targetReps?: number | null; history?: LiftHistoryPoint[] } = {},
): SessionLift {
  const unit: WeightUnit = lift.unit === 'lb' ? 'lb' : 'kg'
  const last = lastTimeSets(lift, opts.history)
  const suggestion = suggestNext({
    last,
    unit,
    name: lift.exercise_name,
    targetSets: opts.targetSets,
    targetReps: opts.targetReps,
  })
  return {
    key: createId(),
    liftId: lift.id,
    name: lift.exercise_name,
    muscleGroup: lift.muscle_group,
    unit,
    targetSets: opts.targetSets ?? null,
    targetReps: opts.targetReps ?? null,
    last,
    suggestion,
    sets: suggestion.sets.map((s) => newSet(s.weight, s.reps)),
    restSec: restSecondsFor(lift.exercise_name),
  }
}

export function createDraft(args: {
  now: number
  date: string
  template?: WorkoutTemplate | null
  lifts: TrackedLift[]
  history?: LiftHistoryPoint[]
  /** Name for an ad-hoc session */
  name?: string
}): SessionDraft {
  const { template, lifts, now } = args
  const blocks: SessionLift[] = []
  if (template) {
    for (const item of template.items) {
      const lift = lifts.find((l) => l.id === item.lift_id)
      if (lift) blocks.push(liftBlock(lift, { targetSets: item.sets, targetReps: item.reps, history: args.history }))
    }
  } else {
    for (const lift of lifts) blocks.push(liftBlock(lift, { history: args.history }))
  }
  return {
    v: 1,
    id: createId(),
    startedAt: now,
    updatedAt: now,
    endedAt: null,
    date: args.date,
    templateId: template?.id ?? null,
    name: template?.name.trim() || args.name?.trim() || '',
    workoutType: template?.workout_type ?? 'Strength',
    focusAreas: template ? parseFocusAreas(template.focus_areas) : [],
    lifts: blocks,
    rest: null,
    notes: '',
  }
}

// ── Mutations (pure; each stamps updatedAt) ───────────────────────────────────

function touch(d: SessionDraft, now: number, patch: Partial<SessionDraft>): SessionDraft {
  return { ...d, ...patch, updatedAt: now }
}

function mapLift(d: SessionDraft, key: string, fn: (l: SessionLift) => SessionLift): SessionLift[] {
  return d.lifts.map((l) => (l.key === key ? fn(l) : l))
}

export function updateSet(d: SessionDraft, liftKey: string, setId: string, patch: Partial<Pick<SessionSet, 'weight' | 'reps'>>, now: number): SessionDraft {
  return touch(d, now, {
    lifts: mapLift(d, liftKey, (l) => ({ ...l, sets: l.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)) })),
  })
}

export function canTick(s: SessionSet): boolean {
  return s.done || toNum(s.reps) > 0
}

/** Tick or untick a set. Ticking starts the lift's rest timer. */
export function toggleSet(d: SessionDraft, liftKey: string, setId: string, now: number): SessionDraft {
  const lift = d.lifts.find((l) => l.key === liftKey)
  const set = lift?.sets.find((s) => s.id === setId)
  if (!lift || !set || !canTick(set)) return d
  const done = !set.done
  const lifts = mapLift(d, liftKey, (l) => ({ ...l, sets: l.sets.map((s) => (s.id === setId ? { ...s, done } : s)) }))
  const rest: SessionRest | null = done
    ? { id: createId(), endsAt: now + lift.restSec * 1000, total: lift.restSec, liftKey }
    : d.rest
  return touch(d, now, { lifts, rest })
}

export function addSet(d: SessionDraft, liftKey: string, now: number): SessionDraft {
  return touch(d, now, {
    lifts: mapLift(d, liftKey, (l) => {
      if (l.sets.length >= MAX_SETS) return l
      const last = l.sets[l.sets.length - 1]
      return { ...l, sets: [...l.sets, { id: createId(), weight: last?.weight ?? '', reps: last?.reps ?? '', done: false }] }
    }),
  })
}

/** Removes the last set; a lift always keeps at least one. */
export function removeLastSet(d: SessionDraft, liftKey: string, now: number): SessionDraft {
  return touch(d, now, {
    lifts: mapLift(d, liftKey, (l) => (l.sets.length > 1 ? { ...l, sets: l.sets.slice(0, -1) } : l)),
  })
}

export function addLiftToDraft(d: SessionDraft, lift: TrackedLift, history: LiftHistoryPoint[] | undefined, now: number): SessionDraft {
  if (d.lifts.some((l) => l.liftId === lift.id)) return d
  const block = liftBlock(lift, { history })
  return touch(d, now, { lifts: [...d.lifts, block] })
}

export function removeLiftFromDraft(d: SessionDraft, liftKey: string, now: number): SessionDraft {
  return touch(d, now, {
    lifts: d.lifts.filter((l) => l.key !== liftKey),
    rest: d.rest?.liftKey === liftKey ? null : d.rest,
  })
}

export function setNotes(d: SessionDraft, notes: string, now: number): SessionDraft {
  return touch(d, now, { notes })
}

// ── Rest timer ────────────────────────────────────────────────────────────────

export function restRemainingMs(rest: SessionRest, now: number): number {
  return Math.max(0, rest.endsAt - now)
}

export function isRestOver(rest: SessionRest, now: number): boolean {
  return now >= rest.endsAt
}

/** Add or remove seconds. The end never moves into the past; a running timer keeps its shape. */
export function adjustRest(d: SessionDraft, deltaSec: number, now: number): SessionDraft {
  if (!d.rest) return d
  const endsAt = Math.max(now, d.rest.endsAt + deltaSec * 1000)
  const total = Math.max(REST_STEP_SEC, d.rest.total + deltaSec)
  return touch(d, now, { rest: { ...d.rest, endsAt, total } })
}

export function skipRest(d: SessionDraft, now: number): SessionDraft {
  return d.rest ? touch(d, now, { rest: null }) : d
}

/** m:ss, or h:mm:ss from an hour up. Rounds up so a timer never shows 0:00 while still running. */
export function formatClock(ms: number, mode: 'up' | 'down' = 'up'): string {
  const total = Math.max(0, mode === 'down' ? Math.ceil(ms / 1000) : Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

// ── Totals, saving, PRs ───────────────────────────────────────────────────────

/** A ticked set with reps, as numbers. */
export function doneSets(l: SessionLift): LiftSet[] {
  return l.sets.filter((s) => s.done && toNum(s.reps) > 0).map((s) => ({ reps: Math.floor(toNum(s.reps)), weight: toNum(s.weight) }))
}

export function hasDoneSets(d: SessionDraft): boolean {
  return d.lifts.some((l) => doneSets(l).length > 0)
}

export type SessionTotals = { sets: number; volume: number; lifts: number }

/** Totals over ticked sets only; volume is in `unit`. */
export function sessionTotals(d: SessionDraft, unit: WeightUnit): SessionTotals {
  let sets = 0
  let volume = 0
  let lifts = 0
  for (const l of d.lifts) {
    const done = doneSets(l)
    if (!done.length) continue
    lifts += 1
    sets += done.length
    volume += volumeOf(convertSets(done, l.unit, unit))
  }
  return { sets, volume: Math.round(volume), lifts }
}

export function isStale(d: SessionDraft, now: number): boolean {
  return now - d.updatedAt > DRAFT_STALE_MS
}

/** Freeze the session. A stale draft ends when it was last touched, not now. */
export function finishDraft(d: SessionDraft, now: number): SessionDraft {
  const endedAt = isStale(d, now) ? d.updatedAt : now
  return { ...d, endedAt: Math.max(d.startedAt, endedAt), rest: null }
}

export function sessionDurationMin(d: SessionDraft, now: number): number {
  const end = d.endedAt ?? now
  return Math.max(0, Math.round((end - d.startedAt) / 60_000))
}

/** "1h 20m" / "45m" for the log's duration field; null under a minute. */
export function durationLabel(totalMin: number): string | null {
  const min = Math.max(0, Math.round(totalMin))
  if (min < 1) return null
  const h = Math.min(12, Math.floor(min / 60))
  const m = h === 12 ? 0 : min % 60
  if (h === 0) return `${m}m`
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

/** Focus areas from the lifts that were actually trained, in order. */
export function sessionFocusAreas(d: SessionDraft): string[] {
  const out: string[] = []
  for (const l of d.lifts) {
    if (doneSets(l).length && l.muscleGroup && !out.includes(l.muscleGroup)) out.push(l.muscleGroup)
  }
  return out
}

/** Log title: the template name, else the lift (one lift) or the muscle groups trained. */
export function sessionTitle(d: SessionDraft): string {
  if (d.name.trim()) return d.name.trim()
  const trained = d.lifts.filter((l) => doneSets(l).length)
  const source = trained.length ? trained : d.lifts
  if (source.length === 1) return source[0].name
  const groups = sessionFocusAreas(d)
  return groups.length ? groups.join(' · ') : 'Workout'
}

export type LiftSave = { liftId: string; name: string; input: TrackedLiftInput }

/** One tracked-lift update per lift that has ticked sets. Unticked sets are dropped. */
export function buildLiftSaves(d: SessionDraft): LiftSave[] {
  const out: LiftSave[] = []
  for (const l of d.lifts) {
    const sets = doneSets(l)
    if (!sets.length) continue
    out.push({ liftId: l.liftId, name: l.name, input: { muscle_group: l.muscleGroup, exercise_name: l.name, sets_detail: sets, unit: l.unit } })
  }
  return out
}

export type LiftEditFields = { sets: string; reps: string; weight: string }

/**
 * Quick-log edit applied to a lift's current sets. Only the fields the user changed (versus `base`)
 * overwrite; the rest keep each original set's own reps and weight, so a ramp stays a ramp.
 */
export function applyLiftEdit(original: LiftSet[], edit: LiftEditFields, base: LiftEditFields): LiftSet[] {
  const sc = edit.sets !== base.sets
  const rc = edit.reps !== base.reps
  const wc = edit.weight !== base.weight
  const sets = Math.floor(toNum(edit.sets))
  const reps = Math.floor(toNum(edit.reps))
  const weight = toNum(edit.weight)
  if (!original.length) return Array.from({ length: Math.max(0, sets) }, () => ({ reps, weight }))
  const n = sc ? Math.max(0, sets) : original.length
  return Array.from({ length: n }, (_, i) => {
    const src = original[Math.min(i, original.length - 1)]
    return { reps: rc ? reps : src.reps, weight: wc ? weight : src.weight }
  })
}

export type SessionPr = { liftKey: string; liftName: string; kinds: PrKind[]; labels: string[] }

const PR_ORDER: PrKind[] = ['oneRepMax', 'heaviest', 'volume']

/** PRs this session: ticked sets compared with each lift's history (a first-ever entry is never a PR). */
export function sessionPrs(d: SessionDraft, history: Record<string, LiftHistoryPoint[]>): SessionPr[] {
  const out: SessionPr[] = []
  for (const l of d.lifts) {
    const sets = doneSets(l)
    if (!sets.length) continue
    const kinds = newPrKinds(history[l.liftId] ?? [], sets, l.unit).sort((a, b) => PR_ORDER.indexOf(a) - PR_ORDER.indexOf(b))
    if (!kinds.length) continue
    out.push({ liftKey: l.key, liftName: l.name, kinds, labels: kinds.map((k) => prLabel(k, sets, l.unit)) })
  }
  return out
}

function prLabel(kind: PrKind, sets: LiftSet[], unit: WeightUnit): string {
  if (kind === 'oneRepMax') {
    const best = Math.max(...sets.map((s) => (s.reps === 1 ? s.weight : Math.round(s.weight * (1 + Math.min(s.reps, 12) / 30) * 2) / 2)))
    return `Est. 1RM ${fmtNum(best)} ${unit}`
  }
  if (kind === 'heaviest') return `Heaviest ${fmtNum(Math.max(...sets.map((s) => s.weight)))} ${unit}`
  return `Volume ${Math.round(volumeOf(sets)).toLocaleString('en-US')} ${unit}`
}

// ── Persistence ───────────────────────────────────────────────────────────────

export function draftKey(userId: string): string {
  return `grind:session:v1:${userId}`
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function saveDraft(userId: string, d: SessionDraft, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(draftKey(userId), JSON.stringify(d))
  } catch {
    /* private mode or full: the session still works, it just will not survive a restart */
  }
}

export function clearDraft(userId: string, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(draftKey(userId))
  } catch {
    /* ignore */
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** Read and validate a stored draft. Anything malformed is treated as no draft. */
export function loadDraft(userId: string, storage: StorageLike | null = defaultStorage()): SessionDraft | null {
  try {
    const raw = storage?.getItem(draftKey(userId))
    if (!raw) return null
    const o = JSON.parse(raw) as unknown
    if (!isObj(o) || o.v !== 1 || typeof o.id !== 'string' || typeof o.startedAt !== 'number' || !Array.isArray(o.lifts)) return null
    const lifts: SessionLift[] = []
    for (const l of o.lifts) {
      if (!isObj(l) || typeof l.key !== 'string' || typeof l.liftId !== 'string' || !Array.isArray(l.sets)) return null
      const sets: SessionSet[] = l.sets.filter(isObj).map((s) => ({
        id: String(s.id ?? createId()),
        weight: String(s.weight ?? ''),
        reps: String(s.reps ?? ''),
        done: s.done === true,
      }))
      const suggestion = isObj(l.suggestion)
        ? (l.suggestion as unknown as Suggestion)
        : { sets: [], reason: '', progressed: false, bump: 0 }
      lifts.push({
        key: l.key,
        liftId: l.liftId,
        name: String(l.name ?? 'Lift'),
        muscleGroup: String(l.muscleGroup ?? ''),
        unit: l.unit === 'lb' ? 'lb' : 'kg',
        targetSets: typeof l.targetSets === 'number' ? l.targetSets : null,
        targetReps: typeof l.targetReps === 'number' ? l.targetReps : null,
        last: Array.isArray(l.last) ? (l.last as LiftSet[]) : [],
        suggestion,
        sets: sets.length ? sets : [newSet(0, 0)],
        restSec: typeof l.restSec === 'number' && l.restSec > 0 ? l.restSec : REST_ISOLATION_SEC,
      })
    }
    const rest =
      isObj(o.rest) && typeof o.rest.endsAt === 'number' && typeof o.rest.total === 'number'
        ? { id: String(o.rest.id ?? createId()), endsAt: o.rest.endsAt, total: o.rest.total, liftKey: String(o.rest.liftKey ?? '') }
        : null
    return {
      v: 1,
      id: o.id,
      startedAt: o.startedAt,
      updatedAt: typeof o.updatedAt === 'number' ? o.updatedAt : o.startedAt,
      endedAt: typeof o.endedAt === 'number' ? o.endedAt : null,
      date: typeof o.date === 'string' ? o.date : toLocalDateString(new Date(o.startedAt)),
      templateId: typeof o.templateId === 'string' ? o.templateId : null,
      name: String(o.name ?? ''),
      workoutType: typeof o.workoutType === 'string' ? o.workoutType : null,
      focusAreas: Array.isArray(o.focusAreas) ? o.focusAreas.map(String) : [],
      lifts,
      rest,
      notes: String(o.notes ?? ''),
      ...(typeof o.logId === 'string' ? { logId: o.logId } : {}),
      ...(o.logSaved === true ? { logSaved: true } : {}),
      ...(Array.isArray(o.savedLiftIds) ? { savedLiftIds: o.savedLiftIds.map(String) } : {}),
    }
  } catch {
    return null
  }
}
