import { describe, expect, it } from 'vitest'
import {
  addTemplateItem,
  deriveAutoTemplates,
  isMissingTableError,
  moveTemplateItem,
  muscleGroupsForFocuses,
  normalizeTemplate,
  pickNextTemplate,
  removeTemplateItem,
  setTemplateItem,
  templateFocuses,
} from './templates'
import type { Log, TrackedLift, WorkoutTemplate } from '../types/database'

const NOW = Date.parse('2026-12-01T12:00:00Z')

function log(date: string, workout: string, focus: string | null): Log {
  return {
    id: `${date}-${workout}`,
    user_id: 'u',
    log_date: date,
    workout,
    workout_type: 'Strength',
    focus_areas: focus,
    duration: null,
    meal: null,
    notes: null,
    protein_g: null,
    creatine_g: null,
    photo_path: null,
    created_at: '',
    updated_at: '',
  } as unknown as Log
}

function lift(id: string, name: string, group: string, updated = '2026-11-20T00:00:00Z', order = 0): TrackedLift {
  return {
    id,
    user_id: 'u',
    muscle_group: group,
    exercise_name: name,
    sets: 3,
    reps: 8,
    weight: 50,
    unit: 'kg',
    sets_detail: [{ reps: 8, weight: 50 }, { reps: 8, weight: 50 }, { reps: 8, weight: 50 }],
    prev_sets: null,
    prev_reps: null,
    prev_weight: null,
    prev_sets_detail: null,
    sort_order: order,
    created_at: updated,
    updated_at: updated,
  }
}

const lifts = [
  lift('bench', 'Bench Press', 'Chest'),
  lift('ohp', 'Overhead Press', 'Shoulders'),
  lift('tri', 'Pushdown', 'Triceps'),
  lift('row', 'Barbell Row', 'Back'),
  lift('squat', 'Back Squat', 'Legs'),
  lift('old', 'Old Fly', 'Chest', '2025-01-01T00:00:00Z'),
]

describe('muscleGroupsForFocuses', () => {
  it('maps focus areas to muscle groups without repeats', () => {
    expect(muscleGroupsForFocuses(['Chest', 'Arms', 'Triceps'])).toEqual(['Chest', 'Biceps', 'Triceps'])
    expect(muscleGroupsForFocuses(['Quads', 'Abs'])).toEqual(['Legs', 'Core'])
    expect(muscleGroupsForFocuses(['Mobility'])).toEqual([])
  })
})

describe('deriveAutoTemplates', () => {
  const logs = [
    log('2026-11-28', 'Push day', 'Chest,Shoulders,Triceps'),
    log('2026-11-21', 'Push day', 'Chest,Shoulders,Triceps'),
    log('2026-11-27', 'Pull', 'Back,Biceps'),
    log('2026-11-20', 'Pull', 'Back,Biceps'),
    log('2026-11-10', 'Leg day', 'Legs'),
  ]

  it('builds a template per repeated split with matching recent lifts', () => {
    const t = deriveAutoTemplates(logs, lifts, NOW)
    expect(t.map((x) => x.name)).toEqual(['Push day', 'Pull'])
    expect(t[0].source).toBe('auto')
    expect(t[0].items.map((i) => i.lift_id)).toEqual(['bench', 'ohp', 'tri'])
    expect(t[0].items[0]).toEqual({ lift_id: 'bench', sets: 3, reps: 8 })
    expect(t[1].items.map((i) => i.lift_id)).toEqual(['row'])
  })

  it('skips stale lifts', () => {
    const t = deriveAutoTemplates(logs, lifts, NOW)
    expect(t[0].items.some((i) => i.lift_id === 'old')).toBe(false)
  })

  it('uses single-session patterns when nothing repeats, and common splits with no history', () => {
    const one = deriveAutoTemplates([log('2026-11-28', 'Legs', 'Legs')], lifts, NOW)
    expect(one.map((t) => t.name)).toEqual(['Legs'])
    const none = deriveAutoTemplates([], lifts, NOW)
    expect(none.map((t) => t.name)).toEqual(expect.arrayContaining(['Push', 'Pull', 'Legs']))
  })

  it('returns nothing without lifts', () => {
    expect(deriveAutoTemplates(logs, [], NOW)).toEqual([])
  })

  it('has stable ids', () => {
    expect(deriveAutoTemplates(logs, lifts, NOW).map((t) => t.id)).toEqual(deriveAutoTemplates(logs, lifts, NOW).map((t) => t.id))
  })
})

