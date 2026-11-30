// Food data sources for search and barcode lookup: USDA FoodData Central and Open Food Facts.
// Everything returned is a FoodHit with numbers PER 100 g and an optional serving. Pure mapping
// functions are exported for tests; the fetchers never throw raw upstream text (FoodSourceError only).
import { cleanName } from './mealScan.ts'

export type Per100g = { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number | null }

export type FoodHit = {
  origin: 'usda' | 'off'
  /** USDA FDC id, or the barcode for Open Food Facts */
  origin_ref: string
  name: string
  brand: string | null
  /** Null only for Open Food Facts text-search hits, which come without nutrients: look the barcode up for them. */
  per100g: Per100g | null
  serving: { label: string; grams: number } | null
}

/** A hit that carries its nutrition (everything except Open Food Facts text-search hits). */
export type NutrientHit = FoodHit & { per100g: Per100g }

export class FoodSourceError extends Error {
  constructor(readonly kind: 'upstream' | 'rate_limited' = 'upstream') {
    super(kind)
  }
}

const USER_AGENT = 'GRIND-app/1.0'
const TIMEOUT_MS = 8000
const MAX_BYTES = 2 * 1024 * 1024
const PAGE_SIZE = 15
export const MAX_HITS = 25

// ---------------------------------------------------------------- helpers

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const round1 = (n: number) => Math.round(n * 10) / 10

