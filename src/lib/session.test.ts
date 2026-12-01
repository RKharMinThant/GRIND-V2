import { describe, expect, it } from 'vitest'
import type { LiftHistoryPoint } from './overload'
import {
  addLiftToDraft,
  addSet,
  adjustRest,
  applyLiftEdit,
  cleanNumberInput,
  buildLiftSaves,
  canTick,
  clearDraft,
  createDraft,
  draftKey,
  durationLabel,
  finishDraft,
  formatClock,
  formatLastTime,
  isDumbbell,
  isStale,
  liftBlock,
  loadDraft,
  removeLastSet,
  removeLiftFromDraft,
  restRemainingMs,
  restSecondsFor,
  saveDraft,
  sessionDurationMin,
  sessionFocusAreas,
  sessionPrs,
  sessionTitle,
  sessionTotals,
  skipRest,
  suggestNext,
  toggleSet,
  toNum,
  updateSet,
  DRAFT_STALE_MS,
} from './session'
import type { TrackedLift, WorkoutTemplate } from '../types/database'

function lift(id: string, name: string, group: string, sets: [number, number][], unit: 'kg' | 'lb' = 'kg'): TrackedLift {
  const sets_detail = sets.map(([reps, weight]) => ({ reps, weight }))
  return {
    id,
    user_id: 'u',
    muscle_group: group,
    exercise_name: name,
    sets: sets_detail.length,
    reps: sets_detail[0]?.reps ?? 0,
    weight: sets_detail[0]?.weight ?? 0,
    unit,
    sets_detail,
    prev_sets: null,
    prev_reps: null,
    prev_weight: null,
    prev_sets_detail: null,
    sort_order: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

const bench = lift('b', 'Bench Press', 'Chest', [[8, 80], [8, 80], [8, 80]])
const curl = lift('c', 'Dumbbell Curl', 'Biceps', [[10, 14], [10, 14], [9, 14]])

function memoryStorage() {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  }
}

describe('isDumbbell', () => {
  it('detects dumbbell and db', () => {
    expect(isDumbbell('Incline Dumbbell Press')).toBe(true)
    expect(isDumbbell('DB Row')).toBe(true)
    expect(isDumbbell('Incline db press')).toBe(true)
    expect(isDumbbell('Bench Press')).toBe(false)
    expect(isDumbbell('Deadbug')).toBe(false)
  })
})

describe('suggestNext', () => {
  it('adds 2.5 kg to a barbell lift when every set hit the template reps', () => {
    const s = suggestNext({ last: bench.sets_detail, unit: 'kg', name: bench.exercise_name, targetSets: 3, targetReps: 8 })
    expect(s.progressed).toBe(true)
    expect(s.sets.map((x) => x.weight)).toEqual([82.5, 82.5, 82.5])
    expect(s.reason).toBe('All reps hit last time → +2.5 kg')
  })

  it('adds 5 lb for pounds and 1 kg / 2.5 lb for dumbbells', () => {
    const lb = suggestNext({ last: [{ reps: 5, weight: 135 }], unit: 'lb', name: 'Squat', targetReps: 5 })
    expect(lb.sets[0].weight).toBe(140)
    const db = suggestNext({ last: [{ reps: 10, weight: 20 }], unit: 'kg', name: 'Dumbbell Curl', targetReps: 10 })
    expect(db.sets[0].weight).toBe(21)
    const dbLb = suggestNext({ last: [{ reps: 10, weight: 40 }], unit: 'lb', name: 'DB Press', targetReps: 10 })
    expect(dbLb.sets[0].weight).toBe(42.5)
  })

  it('repeats the weight when any set missed the target', () => {
    const s = suggestNext({ last: [{ reps: 8, weight: 80 }, { reps: 8, weight: 80 }, { reps: 6, weight: 80 }], unit: 'kg', name: 'Bench Press', targetReps: 8 })
    expect(s.progressed).toBe(false)
    expect(s.sets.every((x) => x.weight === 80)).toBe(true)
    expect(s.reason).toBe('Missed reps last time → repeat 80 kg')
  })

  it('without a template, the target is the first set of last time', () => {
    expect(suggestNext({ last: [{ reps: 8, weight: 60 }, { reps: 8, weight: 60 }, { reps: 8, weight: 60 }], unit: 'kg', name: 'Row' }).progressed).toBe(true)
    expect(suggestNext({ last: [{ reps: 10, weight: 60 }, { reps: 9, weight: 60 }, { reps: 8, weight: 60 }], unit: 'kg', name: 'Row' }).progressed).toBe(false)
  })

  it('keeps per-set weights and bumps each', () => {
    const s = suggestNext({ last: [{ reps: 5, weight: 60 }, { reps: 5, weight: 80 }], unit: 'kg', name: 'Squat', targetReps: 5 })
    expect(s.sets.map((x) => x.weight)).toEqual([62.5, 82.5])
  })

  it('uses the template set count, repeating the last set shape', () => {
    const s = suggestNext({ last: [{ reps: 8, weight: 50 }, { reps: 8, weight: 50 }], unit: 'kg', name: 'Row', targetSets: 4, targetReps: 8 })
    expect(s.sets).toHaveLength(4)
  })

  it('handles no history and bodyweight', () => {
    const first = suggestNext({ last: [], unit: 'kg', name: 'Dip', targetSets: 3, targetReps: 10 })
    expect(first.sets).toEqual([{ reps: 10, weight: 0 }, { reps: 10, weight: 0 }, { reps: 10, weight: 0 }])
    expect(first.progressed).toBe(false)
    const bw = suggestNext({ last: [{ reps: 12, weight: 0 }], unit: 'kg', name: 'Pull-up', targetReps: 10 })
    expect(bw.sets[0].weight).toBe(0)
    expect(bw.progressed).toBe(false)
  })
})

describe('rest timer', () => {
  it('chooses 120 s for compounds and 90 s for isolation', () => {
    expect(restSecondsFor('Back Squat')).toBe(120)
    expect(restSecondsFor('Barbell Row')).toBe(120)
    expect(restSecondsFor('Lat Pulldown')).toBe(120)
    expect(restSecondsFor('EZ-Bar Curl')).toBe(90)
    expect(restSecondsFor('Triceps Pushdown')).toBe(90)
    expect(restSecondsFor('Lateral Raise')).toBe(90)
    expect(restSecondsFor('Overhead Triceps Extension')).toBe(90)
  })

  it('ticking a set starts a timestamp-based timer; unticking leaves it', () => {
    let d = createDraft({ now: 1000, date: '2026-12-01', template: null, lifts: [bench] })
    const l = d.lifts[0]
    d = toggleSet(d, l.key, l.sets[0].id, 5000)
    expect(d.lifts[0].sets[0].done).toBe(true)
    expect(d.rest).toMatchObject({ endsAt: 5000 + 120_000, total: 120, liftKey: l.key })
    expect(restRemainingMs(d.rest!, 65_000)).toBe(60_000)
    expect(restRemainingMs(d.rest!, 999_999)).toBe(0)
    const before = d.rest
    d = toggleSet(d, l.key, l.sets[0].id, 6000)
    expect(d.lifts[0].sets[0].done).toBe(false)
    expect(d.rest).toBe(before)
  })

  it('adjusts by 15 s, never into the past, and skips', () => {
    let d = createDraft({ now: 0, date: 'd', template: null, lifts: [bench] })
    d = toggleSet(d, d.lifts[0].key, d.lifts[0].sets[0].id, 0)
    d = adjustRest(d, 15, 10_000)
    expect(d.rest!.endsAt).toBe(135_000)
    expect(d.rest!.total).toBe(135)
    d = adjustRest(d, -15, 10_000)
    d = adjustRest(d, -15, 10_000)
    expect(d.rest!.endsAt).toBe(105_000)
    const near = adjustRest({ ...d, rest: { ...d.rest!, endsAt: 12_000 } }, -15, 10_000)
    expect(near.rest!.endsAt).toBe(10_000)
    expect(skipRest(d, 11_000).rest).toBeNull()
  })

  it('formats clocks', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(65_000)).toBe('1:05')
    expect(formatClock(3_725_000)).toBe('1:02:05')
    expect(formatClock(1_200, 'down')).toBe('0:02')
  })
})

