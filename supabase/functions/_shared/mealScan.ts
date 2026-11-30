// Pure helpers for the meal-scan Edge Function: pulling the model's text out of a response whose
// shape isn't documented, stripping code fences, clamping numbers to the database ranges, and
// sniffing image bytes. No Deno APIs, so vitest can run it.

export type ScanItem = {
  name: string
  grams: number
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number
}

export const MAX_SCAN_ITEMS = 20
export const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024
export const MAX_NOTE_CHARS = 300

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Text pieces of a content list: items of type 'text' with a string `text`. */
function textsOf(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  return list.flatMap((c) => (isObj(c) && c.type === 'text' && typeof c.text === 'string' && c.text ? [c.text] : []))
}

/**
 * The model's final text. Reads `steps` of type 'model_output' only (user_input steps echo the prompt
 * and thought steps carry summaries) and takes the LAST text; else top-level `outputs` of type
 * 'text'; else the older generateContent shape. Returns null when none matches (the caller logs
 * the top-level key names). `output_text` is an SDK accessor, accepted if present.
 */
export function extractModelText(body: unknown): string | null {
  if (!isObj(body)) return null
  if (typeof body.output_text === 'string' && body.output_text) return body.output_text
  if (Array.isArray(body.steps)) {
    const texts = body.steps.flatMap((s) => (isObj(s) && s.type === 'model_output' ? textsOf(s.content) : []))
    if (texts.length) return texts[texts.length - 1]
  }
  const outputs = textsOf(body.outputs)
  if (outputs.length) return outputs[outputs.length - 1]
  const candidates = body.candidates
  if (Array.isArray(candidates) && isObj(candidates[0])) {
    const content = candidates[0].content
    const parts = isObj(content) ? content.parts : null
    if (Array.isArray(parts)) {
      const text = parts.map((p) => (isObj(p) && typeof p.text === 'string' ? p.text : '')).join('')
      if (text) return text
    }
  }
  return null
}

/** Removes a ```json fence if the model added one, then trims. */
export function stripCodeFences(text: string): string {
  const t = text.trim()
  const m = t.match(/^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/)
  return (m ? m[1] : t).trim()
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const round1 = (n: number) => Math.round(n * 10) / 10

/** Strips control characters (including NUL), trims, and cuts to `max` code points so an emoji is never split. */
export function cleanName(s: string, max: number): string {
  const noControls = Array.from(s, (ch) => {
    const c = ch.codePointAt(0) as number
    return c <= 0x1f || c === 0x7f ? ' ' : ch
  }).join('')
  return Array.from(noControls.replace(/ {2,}/g, ' ').trim()).slice(0, max).join('').trim()
}

/** Clamps a number into [lo, hi] and rounds to 0.1; non-finite becomes 0. */
export function clampNum(v: number, hi: number, lo = 0): number {
  return round1(clamp(Number.isFinite(v) ? v : 0, lo, hi))
}

/** Clamps one parsed item to the meal_items column ranges. Returns null when it has no name. */
export function clampItem(i: ScanItem): ScanItem | null {
  const name = cleanName(i.name, 120)
  if (!name) return null
  const n = (v: number, hi: number) => clampNum(v, hi)
  return {
    name,
    grams: n(i.grams, 5000),
    kcal: n(i.kcal, 10000),
    protein_g: n(i.protein_g, 1000),
    carbs_g: n(i.carbs_g, 1000),
    fat_g: n(i.fat_g, 1000),
    fiber_g: n(i.fiber_g, 1000),
  }
}

export type SniffedMealImage = 'image/jpeg' | 'image/webp'

export function sniffMealImage(b: Uint8Array): SniffedMealImage | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  ) {
    return 'image/webp'
  }
  return null
}

/** Upper bound on decoded bytes for a base64 string of this length. */
export const base64DecodedSize = (len: number): number => Math.floor((len * 3) / 4)

/** The payload claims of a JWT (already verified by the gateway), or null. Never throws. */
export function jwtClaims(authorization: string | null): Record<string, unknown> | null {
  const token = authorization?.replace(/^Bearer\s+/i, '')
  const part = token?.split('.')[1]
  if (!part) return null
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')
    const parsed = JSON.parse(atob(b64))
    return isObj(parsed) ? parsed : null
  } catch {
    return null
  }
}

export type GeminiFailure = { error: 'bad_key' | 'region' | 'busy' | 'upstream'; status: 400 | 502 | 503 }

/**
 * Maps a failed Gemini call to our error. Reads the body only to classify it; nothing from it is
 * returned or logged. The user's own key is the one that failed, so a bad key or a blocked region
 * is theirs to fix (400), a quota hit is a retry later (503), anything else is ours (502).
 */
export function classifyGeminiFailure(status: number, bodyText: string): GeminiFailure {
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(bodyText)) return { error: 'busy', status: 503 }
  if (/FAILED_PRECONDITION|User location is not supported/i.test(bodyText)) return { error: 'region', status: 400 }
  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|API key expired|PERMISSION_DENIED/i.test(bodyText)
  ) {
    return { error: 'bad_key', status: 400 }
  }
  return { error: 'upstream', status: 502 }
}