describe('item editing', () => {
  const base = [{ lift_id: 'a', sets: 3, reps: 8 }, { lift_id: 'b', sets: 4, reps: 10 }, { lift_id: 'c', sets: 2, reps: 12 }]

  it('adds without duplicates, removes, moves and clamps', () => {
    const added = addTemplateItem(base, lifts[0])
    expect(added).toHaveLength(4)
    expect(addTemplateItem(added, lifts[0])).toHaveLength(4)
    expect(removeTemplateItem(base, 'b').map((i) => i.lift_id)).toEqual(['a', 'c'])
    expect(moveTemplateItem(base, 2, 0).map((i) => i.lift_id)).toEqual(['c', 'a', 'b'])
    expect(moveTemplateItem(base, 0, 9)).toBe(base)
    expect(setTemplateItem(base, 'a', { sets: 99, reps: 0 })[0]).toEqual({ lift_id: 'a', sets: 20, reps: 1 })
  })
})

describe('normalizeTemplate and errors', () => {
  it('drops malformed and duplicate items', () => {
    const t = normalizeTemplate({
      id: '1',
      user_id: 'u',
      name: '  ',
      items: [{ lift_id: 'a', sets: 3, reps: 8 }, { lift_id: 'a', sets: 1, reps: 1 }, { sets: 3 }, null, { lift_id: 'b', sets: 'x', reps: 500 }],
    })
    expect(t.items).toEqual([{ lift_id: 'a', sets: 3, reps: 8 }, { lift_id: 'b', sets: 3, reps: 100 }])
    expect(t.name).toBe('Workout')
    expect(t.source).toBe('user')
  })

  it('recognises a missing table', () => {
    expect(isMissingTableError({ code: 'PGRST205', message: 'x' })).toBe(true)
    expect(isMissingTableError({ code: '42P01', message: 'x' })).toBe(true)
    expect(isMissingTableError({ status: 404, message: 'x' })).toBe(true)
    // Message text alone is not enough: a missing COLUMN also mentions the schema cache
    expect(isMissingTableError({ code: 'PGRST204', message: "Could not find the 'x' column of 'workout_templates' in the schema cache" })).toBe(false)
    expect(isMissingTableError({ message: "Could not find the table 'public.workout_templates' in the schema cache" })).toBe(false)
    expect(isMissingTableError({ code: '42501', message: 'permission denied' })).toBe(false)
    expect(isMissingTableError(null)).toBe(false)
  })
})

describe('pickNextTemplate', () => {
  const mk = (id: string, name: string, focus: string, last: string | null, position = 0): WorkoutTemplate => ({
    id,
    user_id: 'u',
    name,
    workout_type: 'Strength',
    focus_areas: focus,
    items: [{ lift_id: 'a', sets: 3, reps: 8 }],
    source: 'user',
    position,
    last_used_at: last,
    created_at: '',
    updated_at: '',
  })
  const ts = [mk('1', 'Push', 'Chest,Triceps', '2026-11-30T00:00:00Z'), mk('2', 'Pull', 'Back,Biceps', '2026-11-25T00:00:00Z', 1)]

  it('matches by focus, then name, then least recently used', () => {
    expect(pickNextTemplate(ts, { label: 'x', focuses: ['Triceps', 'Chest'], type: null })?.id).toBe('1')
    expect(pickNextTemplate(ts, { label: 'pull', focuses: ['Calves'], type: null })?.id).toBe('2')
    expect(pickNextTemplate(ts, null)?.id).toBe('2')
    expect(pickNextTemplate([], null)).toBeNull()
    expect(pickNextTemplate([{ ...ts[0], items: [] }], null)).toBeNull()
  })

  it('falls back to lifts for focus areas', () => {
    expect(templateFocuses({ ...ts[0], focus_areas: null }, [lift('a', 'Bench', 'Chest')])).toEqual(['Chest'])
  })
})
