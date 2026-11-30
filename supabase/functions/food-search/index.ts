// POST { action: 'search', q } (user JWT, q 2..80 chars) → { hits: FoodHit[], degraded?, partial? }
// POST { action: 'barcode', code } (user JWT, 8..14 digits) → { hit: FoodHit }
// 400 bad_request · 401 unauthorized · 403 agents_not_allowed · 404 not_found · 429 rate_limited · 502 upstream
//
// Looks foods up in USDA FoodData Central and Open Food Facts. App users only: agents have the
// search_foods / lookup_barcode MCP tools instead. 120 calls per user per hour (mcp_take bucket
// 'food_search'). `degraded` = the shared USDA DEMO_KEY was used (USDA_API_KEY not set);
// `partial` = one of the two sources failed. Never logs the query or the keys.
import { createClient } from 'jsr:@supabase/supabase-js@2.119.2'
import { requireUser } from '../_shared/clients.ts'
import { json, preflight } from '../_shared/cors.ts'
import { FoodSourceError, isBarcode, lookupBarcode, mergeHits, searchOff, searchUsda } from '../_shared/foodSources.ts'
import { cleanName, jwtClaims } from '../_shared/mealScan.ts'

Deno.serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json(req, { error: 'method_not_allowed' }, 405)

  const user = await requireUser(req)
  if (user instanceof Response) return user

  if (jwtClaims(req.headers.get('Authorization'))?.client_id != null) {
    return json(req, { error: 'agents_not_allowed' }, 403)
  }

  const payload = await req.json().catch(() => null)
  const action = payload?.action
  let query = ''
  let code = ''
  if (action === 'search') {
    query = typeof payload.q === 'string' ? cleanName(payload.q, 80) : ''
    if (query.length < 2) return json(req, { error: 'bad_request' }, 400)
  } else if (action === 'barcode') {
    code = typeof payload.code === 'string' ? payload.code.trim() : ''
    if (!isBarcode(code)) return json(req, { error: 'bad_request' }, 400)
  } else {
    return json(req, { error: 'bad_request' }, 400)
  }

  const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization')! } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: allowed, error: takeError } = await asUser.rpc('mcp_take', {
    bucket: 'food_search',
    max_per_window: 120,
    window_seconds: 3600,
  })
  if (takeError) {
    console.error('food-search rate limit failed', takeError.code ?? '')
    return json(req, { error: 'upstream' }, 502)
  }
  if (allowed !== true) return json(req, { error: 'rate_limited' }, 429)

  if (action === 'barcode') {
    try {
      const hit = await lookupBarcode(code)
      return hit ? json(req, { hit }) : json(req, { error: 'not_found' }, 404)
    } catch (e) {
      console.error('food-search barcode failed', e instanceof FoodSourceError ? e.kind : 'error')
      return json(req, { error: 'upstream' }, 502)
    }
  }

  const configuredKey = Deno.env.get('USDA_API_KEY')
  const degraded = !configuredKey
  const [usda, off] = await Promise.allSettled([
    searchUsda(query, configuredKey || 'DEMO_KEY'),
    searchOff(query),
  ])
  if (usda.status === 'rejected' && off.status === 'rejected') {
    console.error('food-search both sources failed')
    return json(req, { error: 'upstream' }, 502)
  }
  if (usda.status === 'rejected') console.error('food-search usda failed')
  if (off.status === 'rejected') console.error('food-search off failed')

  const hits = mergeHits(
    usda.status === 'fulfilled' ? usda.value : [],
    off.status === 'fulfilled' ? off.value : [],
    query,
  )
  const partial = usda.status === 'rejected' || off.status === 'rejected'
  return json(req, { hits, ...(degraded ? { degraded: true } : {}), ...(partial ? { partial: true } : {}) })
})
