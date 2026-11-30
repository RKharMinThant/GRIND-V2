import { supabase } from './supabase'
import type { Meal, MealItem } from '../types/database'

export const MEAL_PHOTO_BUCKET = 'meal-photos'

const ITEM_COLUMNS = 'id, meal_id, user_id, name, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, sort_order, created_at'
export const MEAL_SELECT = `id, user_id, eaten_on, slot, source, note, photo_path, created_at, updated_at, meal_items(${ITEM_COLUMNS})`

const n = (v: unknown): number => Number(v) || 0
const nOrNull = (v: unknown): number | null => (v == null ? null : Number(v))

/** numeric columns arrive as numbers or strings depending on the driver; always give numbers. */
function normalizeItem(r: Record<string, unknown>): MealItem {
  return {
    id: String(r.id),
    meal_id: String(r.meal_id),
    user_id: String(r.user_id),
    name: String(r.name),
    grams: nOrNull(r.grams),
    kcal: n(r.kcal),
    protein_g: n(r.protein_g),
    carbs_g: n(r.carbs_g),
    fat_g: n(r.fat_g),
    fiber_g: nOrNull(r.fiber_g),
    sort_order: n(r.sort_order),
    created_at: String(r.created_at),
  }
}

/** A meals row with its embedded `meal_items`, as a Meal with items in order. */
export function normalizeMeal(row: Record<string, unknown>): Meal {
  const { meal_items, ...meal } = row
  const items = ((meal_items as Record<string, unknown>[] | null) ?? [])
    .map(normalizeItem)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at))
  return { ...(meal as Omit<Meal, 'items'>), items }
}

/** Meals eaten from `from` to `to` (inclusive, YYYY-MM-DD), newest first. Omit both for everything. */
export async function fetchMeals(userId: string, from?: string, to?: string): Promise<Meal[]> {
  const rows: Record<string, unknown>[] = []
  // PostgREST returns at most 1000 rows per request
  for (let page = 0; page < 50; page++) {
    let q = supabase.from('meals').select(MEAL_SELECT).eq('user_id', userId)
    if (from) q = q.gte('eaten_on', from)
    if (to) q = q.lte('eaten_on', to)
    const { data, error } = await q
      .order('eaten_on', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(page * 1000, page * 1000 + 999)
    if (error) throw error
    rows.push(...((data as Record<string, unknown>[]) ?? []))
    if ((data?.length ?? 0) < 1000) break
  }
  return rows.map(normalizeMeal)
}

/** Every meal with its items, for the data export. */
export const fetchAllMeals = (userId: string) => fetchMeals(userId)

export async function removeMealPhotoFile(path: string | null | undefined): Promise<void> {
  if (!path) return
  const { error } = await supabase.storage.from(MEAL_PHOTO_BUCKET).remove([path])
  if (error) console.warn('meal photo cleanup failed', error.message)
}

/**
 * Removes every meal photo a user has. The database rows go with the account (on delete cascade),
 * but storage files don't, so call this BEFORE deleting an account. There is no delete-account
 * flow in the app yet; whoever adds one should call this next to the log-photos cleanup.
 */
export async function deleteAllMealPhotos(userId: string): Promise<void> {
  const bucket = supabase.storage.from(MEAL_PHOTO_BUCKET)
  const PAGE = 1000
  // Lists every entry in a folder, past the 1000-per-request cap. Removing as we go would shift
  // the offsets, so collect first.
  const listAll = async (path: string) => {
    const names: string[] = []
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await bucket.list(path, { limit: PAGE, offset })
      if (error) throw error
      names.push(...(data ?? []).map((f) => f.name))
      if ((data?.length ?? 0) < PAGE) return names
    }
  }
  for (const folder of await listAll(userId)) {
    const paths = (await listAll(`${userId}/${folder}`)).map((name) => `${userId}/${folder}/${name}`)
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await bucket.remove(paths.slice(i, i + 100))
      if (error) throw error
    }
  }
}
