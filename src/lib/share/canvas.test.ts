import { describe, expect, it } from 'vitest'
import { ellipsizeWith, wrapLines } from './canvas'

// 10 px per character
const measure = (t: string) => t.length * 10

describe('wrapLines', () => {
  it('keeps a short title on one line', () => expect(wrapLines('LEG DAY', measure, 200, 2)).toEqual(['LEG DAY']))
  it('wraps by words', () => expect(wrapLines('UPPER BODY HYPERTROPHY', measure, 120, 2)).toEqual(['UPPER BODY', 'HYPERTROPHY'].map((l) => l)))
  it('ellipsizes only the end of the last line', () => {
    const lines = wrapLines('UPPER BODY HYPERTROPHY AND MOBILITY FINISHER', measure, 150, 2)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe('UPPER BODY')
    expect(lines[0]).not.toContain('…')
    expect(lines[1].endsWith('…')).toBe(true)
    expect(measure(lines[1])).toBeLessThanOrEqual(150)
  })
  it('handles empty text', () => expect(wrapLines('', measure, 100, 2)).toEqual(['']))
})

describe('ellipsizeWith', () => {
  it('leaves fitting text alone', () => expect(ellipsizeWith(measure, 'abc', 100)).toBe('abc'))
  it('cuts to fit with an ellipsis', () => {
    const t = ellipsizeWith(measure, 'abcdefghijkl', 80)
    expect(t).toBe('abcdefg…')
  })
})
