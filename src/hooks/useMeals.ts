import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createId } from '../lib/id'
import { cleanName, clampNum } from '../lib/mealClamp'
import { fetchMeals, MEAL_PHOTO_BUCKET, MEAL_SELECT, normalizeMeal, removeMealPhotoFile } from '../lib/meals'
import { dayTotals, kcalFromMacros, type Totals } from '../lib/nutrition'
import { supabase } from '../lib/supabase'
import type { Meal, MealItem, MealItemInput, MealSlot, MealSource } from '../types/database'

export type AddMealInput = {
  eaten_on: string
  slot: MealSlot
  source: MealSource
  note?: string | null
  items: MealItemInput[]
  /** Compressed JPEG (see compressMealPhoto). Uploaded after the meal is saved. */
  photo?: Blob
}

export type ItemPatch = Partial<Pick<MealItem, 'name' | 'grams' | 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g'>>

const SAVE_FAILED = "Couldn't save that meal. Check the numbers and try again."

/** Logs the code only (never the row) and returns an error that is safe to show. */
function friendly(err: { code?: string } | null, message = SAVE_FAILED): Error {
  console.error('meal save failed', err?.code ?? '')
  return new Error(message)
}

/** One item clamped to the database ranges. A missing or non-finite kcal is worked out from the macros. */
function toRow(mealId: string, userId: string, i: MealItemInput, sort: number) {
  const name = cleanName(i.name ?? '', 120)
  if (!name) throw new Error('Every item needs a name')
  const protein = clampNum(Number(i.protein_g ?? 0), 1000)
  const carbs = clampNum(Number(i.carbs_g ?? 0), 1000)
  const fat = clampNum(Number(i.fat_g ?? 0), 1000)
  const kcal = Number.isFinite(i.kcal) ? clampNum(i.kcal, 10000) : clampNum(kcalFromMacros(protein, carbs, fat), 10000)
  return {
    meal_id: mealId,
    user_id: userId,
    name,
    grams: i.grams == null || !Number.isFinite(i.grams) ? null : clampNum(i.grams, 5000),
    kcal,
    protein_g: protein,
    carbs_g: carbs,
    fat_g: fat,
    fiber_g: i.fiber_g == null || !Number.isFinite(i.fiber_g) ? null : clampNum(i.fiber_g, 1000),
    sort_order: sort,
  }
}

const NO_MEALS: Meal[] = []

const byNewest = (a: Meal, b: Meal) =>
  b.eaten_on.localeCompare(a.eaten_on) || b.created_at.localeCompare(a.created_at)

/**
 * Meals eaten from `from` to `to` (inclusive, YYYY-MM-DD) with their items, newest first.
 * Pass the same date for one day.
 */