describe('draft building and editing', () => {
  const template: WorkoutTemplate = {
    id: 't1',
    user_id: 'u',
    name: 'Push day',
    workout_type: 'Strength',
    focus_areas: 'Chest,Triceps',
    items: [{ lift_id: 'b', sets: 4, reps: 8 }, { lift_id: 'gone', sets: 3, reps: 10 }, { lift_id: 'c', sets: 3, reps: 10 }],
    source: 'user',
    position: 0,
    last_used_at: null,
    created_at: '',
    updated_at: '',
  }

  it('builds one block per template lift, skipping missing lifts, prefilled from the suggestion', () => {
    const d = createDraft({ now: 1, date: '2026-12-01', template, lifts: [bench, curl] })
    expect(d.name).toBe('Push day')
    expect(d.lifts.map((l) => l.name)).toEqual(['Bench Press', 'Dumbbell Curl'])
    expect(d.lifts[0].sets).toHaveLength(4)
    expect(d.lifts[0].sets[0]).toMatchObject({ weight: '82.5', reps: '8', done: false })
    // curl last time was 10, 10, 9 and the template wants 10: missed, so repeat
    expect(d.lifts[1].suggestion.progressed).toBe(false)
    expect(d.lifts[1].sets[0].weight).toBe('14')
  })

  it('falls back to history when a lift has no current sets', () => {
    const empty = { ...bench, sets_detail: [], sets: 0, reps: 0, weight: 0 }
    const hist: LiftHistoryPoint[] = [
      { id: 'h', lift_id: 'b', sets_detail: [{ reps: 5, weight: 100 }], unit: 'kg', volume: 500, recorded_at: '2026-11-01T10:00:00Z' },
    ]
    expect(liftBlock(empty, { history: hist }).last).toEqual([{ reps: 5, weight: 100 }])
  })

  it('edits sets, adds and removes sets and lifts', () => {
    let d = createDraft({ now: 1, date: 'd', template: null, lifts: [bench] })
    const key = d.lifts[0].key
    d = updateSet(d, key, d.lifts[0].sets[0].id, { weight: '85' }, 2)
    expect(d.lifts[0].sets[0].weight).toBe('85')
    expect(d.updatedAt).toBe(2)
    d = addSet(d, key, 3)
    expect(d.lifts[0].sets).toHaveLength(4)
    d = removeLastSet(d, key, 4)
    d = removeLastSet(d, key, 4)
    d = removeLastSet(d, key, 4)
    d = removeLastSet(d, key, 4)
    expect(d.lifts[0].sets).toHaveLength(1)
    d = addLiftToDraft(d, curl, undefined, 5)
    expect(d.lifts).toHaveLength(2)
    expect(addLiftToDraft(d, curl, undefined, 6).lifts).toHaveLength(2)
    d = toggleSet(d, d.lifts[1].key, d.lifts[1].sets[0].id, 7)
    expect(d.rest).not.toBeNull()
    d = removeLiftFromDraft(d, d.lifts[1].key, 8)
    expect(d.lifts).toHaveLength(1)
    expect(d.rest).toBeNull()
  })

  it('cannot tick a set with no reps', () => {
    let d = createDraft({ now: 1, date: 'd', template: null, lifts: [bench] })
    const key = d.lifts[0].key
    const id = d.lifts[0].sets[0].id
    d = updateSet(d, key, id, { reps: '' }, 2)
    expect(canTick(d.lifts[0].sets[0])).toBe(false)
    expect(toggleSet(d, key, id, 3).lifts[0].sets[0].done).toBe(false)
  })
})

