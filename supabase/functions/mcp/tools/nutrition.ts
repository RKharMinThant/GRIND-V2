// Calorie and protein tracking: targets and the day's totals, logging a meal the agent has
// estimated itself, listing and deleting meals. There is no photo or AI-scan tool: the agent is
// the estimator, and meal photos belong to the app (agent tokens are blocked in migration 024).
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { burnBonus, dayTotals, defaultSlotForMinutes, kcalFromMacros, remaining, resolveTargets, splitBurns, type Totals } from '../../_shared/nutrition.ts'
import { cleanName } from '../../_shared/mealScan.ts'
import {
  bad,
  callEdge,
  type Ctx,
  Confirm,
  defineTool,
  LocalDate,
  mapPgError,
  must,
  num,
  ok,
  resolveZone,
  type Row,
  rowsOf,
  take,
  TimeZone,
  ToolError,
  Uuid,
} from '../common.ts'
import { addDays, daysBetween, localMinutesOfDay, mealDateError, round1, zoneOffsetMinutes } from '../domain.ts'

const ITEM_COLUMNS = 'id, name, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, sort_order'
const MEAL_COLUMNS = `id, eaten_on, slot, source, note, photo_path, created_at, meal_items(${ITEM_COLUMNS})`
const PROFILE_COLUMNS =
  'sex, birth_date, height_cm, nutrition_goal, goal_rate_kg, activity_level, protein_per_kg, target_mode, custom_kcal, custom_protein_g, custom_carbs_g, custom_fat_g, burn_bonus_enabled'
const MAX_RANGE_DAYS = 92

const Slot = z.enum(['breakfast', 'lunch', 'dinner', 'snack'])

const toItem = (r: Row) => ({
  id: r.id as string,
  name: r.name as string,
  grams: num(r.grams),
  kcal: Number(r.kcal),
  protein_g: Number(r.protein_g),
  carbs_g: Number(r.carbs_g),
  fat_g: Number(r.fat_g),
  fiber_g: num(r.fiber_g),
})

/** Meal with its items in order and its own totals. The photo path is never emitted. */
function toMeal(r: Row) {
  const items = ((r.meal_items ?? []) as Row[])
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map(toItem)
  return {
    id: r.id as string,
    date: r.eaten_on as string,
    slot: r.slot as string,
    source: r.source as string,
    note: (r.note as string | null) ?? null,
    has_photo: r.photo_path != null,
    items,
    totals: dayTotals(items),
  }
}

type MealOut = ReturnType<typeof toMeal>

const totalsOf = (meals: MealOut[]): Totals => dayTotals(meals.flatMap((m) => m.items))

async function mealsOn(c: Ctx, date: string): Promise<MealOut[]> {
  const rows = rowsOf(
    await c.db.from('meals').select(MEAL_COLUMNS).eq('user_id', c.userId).eq('eaten_on', date)
      .order('created_at', { ascending: true }),
  )
  return rows.map(toMeal)
}

/** Soft-fails: any problem reaching Fitbit means "no bonus", with the reason. */
async function readBurnBonus(c: Ctx, date: string, timeZone: string) {
  try {
    if (!(await take(c, 'health', 30, 600))) throw new ToolError('rate_limited', 'rate limited')
    const res = await callEdge<unknown>(c, 'health-body', {
      section: 'activity',
      date,
      tzOffsetMin: zoneOffsetMinutes(timeZone, date),
    })
    const days = (Array.isArray(res) ? res : (res as { days?: unknown }).days ?? []) as { date: string; calories: number | null }[]
    const { todayKcal, past } = splitBurns(days, date)
    const b = burnBonus(todayKcal, past)
    return { ...b, today_burn_kcal: todayKcal }
  } catch (e) {
    if (e instanceof ToolError && e.code !== 'unauthorized') return { bonus: 0, reason: e.code }
    throw e
  }
}

