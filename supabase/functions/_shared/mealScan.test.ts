import { describe, expect, it } from 'vitest'
import { classifyGeminiFailure, cleanName, clampItem, extractModelText, jwtClaims, sniffMealImage, stripCodeFences } from './mealScan'

describe('extractModelText', () => {
  it('prefers output_text', () => {
    expect(extractModelText({ output_text: 'a', outputs: [{ type: 'text', text: 'b' }] })).toBe('a')
  })
  it('reads only model_output steps and takes the last text', () => {
    const body = {
      steps: [
        { type: 'user_input', content: [{ type: 'text', text: 'PROMPT ECHO' }, { type: 'image', data: 'x' }] },
        { type: 'thought', summary: [{ type: 'text', text: 'thinking' }] },
        { type: 'model_output', content: [{ type: 'text', text: 'first' }] },
        { type: 'model_output', content: [{ type: 'text', text: '{"items":[]}' }] },
      ],
    }
    expect(extractModelText(body)).toBe('{"items":[]}')
    expect(extractModelText({ steps: [{ type: 'user_input', content: [{ type: 'text', text: 'echo' }] }] })).toBeNull()
  })
  it('accepts top-level outputs of type text', () => {
    expect(extractModelText({ outputs: [{ type: 'thought' }, { type: 'text', text: 'hi' }] })).toBe('hi')
  })
  it('falls back to generateContent', () => {
    expect(extractModelText({ candidates: [{ content: { parts: [{ text: '{' }, { text: '}' }] } }] })).toBe('{}')
  })
  it('returns null when nothing matches', () => {
    expect(extractModelText({ foo: 1 })).toBeNull()
    expect(extractModelText(null)).toBeNull()
  })
})

describe('stripCodeFences', () => {
  it('strips fences', () => {
    expect(stripCodeFences('```json\n{"a":1}\n```')).toBe('{"a":1}')
    expect(stripCodeFences('  {"a":1} ')).toBe('{"a":1}')
  })
})

describe('clampItem', () => {
  it('clamps and drops empty names', () => {
    expect(clampItem({ name: ' ', grams: 1, kcal: 1, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 })).toBeNull()
    expect(clampItem({ name: 'x'.repeat(200), grams: 9999, kcal: -5, protein_g: 5000, carbs_g: NaN, fat_g: 1.26, fiber_g: 0 })).toEqual({
      name: 'x'.repeat(120), grams: 5000, kcal: 0, protein_g: 1000, carbs_g: 0, fat_g: 1.3, fiber_g: 0,
    })
  })
})

describe('sniffMealImage', () => {
  it('detects jpeg and webp only', () => {
    expect(sniffMealImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    expect(sniffMealImage(webp)).toBe('image/webp')
    expect(sniffMealImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull()
  })
})

describe('jwtClaims', () => {
  it('reads client_id', () => {
    const payload = btoa(JSON.stringify({ sub: 'u', client_id: 'c' })).replace(/=+$/, '')
    expect(jwtClaims(`Bearer h.${payload}.s`)?.client_id).toBe('c')
    expect(jwtClaims('Bearer garbage')).toBeNull()
    expect(jwtClaims(null)).toBeNull()
  })
})

describe('cleanName', () => {
  it('strips control characters and cuts by code points', () => {
    expect(cleanName('Egg\u0000 \u0007salad\n', 120)).toBe('Egg salad')
    const out = cleanName('ab😀😀😀', 4)
    expect(out).toBe('ab😀😀')
    expect(out).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
  })
})

describe('classifyGeminiFailure', () => {
  it('maps quota to busy', () => {
    expect(classifyGeminiFailure(429, '')).toEqual({ error: 'busy', status: 503 })
    expect(classifyGeminiFailure(400, '{"status":"RESOURCE_EXHAUSTED"}').error).toBe('busy')
  })
  it('maps a region block to region, ahead of the 400 bad key check', () => {
    expect(classifyGeminiFailure(400, '{"error":{"status":"FAILED_PRECONDITION","message":"User location is not supported for the API use."}}')).toEqual({
      error: 'region',
      status: 400,
    })
  })
  it('maps invalid or forbidden keys to bad_key', () => {
    expect(classifyGeminiFailure(400, '{"error":{"message":"API key not valid.","status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}').error).toBe('bad_key')
    expect(classifyGeminiFailure(403, '').error).toBe('bad_key')
    expect(classifyGeminiFailure(401, '').error).toBe('bad_key')
    expect(classifyGeminiFailure(400, 'PERMISSION_DENIED').error).toBe('bad_key')
  })
  it('maps everything else to upstream', () => {
    expect(classifyGeminiFailure(500, 'boom')).toEqual({ error: 'upstream', status: 502 })
    expect(classifyGeminiFailure(400, 'bad request shape').error).toBe('upstream')
  })
})
