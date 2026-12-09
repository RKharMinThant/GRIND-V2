import { describe, expect, it } from 'vitest'
import { isShareReady, renderKey } from './renderKey'
import type { CardData, CardStyle } from './types'

const data = { kind: 'age', grindAge: '31.6', realAge: '34.0', gap: '2.4', direction: 'younger', tone: 'accent', gapLabel: '', history: [], dateLabel: '' } as CardData
const base = { data, style: 'sticker' as CardStyle, size: 'story', options: {}, photo: 1 }

describe('renderKey', () => {
  it('is stable for equal inputs', () => expect(renderKey(base)).toBe(renderKey({ ...base, options: {} })))
  it('changes with a hide toggle, style, size and data', () => {
    const k = renderKey(base)
    expect(renderKey({ ...base, options: { hideRealAge: true } })).not.toBe(k)
    expect(renderKey({ ...base, style: 'photo' })).not.toBe(k)
    expect(renderKey({ ...base, size: 'post' })).not.toBe(k)
    expect(renderKey({ ...base, data: { ...data, grindAge: '30.0' } as CardData })).not.toBe(k)
  })
  it('tracks the photo only for the photo style', () => {
    expect(renderKey({ ...base, photo: 2 })).toBe(renderKey(base))
    expect(renderKey({ ...base, style: 'photo', photo: 2 })).not.toBe(renderKey({ ...base, style: 'photo' }))
  })
  it('is empty without data', () => expect(renderKey({ ...base, data: null })).toBe(''))
})

describe('isShareReady', () => {
  const ok = { blobKey: 'k', key: 'k', rendering: false, dataError: false, renderError: false }
  it('needs a matching key and no work in flight', () => {
    expect(isShareReady(ok)).toBe(true)
    expect(isShareReady({ ...ok, blobKey: 'old' })).toBe(false)
    expect(isShareReady({ ...ok, rendering: true })).toBe(false)
    expect(isShareReady({ ...ok, dataError: true })).toBe(false)
    expect(isShareReady({ ...ok, renderError: true })).toBe(false)
    expect(isShareReady({ ...ok, key: '', blobKey: '' })).toBe(false)
  })
})