describe('totals and saving', () => {
  function tickedDraft() {
    let d = createDraft({ now: 0, date: '2026-12-01', template: null, lifts: [bench, curl] })
    d = toggleSet(d, d.lifts[0].key, d.lifts[0].sets[0].id, 1)
    d = toggleSet(d, d.lifts[0].key, d.lifts[0].sets[1].id, 2)
    return d
  }

  it('counts only ticked sets', () => {
    const d = tickedDraft()
    // 2 sets of 8 x 82.5
    expect(sessionTotals(d, 'kg')).toEqual({ sets: 2, volume: 1320, lifts: 1 })
    expect(sessionFocusAreas(d)).toEqual(['Chest'])
    expect(sessionTitle(d)).toBe('Bench Press')
  })

  it('converts volume for another display unit', () => {
    const d = tickedDraft()
    expect(sessionTotals(d, 'lb').volume).toBeGreaterThan(2900)
  })

  it('builds one save per lift with ticked sets and drops unticked sets', () => {
    const saves = buildLiftSaves(tickedDraft())
    expect(saves).toHaveLength(1)
    expect(saves[0].input.sets_detail).toEqual([{ reps: 8, weight: 82.5 }, { reps: 8, weight: 82.5 }])
    expect(saves[0].input).toMatchObject({ muscle_group: 'Chest', exercise_name: 'Bench Press', unit: 'kg' })
  })

  it('titles multi-lift ad-hoc sessions by muscle group', () => {
    let d = tickedDraft()
    d = toggleSet(d, d.lifts[1].key, d.lifts[1].sets[0].id, 3)
    expect(sessionTitle(d)).toBe('Chest · Biceps')
  })

  it('finishes with a frozen duration, using last activity for a stale draft', () => {
    const d = tickedDraft()
    const done = finishDraft(d, 45 * 60_000)
    expect(sessionDurationMin(done, 99_999_999)).toBe(45)
    const stale = finishDraft({ ...d, updatedAt: 30 * 60_000 }, DRAFT_STALE_MS + 31 * 60_000)
    expect(isStale(d, DRAFT_STALE_MS + 10)).toBe(true)
    expect(stale.endedAt).toBe(30 * 60_000)
    expect(durationLabel(80)).toBe('1h 20m')
    expect(durationLabel(45)).toBe('45m')
    expect(durationLabel(60)).toBe('1h')
    expect(durationLabel(0)).toBeNull()
  })

  it('finds PRs against history and never counts a first entry', () => {
    const d = tickedDraft()
    const key = d.lifts[0].liftId
    const hist = (weight: number): LiftHistoryPoint => ({
      id: 'x',
      lift_id: key,
      sets_detail: [{ reps: 8, weight }, { reps: 8, weight }],
      unit: 'kg',
      volume: 16 * weight,
      recorded_at: '2026-11-01T10:00:00Z',
    })
    expect(sessionPrs(d, { [key]: [hist(70)] })[0]).toMatchObject({ liftName: 'Bench Press' })
    expect(sessionPrs(d, { [key]: [hist(70)] })[0].kinds).toContain('oneRepMax')
    expect(sessionPrs(d, { [key]: [hist(90)] })).toEqual([])
    expect(sessionPrs(d, {})).toEqual([])
  })

  it('formats last time and parses numbers', () => {
    expect(formatLastTime([{ reps: 8, weight: 90 }, { reps: 8, weight: 90 }, { reps: 6, weight: 90 }])).toBe('90 × 8 · 8 · 6')
    expect(formatLastTime([{ reps: 10, weight: 60 }, { reps: 8, weight: 70 }])).toBe('60 × 10  ·  70 × 8')
    expect(formatLastTime([{ reps: 12, weight: 0 }])).toBe('12')
    expect(toNum('92,5')).toBe(92.5)
    expect(toNum('')).toBe(0)
    expect(toNum('abc')).toBe(0)
  })
})

