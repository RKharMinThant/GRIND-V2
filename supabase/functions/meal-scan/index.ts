// POST { image_base64, mime_type: 'image/jpeg'|'image/webp', note? } (user JWT) → { items, confidence, model }
//   or { items: [], not_food: true, ... } when the photo has no food.
// POST { action: 'verify' } (user JWT) → { ok: true }: one tiny text call with the stored key.
// 400 invalid_request|no_key|bad_key|region · 403 agents_not_allowed · 413 image_too_large
// 429 daily_limit · 503 busy (the user's own Gemini quota) · 502 upstream
//
// Estimates the food in one photo with the CALLER'S OWN Gemini API key (stored encrypted in Supabase
// Vault, read here with the service role only). App users only: agent (OAuth) tokens carry a
// `client_id` claim and estimate food themselves. 50 calls per user per rolling 24 h (meal_scan_take,
// migration 024; verify shares it). Never logs the key, image, note or reply.
import { z } from 'zod'
import { adminClient, requireUser } from '../_shared/clients.ts'
import { json, preflight } from '../_shared/cors.ts'
import {
  base64DecodedSize,
  classifyGeminiFailure,
  clampItem,
  extractModelText,
  jwtClaims,
  MAX_IMAGE_BYTES,
  MAX_NOTE_CHARS,
  MAX_SCAN_ITEMS,
  sniffMealImage,
  stripCodeFences,
} from '../_shared/mealScan.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2.119.2'

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions'
const API_REVISION = '2026-05-20'
const TIMEOUT_MS = 25_000

const PROMPT = `You are a nutrition estimator. Look at the photo and list everything edible or drinkable in it.

- Split each dish into separate, non-overlapping components. A burger is bun, patty, cheese and sauce, not one "burger". Include visible cooking oil, butter, dressings, sauces and toppings as their own items.
- Estimate a realistic weight in grams of the portion actually shown. Use plates, bowls, cutlery, cups and hands for scale.
- Give kcal, protein, carbs, fat and fiber for that portion, not per 100 g. The numbers should be consistent with each other (about 4 kcal per gram of protein or carbs, 9 per gram of fat).
- People under-count oil and sauce, so lean slightly high on those.
- Name items plainly ("Fried egg", "White rice"). Do not claim a brand unless its label is clearly visible.
- If the user wrote a note, treat it as ground truth about ingredients and portions, and override what you guess from the image.
- If the image has no food or drink, set is_food to false and return an empty items list.
- Set confidence to low, medium or high for how sure you are about the whole estimate.

User note: `

const SCHEMA = {
  type: 'object',
  properties: {
    is_food: { type: 'boolean', description: 'False when the image has no food or drink' },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    items: {
      type: 'array',
      description: 'Separate food and drink components in the photo',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Plain item name' },
          grams: { type: 'number', minimum: 0, maximum: 5000, description: 'Weight of the portion shown' },
          kcal: { type: 'number', minimum: 0, maximum: 10000, description: 'Calories for that portion' },
          protein_g: { type: 'number', minimum: 0, maximum: 1000 },
          carbs_g: { type: 'number', minimum: 0, maximum: 1000 },
          fat_g: { type: 'number', minimum: 0, maximum: 1000 },
          fiber_g: { type: 'number', minimum: 0, maximum: 1000 },
        },
        required: ['name', 'grams', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'],
      },
    },
  },
  required: ['items', 'is_food', 'confidence'],
}

const num = z.coerce.number().catch(0)
const ItemZ = z.object({
  name: z.string(),
  grams: num,
  kcal: num,
  protein_g: num,
  carbs_g: num,
  fat_g: num,
  fiber_g: num,
})
const ReplyZ = z.object({
  is_food: z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]),
  confidence: z.enum(['low', 'medium', 'high']).catch('low'),
  items: z.array(z.unknown()).catch([]),
})