export function useMeals(userId: string | undefined, from: string, to: string, enabled = true) {
  const key = `${userId ?? ''}|${from}|${to}`
  // Meals are stored with the range they were loaded for, so a new range never shows the old one's meals
  const [loaded, setLoaded] = useState<{ key: string; meals: Meal[] }>({ key: '', meals: [] })
  const [loadingNow, setLoadingNow] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const range = useRef({ from, to })
  range.current = { from, to }
  const latest = useRef(0)
  const loadedKey = useRef('')
  const keyRef = useRef(key)
  keyRef.current = key

  const meals = loaded.key === key ? loaded.meals : NO_MEALS
  const setMeals = useCallback((update: (prev: Meal[]) => Meal[]) => {
    setLoaded((cur) => (cur.key === keyRef.current ? { key: cur.key, meals: update(cur.meals) } : cur))
  }, [])

  const refresh = useCallback(async () => {
    const id = ++latest.current
    if (!enabled) {
      setLoadingNow(false)
      return
    }
    if (!userId) {
      setLoaded({ key, meals: [] })
      setLoadingNow(false)
      return
    }
    // Re-reading a range already on screen keeps it there instead of flashing a loading state
    if (loadedKey.current !== key) setLoadingNow(true)
    setError(null)
    try {
      const rows = await fetchMeals(userId, from, to)
      if (id !== latest.current) return
      loadedKey.current = key
      setLoaded({ key, meals: rows })
    } catch (e) {
      if (id !== latest.current) return
      setError((e as { message?: string }).message ?? 'Could not load meals')
      setLoaded({ key, meals: [] })
    }
    if (id === latest.current) setLoadingNow(false)
  }, [userId, from, to, key, enabled])

  useEffect(() => {
    void refresh()
    return () => {
      latest.current += 1
    }
  }, [refresh])

  // Unknown, not zero: still loading, or this range hasn't been loaded yet
  const loading = enabled && (loadingNow || loaded.key !== key)

  /** Totals per eaten_on date. Days with no meals are absent. */
  const totalsByDate = useMemo(() => {
    const byDate = new Map<string, MealItem[]>()
    for (const m of meals) byDate.set(m.eaten_on, [...(byDate.get(m.eaten_on) ?? []), ...m.items])
    return Object.fromEntries([...byDate].map(([d, items]) => [d, dayTotals(items)])) as Record<string, Totals>
  }, [meals])

  /** Totals for every meal loaded (the whole range). */
  const totals = useMemo(() => dayTotals(meals.flatMap((m) => m.items)), [meals])

  /**
   * Saves a meal and its items, then uploads the photo. If the photo fails the meal is kept
   * and `warning` says so. Throws only when the meal itself could not be saved.
   */
  const addMeal = useCallback(
    async (input: AddMealInput): Promise<{ meal: Meal; warning?: string }> => {
      if (!userId) throw new Error('Not signed in')
      if (input.items.length === 0) throw new Error('Add at least one item')
      const id = createId()
      const rows = input.items.map((it, idx) => toRow(id, userId, it, idx))

      const { error: mealError } = await supabase.from('meals').insert({
        id,
        user_id: userId,
        eaten_on: input.eaten_on,
        slot: input.slot,
        source: input.source,
        note: input.note ? cleanName(input.note, 300) || null : null,
        photo_path: null,
      })
      if (mealError) throw friendly(mealError)

      const { error: itemsError } = await supabase
        .from('meal_items')
        .insert(rows)
      if (itemsError) {
        await supabase.from('meals').delete().eq('id', id).eq('user_id', userId)
        throw friendly(itemsError)
      }

      // From here the meal is saved. Nothing below may throw, or the caller would retry and log it twice.
      let warning: string | undefined
      if (input.photo) {
        try {
          const path = `${userId}/${id}/${Date.now()}.jpg`
          const { error: uploadError } = await supabase.storage.from(MEAL_PHOTO_BUCKET).upload(path, input.photo, {
            cacheControl: '31536000',
            upsert: false,
            contentType: 'image/jpeg',
          })
          if (uploadError) {
            warning = "The meal was saved, but its photo couldn't be uploaded."
          } else {
            const { error: pathError } = await supabase.from('meals').update({ photo_path: path }).eq('id', id).eq('user_id', userId)
            if (pathError) {
              await removeMealPhotoFile(path)
              warning = "The meal was saved, but its photo couldn't be attached."
            }
          }
        } catch {
          warning = "The meal was saved, but its photo couldn't be uploaded."
        }
      }

      let meal: Meal
      try {
        const { data, error: readError } = await supabase.from('meals').select(MEAL_SELECT).eq('id', id).single()
        if (readError || !data) throw readError ?? new Error('empty')
        meal = normalizeMeal(data as Record<string, unknown>)
        const r = range.current
        if (meal.eaten_on >= r.from && meal.eaten_on <= r.to) setMeals((prev) => [meal, ...prev].sort(byNewest))
      } catch {
        // Best effort from what was sent; the caller refreshes to get the real rows
        const now = new Date().toISOString()
        meal = {
          id,
          user_id: userId,
          eaten_on: input.eaten_on,
          slot: input.slot,
          source: input.source,
          note: input.note?.trim() || null,
          photo_path: null,
          created_at: now,
          updated_at: now,
          items: input.items.map((it, idx) => ({ ...toRow(id, userId, it, idx), id: `${id}-${idx}`, created_at: now }) as MealItem),
        }
        warning = warning ?? "The meal was saved, but couldn't be reloaded. Pull to refresh if it doesn't show."
      }
      return { meal, warning }
    },
    [userId, setMeals],
  )

  const updateItem = useCallback(
    async (itemId: string, patch: ItemPatch): Promise<MealItem> => {
      if (!userId) throw new Error('Not signed in')
      const clean: Record<string, unknown> = {}
      if (patch.name !== undefined) {
        const name = cleanName(patch.name, 120)
        if (!name) throw new Error('Every item needs a name')
        clean.name = name
      }
      if (patch.kcal !== undefined) {
        if (!Number.isFinite(patch.kcal)) throw new Error('Calories must be a number')
        clean.kcal = clampNum(patch.kcal, 10000)
      }
      for (const k of ['protein_g', 'carbs_g', 'fat_g'] as const) {
        if (patch[k] !== undefined) clean[k] = clampNum(Number(patch[k]), 1000)
      }
      if (patch.grams !== undefined) clean.grams = patch.grams == null ? null : clampNum(patch.grams, 5000)
      if (patch.fiber_g !== undefined) clean.fiber_g = patch.fiber_g == null ? null : clampNum(patch.fiber_g, 1000)
      if (Object.keys(clean).length === 0) throw new Error('Nothing to change')
      const { data, error: err } = await supabase
        .from('meal_items')
        .update(clean)
        .eq('id', itemId)
        .eq('user_id', userId)
        .select()
        .single()
      if (err) throw friendly(err)
      const updated = normalizeMeal({ meal_items: [data] } as Record<string, unknown>).items[0]
      setMeals((prev) =>
        prev.map((m) => (m.id === updated.meal_id ? { ...m, items: m.items.map((i) => (i.id === itemId ? updated : i)) } : m)),
      )
      return updated
    },
    [userId, setMeals],
  )

  /** Removes one item. The meal stays even if it was the last item; call deleteMeal to remove it. */
  const deleteItem = useCallback(
    async (itemId: string) => {
      if (!userId) throw new Error('Not signed in')
      const { error: err } = await supabase.from('meal_items').delete().eq('id', itemId).eq('user_id', userId)
      if (err) throw friendly(err, "Couldn't remove that item. Try again.")
      setMeals((prev) => prev.map((m) => ({ ...m, items: m.items.filter((i) => i.id !== itemId) })))
    },
    [userId, setMeals],
  )

  /** Deletes the meal, its items and its photo file. */
  const deleteMeal = useCallback(
    async (mealId: string) => {
      if (!userId) throw new Error('Not signed in')
      // The photo path comes back from the delete itself, not from possibly stale local state
      const { data, error: err } = await supabase
        .from('meals')
        .delete()
        .eq('id', mealId)
        .eq('user_id', userId)
        .select('photo_path')
      if (err) throw friendly(err, "Couldn't delete that meal. Try again.")
      for (const row of data ?? []) {
        try {
          await removeMealPhotoFile((row as { photo_path: string | null }).photo_path)
        } catch (e) {
          console.warn('meal photo cleanup failed', (e as Error).message)
        }
      }
      setMeals((prev) => prev.filter((m) => m.id !== mealId))
    },
    [userId, setMeals],
  )

  /** A signed URL (valid for an hour) for a meal's photo, or null when it has none. */
  const getMealPhotoUrl = useCallback(async (photoPath: string | null | undefined): Promise<string | null> => {
    if (!photoPath) return null
    const { data, error: err } = await supabase.storage.from(MEAL_PHOTO_BUCKET).createSignedUrl(photoPath, 60 * 60)
    return err || !data?.signedUrl ? null : data.signedUrl
  }, [])

  return { meals, loading, error, totals, totalsByDate, refresh, addMeal, updateItem, deleteItem, deleteMeal, getMealPhotoUrl }
}