describe('draft persistence', () => {
  it('round-trips through storage, scoped by user', () => {
    const st = memoryStorage()
    const d = toggleSet(createDraft({ now: 5, date: '2026-12-01', template: null, lifts: [bench] }), 'x', 'y', 6)
    saveDraft('u1', d, st)
    expect(st.getItem(draftKey('u1'))).not.toBeNull()
    expect(loadDraft('u2', st)).toBeNull()
    expect(loadDraft('u1', st)).toEqual(d)
    clearDraft('u1', st)
    expect(loadDraft('u1', st)).toBeNull()
  })

  it('keeps the save progress (log id, saved flag, saved lifts) across a reload', () => {
    const st = memoryStorage()
    const d = { ...createDraft({ now: 5, date: '2026-12-01', template: null, lifts: [bench] }), logId: 'log-1', logSaved: true, savedLiftIds: ['a'] }
    saveDraft('u1', d, st)
    expect(loadDraft('u1', st)).toMatchObject({ logId: 'log-1', logSaved: true, savedLiftIds: ['a'] })
  })

  it('falls back to the local date of startedAt, not the UTC date', () => {
    const st = memoryStorage()
    const d = createDraft({ now: 5, date: '2026-12-01', template: null, lifts: [] })
    const { date: _date, ...rest } = d
    const startedAt = new Date(2026, 11, 1, 23, 30).getTime() // late evening local time
    st.setItem(draftKey('u'), JSON.stringify({ ...rest, startedAt }))
    expect(loadDraft('u', st)?.date).toBe('2026-12-01')
  })

  it('treats garbage as no draft and never throws', () => {
    const st = memoryStorage()
    st.setItem(draftKey('u'), '{nope')
    expect(loadDraft('u', st)).toBeNull()
    st.setItem(draftKey('u'), JSON.stringify({ v: 2 }))
    expect(loadDraft('u', st)).toBeNull()
    const throwing = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(loadDraft('u', throwing)).toBeNull()
    expect(() => saveDraft('u', createDraft({ now: 1, date: 'd', template: null, lifts: [] }), throwing)).not.toThrow()
    expect(() => clearDraft('u', throwing)).not.toThrow()
    expect(loadDraft('u', null)).toBeNull()
  })
})

