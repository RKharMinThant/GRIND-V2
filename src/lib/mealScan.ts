import { invokeFunction, type FunctionErrorPayload } from './invokeFunction'
import { blobToBase64 } from './mealPhoto'
import type { MealItemInput } from '../types/database'

export type ScanConfidence = 'low' | 'medium' | 'high'

export type ScanResult = {
  items: (MealItemInput & { grams: number; fiber_g: number })[]
  confidence: ScanConfidence
  model: string
}

export type ScanErrorCode =
  | 'daily_limit'
  | 'busy'
  | 'not_configured'
  | 'upstream'
  | 'no_key'
  | 'bad_key'
  | 'region'
  | 'agents_not_allowed'
  | 'not_food'
  | 'image_too_large'
  | 'invalid_request'

export const SCAN_MESSAGES: Record<ScanErrorCode, string> = {
  daily_limit: 'Daily scan limit reached. Try again later, or add the meal by hand.',
  busy: 'Your Gemini quota is used up for now. Try again later, or add the meal by hand.',
  not_configured: 'Photo scanning is not set up yet. Add the meal by hand for now.',
  upstream: "Couldn't read that photo. Try again, or add the meal by hand.",
  no_key: 'Add your Gemini API key in Settings to scan meal photos.',
  bad_key: 'Your Gemini key was rejected. Check it in Settings.',
  region: "Gemini's free tier isn't available in your region. Use a paid key, or add the meal by hand.",
  agents_not_allowed: 'Photo scanning is only available in the GRIND app.',
  not_food: "That doesn't look like food. Try another photo, or add the meal by hand.",
  image_too_large: 'That photo is too large to scan. Try again with a smaller one.',
  invalid_request: "That photo can't be scanned. Try another one.",
}

/** An error with a stable `code` and a message that is safe to show. */
export class MealScanError extends Error {
  readonly code: ScanErrorCode
  constructor(code: ScanErrorCode) {
    super(SCAN_MESSAGES[code])
    this.name = 'MealScanError'
    this.code = code
  }
}

const isCode = (v: unknown): v is ScanErrorCode => typeof v === 'string' && v in SCAN_MESSAGES

/**
 * Sends a (compressed) meal photo to the meal-scan function and returns the estimated items.
 * Throws MealScanError (with a friendly message) for every known failure, including a photo with no food.
 */
export async function scanMeal(blob: Blob, note?: string): Promise<ScanResult> {
  const mime = blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
  const body = { image_base64: await blobToBase64(blob), mime_type: mime, note: note?.trim().slice(0, 300) || undefined }
  const data = await invokeFunction<ScanResult & { not_food?: boolean }>('meal-scan', body, {
    offline: "Couldn't reach GRIND. Check your connection and try again.",
    describe: () => SCAN_MESSAGES.upstream,
    map: (_status: number, payload: FunctionErrorPayload) => (isCode(payload?.error) ? new MealScanError(payload.error) : null),
  })
  if (data.not_food) throw new MealScanError('not_food')
  return data
}

/**
 * Makes one tiny Gemini call with the key already stored for the user, to confirm it works.
 * Resolves null when the key works, otherwise a message that is safe to show.
 */
export async function verifyGeminiKey(): Promise<string | null> {
  try {
    await invokeFunction<{ ok: true }>('meal-scan', { action: 'verify' }, {
      offline: "Couldn't reach GRIND. Check your connection and try again.",
      describe: () => SCAN_MESSAGES.upstream,
      map: (_status: number, payload: FunctionErrorPayload) => (isCode(payload?.error) ? new MealScanError(payload.error) : null),
    })
    return null
  } catch (e) {
    return e instanceof Error ? e.message : SCAN_MESSAGES.upstream
  }
}