function numOrNull(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

const clampTo = (v: number, hi: number) => round1(Math.min(hi, Math.max(0, v)))

/** Title-cases an ALL CAPS name; leaves mixed-case names alone. */
export function niceName(raw: string, max = 120): string {
  let s = cleanName(raw, 400)
  if (s && s === s.toUpperCase() && s !== s.toLowerCase()) {
    s = s.toLowerCase().replace(/(^|[\s(\-/])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase())
  }
  return cleanName(s, max)
}

function niceBrand(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const b = niceName(raw.replace(/^[a-z]{2,3}:/, ''), 80)
  return b || null
}

function buildHit(
  origin: FoodHit['origin'],
  ref: string,
  name: string,
  brand: string | null,
  n: { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null; fiber: number | null },
  serving: FoodHit['serving'],
): NutrientHit | null {
  const clean = niceName(name)
  if (!clean || n.kcal == null || !ref) return null
  return {
    origin,
    origin_ref: ref.slice(0, 64),
    name: clean,
    brand,
    per100g: {
      kcal: clampTo(n.kcal, 10000),
      protein_g: clampTo(n.protein ?? 0, 100),
      carbs_g: clampTo(n.carbs ?? 0, 100),
      fat_g: clampTo(n.fat ?? 0, 100),
      fiber_g: n.fiber == null ? null : clampTo(n.fiber, 100),
    },
    serving,
  }
}

function makeServing(label: string | null, grams: number | null): FoodHit['serving'] {
  if (grams == null || !(grams > 0) || grams > 5000) return null
  const g = round1(grams)
  const text = label ? cleanName(label, 40) : ''
  return { label: text || `${g} g`, grams: g }
}

// ---------------------------------------------------------------- USDA mapping

const KCAL_NUMBERS = ['208', '1008', '957', '958']

/** One foodNutrients entry: its number as a string, however the API shaped it. */
function nutrientNumber(n: Record<string, unknown>): string {
  const direct = n.nutrientNumber ?? (isObj(n.nutrient) ? n.nutrient.number : undefined)
  return direct == null ? '' : String(direct)
}

function usdaNutrient(nutrients: unknown, numbers: string[]): number | null {
  if (!Array.isArray(nutrients)) return null
  for (const want of numbers) {
    for (const raw of nutrients) {
      if (!isObj(raw) || nutrientNumber(raw) !== want) continue
      const v = numOrNull(raw.value ?? raw.amount)
      if (v != null) return v
    }
  }
  return null
}

export function mapUsdaFood(raw: unknown): NutrientHit | null {
  if (!isObj(raw) || raw.fdcId == null) return null
  const nutrients = raw.foodNutrients
  let kcal = usdaNutrient(nutrients, KCAL_NUMBERS)
  if (kcal == null) {
    const kj = usdaNutrient(nutrients, ['268'])
    if (kj != null) kcal = kj / 4.184
  }

  let serving: FoodHit['serving'] = null
  const size = numOrNull(raw.servingSize)
  const unit = typeof raw.servingSizeUnit === 'string' ? raw.servingSizeUnit.toLowerCase() : ''
  if (size != null && ['g', 'grm', 'ml', 'mlt'].includes(unit)) {
    const household = typeof raw.householdServingFullText === 'string' ? raw.householdServingFullText.trim() : ''
    const g = round1(size)
    serving = makeServing(household ? `${household} (${g} g)` : null, size)
  } else if (Array.isArray(raw.foodPortions)) {
    const p = raw.foodPortions.find((x) => isObj(x) && numOrNull(x.gramWeight) != null)
    if (isObj(p)) {
      const desc = [p.amount, p.modifier ?? p.portionDescription].filter((x) => x != null && x !== '').join(' ')
      serving = makeServing(desc ? `${desc} (${round1(Number(p.gramWeight))} g)` : null, numOrNull(p.gramWeight))
    }
  }

  const brand = niceBrand(raw.brandName) ?? niceBrand(raw.brandOwner)
  return buildHit(
    'usda',
    String(raw.fdcId),
    typeof raw.description === 'string' ? raw.description : '',
    brand,
    {
      kcal,
      protein: usdaNutrient(nutrients, ['203']),
      carbs: usdaNutrient(nutrients, ['205']),
      fat: usdaNutrient(nutrients, ['204']),
      fiber: usdaNutrient(nutrients, ['291']),
    },
    serving,
  )
}

export function mapUsdaResponse(body: unknown): NutrientHit[] {
  const foods = isObj(body) && Array.isArray(body.foods) ? body.foods : []
  return foods.flatMap((f) => {
    const hit = mapUsdaFood(f)
    return hit ? [hit] : []
  })
}

// ---------------------------------------------------------------- Open Food Facts mapping

/** Open Food Facts product (nutriments per 100 g) to a hit. `code` falls back to the product's own. */
export function mapOffProduct(raw: unknown, code?: string): NutrientHit | null {
  if (!isObj(raw)) return null
  const ref = String(raw.code ?? code ?? '')
  const nut = isObj(raw.nutriments) ? raw.nutriments : null
  if (!nut) return null
  let kcal = numOrNull(nut['energy-kcal_100g'])
  if (kcal == null) {
    const kj = numOrNull(nut['energy_100g'])
    if (kj != null) kcal = kj / 4.184
  }
  const brandRaw = Array.isArray(raw.brands) ? raw.brands[0] : typeof raw.brands === 'string' ? raw.brands.split(',')[0] : null
  const sizeText = typeof raw.serving_size === 'string' ? raw.serving_size : null
  return buildHit(
    'off',
    ref,
    typeof raw.product_name === 'string' ? raw.product_name : '',
    niceBrand(brandRaw),
    {
      kcal,
      protein: numOrNull(nut['proteins_100g']),
      carbs: numOrNull(nut['carbohydrates_100g']),
      fat: numOrNull(nut['fat_100g']),
      fiber: numOrNull(nut['fiber_100g']),
    },
    makeServing(sizeText, numOrNull(raw.serving_quantity)),
  )
}

/**
 * One hit from the Open Food Facts text-search service. That service returns names, brands and
 * servings but no nutrients, so unless the hit happens to carry some, per100g is null and the
 * barcode has to be looked up (one product read) before the food can be portioned.
 */
export function mapOffSearchHit(raw: unknown): FoodHit | null {
  if (!isObj(raw)) return null
  const code = String(raw.code ?? '')
  if (!/^\d{8,14}$/.test(code)) return null
  const full = isObj(raw.nutriments) ? mapOffProduct(raw, code) : null
  if (full) return full
  const name = niceName(typeof raw.product_name === 'string' ? raw.product_name : '')
  if (!name) return null
  const brandRaw = Array.isArray(raw.brands) ? raw.brands[0] : typeof raw.brands === 'string' ? raw.brands.split(',')[0] : null
  const sizeText = typeof raw.serving_size === 'string' ? raw.serving_size : null
  return {
    origin: 'off',
    origin_ref: code,
    name,
    brand: niceBrand(brandRaw),
    per100g: null,
    serving: makeServing(sizeText, numOrNull(raw.serving_quantity)),
  }
}

// ---------------------------------------------------------------- merge and rank

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

function matchTier(hit: FoodHit, query: string): number {
  const name = norm(hit.name)
  const q = norm(query)
  if (!q) return 3
  if (name === q) return 0
  if (name.startsWith(q + ' ') || name.startsWith(q)) return 1
  const words = q.split(' ')
  return words.every((w) => name.includes(w)) ? 2 : 3
}

/**
 * Interleaves both lists, ranks exact-ish matches first and generic (brandless) before branded, dedupes, caps at 25.
 * Within a tier, hits that already carry nutrients edge ahead of those that need a barcode lookup.
 */
export function mergeHits(usda: FoodHit[], off: FoodHit[], query: string): FoodHit[] {
  const interleaved: FoodHit[] = []
  for (let i = 0; i < Math.max(usda.length, off.length); i++) {
    if (usda[i]) interleaved.push(usda[i])
    if (off[i]) interleaved.push(off[i])
  }
  const seen = new Set<string>()
  const unique = interleaved.filter((h) => {
    const key = `${norm(h.name)}|${norm(h.brand ?? '')}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return unique
    .map((h, i) => ({ h, i, score: matchTier(h, query) + (h.brand ? 0.5 : 0) + (h.per100g ? 0 : 0.25) }))
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .slice(0, MAX_HITS)
    .map((x) => x.h)
}

// ---------------------------------------------------------------- fetching

async function readJson(res: Response): Promise<unknown> {
  const declared = Number(res.headers.get('content-length') ?? 0)
  if (declared > MAX_BYTES) throw new FoodSourceError()
  const reader = res.body?.getReader()
  if (!reader) throw new FoodSourceError()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BYTES) {
      await reader.cancel().catch(() => {})
      throw new FoodSourceError()
    }
    chunks.push(value)
  }
  const all = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.byteLength
  }
  try {
    return JSON.parse(new TextDecoder().decode(all))
  } catch {
    throw new FoodSourceError()
  }
}

/** GET JSON with timeout, no redirects and a size cap. Returns null on 404. */
async function getJson(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<unknown | null> {
  let res: Response
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new FoodSourceError()
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => {})
    return null
  }
  if (res.status === 429) {
    await res.body?.cancel().catch(() => {})
    throw new FoodSourceError('rate_limited')
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {})
    throw new FoodSourceError()
  }
  return await readJson(res)
}

export async function searchUsda(query: string, apiKey: string, signal?: AbortSignal): Promise<FoodHit[]> {
  const params = new URLSearchParams({
    query,
    dataType: 'Foundation,SR Legacy,Survey (FNDDS),Branded',
    pageSize: String(PAGE_SIZE),
  })
  const body = await getJson(`https://api.nal.usda.gov/fdc/v1/foods/search?${params}`, { 'X-Api-Key': apiKey }, signal)
  return mapUsdaResponse(body)
}

const OFF_FIELDS = 'code,product_name,brands,nutriments,serving_size,serving_quantity'

/**
 * Text search. The text-search service returns names, brands and servings but no nutrients; those
 * hits come back with per100g null and the app reads one product (lookupBarcode) when one is
 * picked. That keeps this to a single Open Food Facts request per search. (The legacy
 * cgi/search.pl endpoint refuses anonymous callers.)
 */
export async function searchOff(query: string, signal?: AbortSignal): Promise<FoodHit[]> {
  const params = new URLSearchParams({ q: query, page_size: String(PAGE_SIZE), fields: OFF_FIELDS })
  const body = await getJson(`https://search.openfoodfacts.org/search?${params}`, {}, signal)
  const found = isObj(body) && Array.isArray(body.hits) ? body.hits : []
  return found.flatMap((h) => {
    const hit = mapOffSearchHit(h)
    return hit ? [hit] : []
  })
}

export const isBarcode = (code: string): boolean => /^\d{8,14}$/.test(code)

/** One product by barcode, or null when Open Food Facts doesn't know it (or has no calories for it). */
export async function lookupBarcode(code: string, signal?: AbortSignal): Promise<NutrientHit | null> {
  if (!isBarcode(code)) return null
  const body = await getJson(
    `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OFF_FIELDS}`,
    {},
    signal,
  )
  if (!isObj(body) || body.status === 0 || !isObj(body.product)) return null
  return mapOffProduct(body.product, code) as NutrientHit | null
}