Deno.serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json(req, { error: 'method_not_allowed' }, 405)

  const user = await requireUser(req)
  if (user instanceof Response) return user

  // verify_jwt and requireUser have already checked the token; this only reads its claims
  if (jwtClaims(req.headers.get('Authorization'))?.client_id != null) {
    return json(req, { error: 'agents_not_allowed' }, 403)
  }

  const payload = await req.json().catch(() => null)
  const verifying = payload?.action === 'verify'
  const image = typeof payload?.image_base64 === 'string' ? payload.image_base64.replace(/^data:[^,]*,/, '') : ''
  const mime = payload?.mime_type
  const note = typeof payload?.note === 'string' ? payload.note.trim() : ''
  if (!verifying && (!image || (mime !== 'image/jpeg' && mime !== 'image/webp') || note.length > MAX_NOTE_CHARS)) {
    return json(req, { error: 'invalid_request' }, 400)
  }
  if (!verifying) {
    if (base64DecodedSize(image.length) > MAX_IMAGE_BYTES + 3) return json(req, { error: 'image_too_large' }, 413)

    let bytes: Uint8Array
    try {
      bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0))
    } catch {
      return json(req, { error: 'invalid_request' }, 400)
    }
    if (bytes.length > MAX_IMAGE_BYTES) return json(req, { error: 'image_too_large' }, 413)
    if (sniffMealImage(bytes) !== mime) return json(req, { error: 'invalid_request' }, 400)
  }

  // The user's own key, from Vault. The service-role client is used for this one RPC only; the key
  // is never logged or returned. No key is checked before a rate-limit slot is spent.
  const { data: keyData, error: keyError } = await adminClient().rpc('get_gemini_key_for', { p_user: user.id })
  if (keyError) {
    console.error('meal-scan key lookup failed', keyError.code ?? '')
    return json(req, { error: 'upstream' }, 502)
  }
  const apiKey = typeof keyData === 'string' ? keyData : ''
  if (!apiKey) return json(req, { error: 'no_key' }, 400)

  // The limit is taken as the user (their own JWT), before spending Gemini quota.
  // meal_scan_take: 50 per user per rolling 24 h (verify counts too).
  const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization')! } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: slot, error: takeError } = await asUser.rpc('meal_scan_take')
  if (takeError) {
    console.error('meal-scan rate limit failed', takeError.code ?? '')
    return json(req, { error: 'upstream' }, 502)
  }
  if (slot === 'agent') return json(req, { error: 'agents_not_allowed' }, 403)
  if (slot === 'user_limit') return json(req, { error: 'daily_limit' }, 429)
  if (slot !== 'ok') return json(req, { error: 'upstream' }, 502)

  const model = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite'
  // Verify is the smallest possible call: text only, no schema, no image
  const requestBody = verifying
    ? { model, input: [{ type: 'text', text: 'Reply with OK' }], generation_config: { thinking_level: 'low' } }
    : {
        model,
        input: [
          { type: 'text', text: PROMPT + (note || '(none)') },
          { type: 'image', data: image, mime_type: mime },
        ],
        response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA },
        generation_config: { thinking_level: 'low' },
      }
  let res: Response
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json', 'Api-Revision': API_REVISION },
      body: JSON.stringify(requestBody),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    console.error('meal-scan gemini request failed or timed out')
    return json(req, { error: 'upstream' }, 502)
  }

  if (!res.ok) {
    const failure = classifyGeminiFailure(res.status, await res.text().catch(() => ''))
    console.error('meal-scan gemini status', res.status, failure.error)
    return json(req, { error: failure.error }, failure.status)
  }

  if (verifying) {
    await res.body?.cancel()
    return json(req, { ok: true })
  }

  const body = await res.json().catch(() => null)
  const text = extractModelText(body)
  if (!text) {
    console.error('meal-scan: no text in response; keys:', body && typeof body === 'object' ? Object.keys(body).join(',') : typeof body)
    return json(req, { error: 'upstream' }, 502)
  }

  let reply: z.infer<typeof ReplyZ>
  try {
    reply = ReplyZ.parse(JSON.parse(stripCodeFences(text)))
  } catch {
    console.error('meal-scan: reply was not valid JSON for the schema')
    return json(req, { error: 'upstream' }, 502)
  }

  const items = reply.items
    .map((raw) => ItemZ.safeParse(raw))
    .flatMap((r) => (r.success ? [clampItem(r.data)] : []))
    .filter((i) => i !== null)
    .slice(0, MAX_SCAN_ITEMS)

  if (!reply.is_food || items.length === 0) {
    return json(req, { items: [], not_food: true, confidence: reply.confidence, model })
  }
  return json(req, { items, confidence: reply.confidence, model })
})