describe('applyLiftEdit', () => {
  const ramp = [
    { reps: 8, weight: 60 },
    { reps: 6, weight: 80 },
    { reps: 4, weight: 100 },
  ]
  const base = { sets: '3', reps: '8', weight: '100' }

  it('keeps a ramp intact when nothing was edited', () => {
    expect(applyLiftEdit(ramp, base, base)).toEqual(ramp)
  })

  it('applies only the edited field', () => {
    expect(applyLiftEdit(ramp, { ...base, reps: '10' }, base)).toEqual([
      { reps: 10, weight: 60 },
      { reps: 10, weight: 80 },
      { reps: 10, weight: 100 },
    ])
    expect(applyLiftEdit(ramp, { ...base, weight: '90' }, base).map((s) => [s.reps, s.weight])).toEqual([
      [8, 90],
      [6, 90],
      [4, 90],
    ])
  })

  it('grows and shrinks the set count using the last set as the template', () => {
    expect(applyLiftEdit(ramp, { ...base, sets: '4' }, base)).toHaveLength(4)
    expect(applyLiftEdit(ramp, { ...base, sets: '4' }, base)[3]).toEqual({ reps: 4, weight: 100 })
    expect(applyLiftEdit(ramp, { ...base, sets: '2' }, base)).toEqual(ramp.slice(0, 2))
  })
})

describe('cleanNumberInput', () => {
  it('keeps one decimal point', () => {
    expect(cleanNumberInput('92..5', true)).toBe('92.5')
    expect(cleanNumberInput('9,25', true)).toBe('9.25')
    expect(cleanNumberInput('a1b2', false)).toBe('12')
  })
})