export function registerNutritionTools(server: McpServer, ctx: Ctx) {
  defineTool(server, ctx, 'get_nutrition_today', {
    title: 'Nutrition for a day',
    description:
      "Returns the user's calorie and protein targets, what they have eaten on a date (default today) with every meal and item, the totals, and what is left (negative when over). Targets come from the user's profile and latest body weight; if `missing` lists fields, targets can't be computed yet and the user sets those in GRIND (Settings). With include_burn_bonus true it also adds a calorie bonus on days when Fitbit shows clearly more activity than the user's own recent norm (uses a Fitbit request).",
    input: {
      date: LocalDate.optional().describe("Date, YYYY-MM-DD in the user's time zone. Defaults to today."),
      include_burn_bonus: z.boolean().default(false)
        .describe('Also compute the Fitbit activity bonus (needs Fitbit connected; counts toward the Fitbit rate limit)'),
      time_zone: TimeZone,
    },
    hints: { ro: true, idempotent: true, open: true },
    run: async (a, c) => {
      const zone = await resolveZone(c, a.time_zone)
      const date = a.date ?? zone.today
      const err = mealDateError(date, zone.today)
      if (err) throw bad(err)

      const [profile, weightRows, meals] = await Promise.all([
        c.db.from('profiles').select(PROFILE_COLUMNS).eq('id', c.userId).maybeSingle().then(must),
        c.db.from('body_measurements').select('weight_kg, measured_on').eq('user_id', c.userId)
          .order('measured_on', { ascending: false }).order('created_at', { ascending: false }).limit(1).then(rowsOf),
        mealsOn(c, date),
      ])
      if (!profile) throw new ToolError('not_found', 'No GRIND profile found for this user.')
      const weight = weightRows[0] ? Number(weightRows[0].weight_kg) : null
      const resolved = resolveTargets(profile, weight, zone.today)

      let burn: Awaited<ReturnType<typeof readBurnBonus>> | { bonus: 0; reason: string } | null = null
      if (a.include_burn_bonus) {
        burn = profile.burn_bonus_enabled === false
          ? { bonus: 0, reason: 'disabled_in_settings' }
          : await readBurnBonus(c, date, zone.timeZone)
      }
      const bonus = burn?.bonus ?? 0
      const totals = totalsOf(meals)
      return ok({
        date,
        time_zone: zone.timeZone,
        target_mode: resolved.mode,
        targets: resolved.targets,
        missing: resolved.missing,
        burn_bonus: burn,
        totals,
        remaining: resolved.targets ? remaining(resolved.targets, totals, bonus) : null,
        latest_weight_kg: weight,
        meals,
      })
    },
  })

  defineTool(server, ctx, 'log_meal', {
    title: 'Log a meal',
    description:
      "Saves a meal the user ate, as a list of food items with your own nutrition estimates (grams, kcal, protein, carbs, fat, optional fiber for the portion eaten, not per 100 g). Estimate yourself from a photo or description, show the user the items and totals, and call this only after they say yes. kcal defaults to 4×protein + 4×carbs + 9×fat when omitted. Slot defaults to the time of day; date defaults to today. Returns the meal and the updated totals for that day.",
    input: {
      items: z.array(z.object({
        name: z.string().min(1).max(240).describe("Plain item name, e.g. 'Fried egg'"),
        grams: z.number().min(0).max(5000).optional().describe('Weight of the portion in grams'),
        kcal: z.number().min(0).max(10000).optional().describe('Calories for the portion; defaults to the macro formula'),
        protein_g: z.number().min(0).max(1000),
        carbs_g: z.number().min(0).max(1000),
        fat_g: z.number().min(0).max(1000),
        fiber_g: z.number().min(0).max(1000).optional(),
      })).min(1).max(30).describe('Separate components of the meal, e.g. bun, patty, cheese, sauce'),
      date: LocalDate.optional().describe("Date eaten, YYYY-MM-DD in the user's time zone. Defaults to today."),
      slot: Slot.optional().describe('breakfast, lunch, dinner or snack. Defaults from the time of day.'),
      note: z.string().max(600).optional().describe('Short note about the meal (up to 300 characters)'),
      time_zone: TimeZone,
    },
    hints: { ro: false, idempotent: false },
    run: async (a, c) => {
      const zone = await resolveZone(c, a.time_zone)
      const date = a.date ?? zone.today
      const err = mealDateError(date, zone.today)
      if (err) throw bad(err)
      const note = a.note == null ? '' : cleanName(a.note, 300)
      const names = a.items.map((i) => cleanName(i.name, 120))
      if (names.some((n) => !n)) throw bad('Every item needs a name.')
      const slot = a.slot ?? defaultSlotForMinutes(localMinutesOfDay(new Date(), zone.timeZone))

      const mealId = crypto.randomUUID()
      must(
        await c.db.from('meals').insert({
          id: mealId,
          user_id: c.userId,
          eaten_on: date,
          slot,
          source: 'agent',
          note: note || null,
          photo_path: null,
        }),
      )
      const ins = await c.db.from('meal_items').insert(
        a.items.map((i, idx) => ({
          meal_id: mealId,
          user_id: c.userId,
          name: names[idx],
          grams: i.grams == null ? null : round1(i.grams),
          kcal: round1(Math.min(10000, i.kcal ?? kcalFromMacros(i.protein_g, i.carbs_g, i.fat_g))),
          protein_g: round1(i.protein_g),
          carbs_g: round1(i.carbs_g),
          fat_g: round1(i.fat_g),
          fiber_g: i.fiber_g == null ? null : round1(i.fiber_g),
          sort_order: idx,
        })),
      )
      if (ins.error) {
        // Don't leave an empty meal behind
        await c.db.from('meals').delete().eq('id', mealId).eq('user_id', c.userId)
        throw mapPgError(ins.error)
      }

      const meals = await mealsOn(c, date)
      const meal = meals.find((m) => m.id === mealId)
      if (!meal) throw new ToolError('db_error', 'Something went wrong. Try again.')
      return ok({ created: true, meal, day_totals: totalsOf(meals), date })
    },
  })

  defineTool(server, ctx, 'list_meals', {
    title: 'List meals',
    description:
      'Lists meals with their items, newest first, with the totals for each day in range. Dates are the user\'s local YYYY-MM-DD, inclusive; the range is at most 92 days (default: the last 7 days). Pass next_cursor back to get the next page.',
    input: {
      from: LocalDate.optional().describe('Earliest date, YYYY-MM-DD. Defaults to 6 days before `to`.'),
      to: LocalDate.optional().describe('Latest date, YYYY-MM-DD. Defaults to today.'),
      limit: z.number().int().min(1).max(100).default(30).describe('Meals per page (max 100)'),
      cursor: z.string().max(200).optional().describe('next_cursor from a previous call with the same range'),
      time_zone: TimeZone,
    },
    hints: { ro: true, idempotent: true },
    run: async (a, c) => {
      const zone = await resolveZone(c, a.time_zone)
      const to = a.to ?? zone.today
      const from = a.from ?? addDays(to, -6)
      if (from > to) throw bad('from must be on or before to.')
      if (daysBetween(from, to) > MAX_RANGE_DAYS) throw bad(`The range can be at most ${MAX_RANGE_DAYS} days.`)
      let offset = 0
      if (a.cursor) {
        try {
          const o = JSON.parse(atob(a.cursor.replaceAll('-', '+').replaceAll('_', '/'))).o
          if (!Number.isInteger(o) || o < 0 || o > 100_000) throw new Error()
          offset = o
        } catch {
          throw bad('Invalid cursor')
        }
      }

      const res = await c.db.from('meals').select(MEAL_COLUMNS).eq('user_id', c.userId)
        .gte('eaten_on', from).lte('eaten_on', to)
        .order('eaten_on', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false })
        .range(offset, offset + a.limit) // limit + 1 rows, to detect another page
      const rows = rowsOf(res)
      const more = rows.length > a.limit
      const meals = rows.slice(0, a.limit).map(toMeal)

      // Totals for every day shown, over that day's meals on this page
      const byDay = new Map<string, MealOut[]>()
      for (const m of meals) byDay.set(m.date, [...(byDay.get(m.date) ?? []), m])
      const days = [...byDay.entries()].map(([date, ms]) => ({ date, totals: totalsOf(ms), meal_count: ms.length }))
      const cursor = btoa(JSON.stringify({ o: offset + a.limit })).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
      return ok({
        from,
        to,
        time_zone: zone.timeZone,
        meals,
        days,
        next_cursor: more ? cursor : null,
        ...(more ? { note: 'Day totals cover only the meals on this page; the last day may continue on the next page.' } : {}),
      })
    },
  })

  defineTool(server, ctx, 'delete_meal', {
    title: 'Delete a meal',
    description:
      "Permanently deletes one meal and all its items. Meals with a photo can't be deleted here; the user deletes those in the GRIND app. Only call after the user has confirmed.",
    input: { id: Uuid.describe('Meal id from list_meals or get_nutrition_today'), confirm: Confirm },
    hints: { ro: false, destructive: true, idempotent: true },
    run: async ({ id }, c) => {
      const row = must(
        await c.db.from('meals').select(MEAL_COLUMNS).eq('id', id).eq('user_id', c.userId).maybeSingle(),
      )
      if (!row) throw new ToolError('not_found', 'No meal with that id.')
      if (row.photo_path) {
        throw new ToolError(
          'invalid_input',
          'This meal has a photo, and photos can only be removed in the GRIND app. Ask the user to delete this meal there.',
        )
      }
      const del = await c.db.from('meals').delete().eq('id', id).eq('user_id', c.userId)
      if (del.error) throw mapPgError(del.error)
      const meal = toMeal(row)
      return ok({
        deleted: true,
        meal,
        photo_removed: false,
      })
    },
  })
}
