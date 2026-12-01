import { describe, expect, it } from 'vitest'
import type { Log } from '../types/database'
import { EMPTY_HEALTH_FIELDS } from '../health/types'
import type { LoadSummary } from './trainingLoad'
import { computeVerdict, daysLeftInWeek, nextWorkout, trainingRunEndingAt } from './verdict'

// 2026-12-02 is a Wednesday
const TODAY = '2026-12-02'

function log(date: string, workout = 'Push Day', focus: string | null = 'Chest,Triceps'): Log {
  return {
    id: `l-${date}-${workout}`,
    user_id: 'u',
    log_date: date,
    workout,
    workout_type: workout === 'Rest' ? null : 'Strength',
    focus_areas: focus,
    duration: null,
    meal: null,
    notes: null,
    protein_g: null,
    creatine_g: null,
    photo_path: null,
    created_at: `${date}T12:00:00Z`,
    updated_at: `${date}T12:00:00Z`,
    ...EMPTY_HEALTH_FIELDS,
  }
}

const base = { today: TODAY, weeklyGoal: 4, weekStart: 0 as const }
const load = (ratio: number | null, status: LoadSummary['status']): LoadSummary => ({ thisWeek: 10, baseline: 10, ratio, status })

describe('computeVerdict', () => {
  it('rule 1: done when anything is logged today, naming the workout', () => {
    const v = computeVerdict({ ...base, logs: [log(TODAY, 'Pull Day')], readiness: 10 })
    expect(v.kind).toBe('done')
    expect(v.title).toBe('Done for today')
    expect(v.reason).toContain('Pull Day')
  })

  it('rule 1: a rest day today is done and says so', () => {
    const v = computeVerdict({ ...base, logs: [log(TODAY, 'Rest', null)] })
    expect(v.kind).toBe('done')
    expect(v.reason.toLowerCase()).toContain('rest day')
  })

  it('rule 2: readiness under 25 is a rest day', () => {
    const v = computeVerdict({ ...base, logs: [log('2026-11-28')], readiness: 24 })
    expect(v.kind).toBe('rest')
    expect(v.reason).toContain('24')
  })

  it('rule 2: readiness 25 to 39 is go easy', () => {
    expect(computeVerdict({ ...base, logs: [], readiness: 25 }).kind).toBe('go-easy')
    expect(computeVerdict({ ...base, logs: [], readiness: 39 }).kind).toBe('go-easy')
  })

  it('rule 2: readiness 40 does not trigger recovery rules', () => {
    expect(computeVerdict({ ...base, logs: [log('2026-11-30')], readiness: 40 }).kind).not.toBe('rest')
  })

  it('rule 2: under 5 hours of sleep is go easy and names the hours', () => {
    const v = computeVerdict({ ...base, logs: [], sleepHours: 4.4 })
    expect(v.kind).toBe('go-easy')
    expect(v.reason).toContain('4.4')
  })

  it('rule 2 beats rule 5: low readiness wins over a goal you are behind on', () => {
    const v = computeVerdict({ ...base, today: '2026-12-05', logs: [], readiness: 30 })
    expect(v.kind).toBe('go-easy')
  })

  it('rule 3: ramping load is go easy with the ratio', () => {
    const v = computeVerdict({ ...base, logs: [log('2026-12-01')], load: load(1.74, 'ramping') })
    expect(v.kind).toBe('go-easy')
    expect(v.reason).toContain('1.7×')
    expect(v.reason).toContain('4-week average')
  })

  it('rule 3: steady load does not trigger', () => {
    expect(computeVerdict({ ...base, logs: [log('2026-12-01')], load: load(1.1, 'steady') }).kind).not.toBe('go-easy')
  })

  it('rule 4: three training days in a row ending yesterday is go easy', () => {
    const logs = [log('2026-12-01'), log('2026-11-30'), log('2026-11-29')]
    const v = computeVerdict({ ...base, logs })
    expect(v.kind).toBe('go-easy')
    expect(v.reason).toContain('3 days in a row')
  })

  it('rule 4: rest days break the run', () => {
    expect(trainingRunEndingAt([log('2026-12-01'), log('2026-11-30', 'Rest', null), log('2026-11-29')], '2026-12-01')).toBe(1)
  })

  it('rule 4: a run that ended before yesterday does not count', () => {
    const logs = [log('2026-11-30'), log('2026-11-29'), log('2026-11-28')]
    expect(computeVerdict({ ...base, weeklyGoal: 7, logs }).kind).not.toBe('go-easy')
  })

  it('rule 5: behind on the weekly goal with no days to spare is train hard', () => {
    // Saturday, 1 day left (today), 3 of 4 done
    const v = computeVerdict({ ...base, today: '2026-12-05', logs: [log('2026-12-02'), log('2026-12-03'), log('2026-12-04', 'Leg Day', 'Legs')] })
    expect(v.kind).toBe('go-easy') // 3 days in a row ending yesterday wins first
    const v2 = computeVerdict({ ...base, today: '2026-12-05', logs: [log('2026-12-01'), log('2026-12-03'), log('2026-12-04', 'Leg Day', 'Legs')] })
    expect(v2.kind).toBe('train-hard')
    expect(v2.reason).toBe('You need 1 more session in 1 day to hit your goal.')
  })

  it('rule 5: counts remaining sessions against days left, plural', () => {
    // Friday: 2 days left (Fri, Sat), 2 of 4 -> need 2 in 2 days
    const v = computeVerdict({ ...base, today: '2026-12-04', logs: [log('2026-11-30'), log('2026-12-02')] })
    expect(v.kind).toBe('train-hard')
    expect(v.reason).toContain('2 more sessions in 2 days')
  })

  it('rule 5: a goal that can no longer be reached says so instead of an impossible count', () => {
    // Friday: 2 days left, 1 of 4 done -> 3 needed in 2 days
    const v = computeVerdict({ ...base, today: '2026-12-04', logs: [log('2026-11-30')] })
    expect(v.kind).toBe('train-hard')
    expect(v.reason).toBe('Goal is out of reach this week. 2 days left, make them count.')
  })

  it('rule 5: goal hit is go easy when recovery is fine or unknown', () => {
    const logs = [log('2026-11-29'), log('2026-11-30', 'Rest', null), log('2026-12-01', 'Leg Day', 'Legs'), log('2026-11-28')]
    const v = computeVerdict({ ...base, weeklyGoal: 3, logs })
    expect(v.kind).toBe('go-easy')
    expect(v.reason).toContain('Weekly goal hit')
  })

  it('rule 5: goal hit with low-ish recovery is a rest day', () => {
    const logs = [log('2026-11-29'), log('2026-12-01', 'Leg Day', 'Legs')]
    const v = computeVerdict({ ...base, weeklyGoal: 2, logs, readiness: 55 })
    expect(v.kind).toBe('rest')
  })

  it('rule 5 honours Monday week start', () => {
    expect(daysLeftInWeek('2026-12-06', 1)).toBe(1) // Sunday is the last day
    expect(daysLeftInWeek('2026-12-06', 0)).toBe(7) // Sunday is the first day
    expect(daysLeftInWeek('2026-12-02', 1)).toBe(5)
  })

  it('rule 6: two or more days since the last session is train hard', () => {
    const v = computeVerdict({ ...base, logs: [log('2026-11-30')], readiness: 70 })
    expect(v.kind).toBe('train-hard')
    expect(v.reason).toContain('2 days since')
  })

  it('rule 6 ignores rest logs when measuring the gap', () => {
    const v = computeVerdict({ ...base, logs: [log('2026-11-29'), log('2026-12-01', 'Rest', null)] })
    expect(v.kind).toBe('train-hard')
    expect(v.reason).toContain('3 days since')
  })

  it('rule 7: trained yesterday, on pace, is plain train', () => {
    const v = computeVerdict({ ...base, logs: [log('2026-12-01')] })
    expect(v.kind).toBe('train')
    expect(v.reason).toBe('1 of 4 sessions this week. A normal session fits today.')
  })

  it('new user with no data is train with a friendly reason and only the week factor', () => {
    const v = computeVerdict({ ...base, logs: [] })
    expect(v.kind).toBe('train')
    expect(v.reason).toContain('first session')
    expect(v.factors).toEqual([{ label: 'Week', value: '0/4', tone: 'neutral' }])
  })

  it('factors omit missing data and cap at four', () => {
    const none = computeVerdict({ ...base, logs: [log('2026-12-01')] })
    expect(none.factors.map((f) => f.label)).toEqual(['Week'])
    const all = computeVerdict({ ...base, logs: [log('2026-12-01')], readiness: 72, sleepHours: 7.14, load: load(1.06, 'steady'), restingHrDelta: 4 })
    expect(all.factors).toHaveLength(4)
    expect(all.factors.map((f) => `${f.label} ${f.value}`)).toEqual(['Readiness 72', 'Sleep 7.1h', 'Load 1.1×', 'Week 1/4'])
  })

  it('factor tones follow the data', () => {
    const v = computeVerdict({ ...base, logs: [log('2026-12-01')], readiness: 35, sleepHours: 6 })
    expect(v.factors[0].tone).toBe('bad')
    expect(v.factors[1].tone).toBe('warn')
  })

  it('load with no baseline shows no load factor', () => {
    const v = computeVerdict({ ...base, logs: [log('2026-12-01')], load: load(null, 'building') })
    expect(v.factors.some((f) => f.label === 'Load')).toBe(false)
  })
})

describe('nextWorkout', () => {
  const push = (d: string) => log(d, 'Push Day', 'Chest,Shoulders,Triceps')
  const pull = (d: string) => log(d, 'Pull Day', 'Back,Biceps')
  const legs = (d: string) => log(d, 'Leg Day', 'Legs,Quads')

  it('picks the usual split done least recently', () => {
    const logs = [push('2026-12-01'), legs('2026-11-30'), pull('2026-11-29'), push('2026-11-28'), legs('2026-11-27'), pull('2026-11-26')]
    expect(nextWorkout(logs)?.label).toBe('Pull Day')
  })

  it('is null without a usual rotation', () => {
    expect(nextWorkout([])).toBeNull()
    expect(nextWorkout([push('2026-12-01'), pull('2026-11-30')])).toBeNull()
  })

  it('ignores rest logs and free-text sessions', () => {
    const logs = [log('2026-12-01', 'Rest', null), log('2026-11-30', 'Run', null), log('2026-11-29', 'Run', null)]
    expect(nextWorkout(logs)).toBeNull()
  })
})
