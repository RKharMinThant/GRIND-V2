// The few Supabase reads the metrics need beyond what the app already holds. Every query filters by
// user_id (RLS enforces it too), pages 1000 rows at a time and has a hard row cap, so the long
// ranges ('1y', 'all') can never pull unbounded data. Kept out of index.ts: it imports the
// Supabase client, which the pure builders and their tests must not.

import { supabase } from '../supabase'
import { fetchMeals } from '../meals'
import { parseSetsDetail, type Meal } from '../../types/database'
import type { LiftHistoryPoint } from '../overload'
import type { WeightRow } from './body'
import type { GrindAgeRow } from './health'

const PAGE = 1000

/** Newest lift_history rows kept (5 pages). Older rows are dropped, which can only hide very old PRs. */
export const LIFT_HISTORY_CAP = 5000
/** Newest body_measurements rows kept (3 pages). */
export const WEIGHT_CAP = 3000
/** Weekly GRIND Age readings kept (10 years). */
export const GRIND_AGE_CAP = 520

const MISSING_TABLE = /schema cache|does not exist|relation/i

type Row = Record<string, unknown>

/** Reads newest-first pages until a short page or the cap, returning rows oldest first. */
async function pageNewestFirst(fetchPage: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>, cap: number): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; from < cap; from += PAGE) {
    const { data, error } = await fetchPage(from, Math.min(from + PAGE, cap) - 1)
    if (error) {
      if (MISSING_TABLE.test(error.message)) return []
      throw new Error(error.message)
    }
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < PAGE) break
  }
  return rows.reverse()
}

function mapLiftRow(r: Row): LiftHistoryPoint {
  return {
    id: String(r.id),
    lift_id: String(r.lift_id),
    sets_detail: parseSetsDetail(r.sets_detail),
    unit: r.unit === 'lb' ? 'lb' : 'kg',
    volume: Number(r.volume) || 0,
    recorded_at: String(r.recorded_at),
  }
}

export async function fetchLiftHistory(userId: string): Promise<LiftHistoryPoint[]> {
  const rows = await pageNewestFirst(
    (a, b) =>
      supabase
        .from('lift_history')
        .select('id, lift_id, sets_detail, unit, volume, recorded_at')
        .eq('user_id', userId)
        .order('recorded_at', { ascending: false })
        .range(a, b) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
    LIFT_HISTORY_CAP,
  )
  return rows.map(mapLiftRow)
}

/** Lift history from the last `days` days only (one page, oldest first): enough for Today's training-load read. */
export async function fetchRecentLiftHistory(userId: string, days: number): Promise<LiftHistoryPoint[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const { data, error } = await supabase
    .from('lift_history')
    .select('id, lift_id, sets_detail, unit, volume, recorded_at')
    .eq('user_id', userId)
    .gte('recorded_at', since)
    .order('recorded_at', { ascending: false })
    .limit(PAGE)
  if (error) {
    if (MISSING_TABLE.test(error.message)) return []
    throw new Error(error.message)
  }
  return ((data ?? []) as Row[]).map(mapLiftRow).reverse()
}

/** Weigh-ins from `from` (YYYY-MM-DD) on; null = everything (capped). */
export async function fetchWeights(userId: string, from: string | null): Promise<WeightRow[]> {
  const rows = await pageNewestFirst((a, b) => {
    let q = supabase.from('body_measurements').select('measured_on, weight_kg, created_at').eq('user_id', userId)
    if (from) q = q.gte('measured_on', from)
    return q.order('measured_on', { ascending: false }).order('created_at', { ascending: false }).range(a, b) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>
  }, WEIGHT_CAP)
  return rows.map((r) => ({ measured_on: String(r.measured_on), weight_kg: Number(r.weight_kg), created_at: String(r.created_at ?? '') }))
}

export async function fetchGrindAgeHistory(userId: string): Promise<GrindAgeRow[]> {
  const rows = await pageNewestFirst(
    (a, b) =>
      supabase
        .from('grind_age_weekly')
        .select('week_start, grind_age, chronological_age')
        .eq('user_id', userId)
        .order('week_start', { ascending: false })
        .range(a, b) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
    GRIND_AGE_CAP,
  )
  return rows.map((r) => ({ week_start: String(r.week_start), grind_age: Number(r.grind_age), chronological_age: Number(r.chronological_age) }))
}

/** Meals (with items) from `from` on, through the shared paginated reader (up to 50 pages). */
export const fetchMealsSince = (userId: string, from: string): Promise<Meal[]> => fetchMeals(userId, from)
