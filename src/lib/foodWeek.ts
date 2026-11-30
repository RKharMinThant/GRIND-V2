import { addDays, parseLocalDate } from './dates'

/** Whole days from `a` to `b` (YYYY-MM-DD). Rounded so a daylight-saving change never leaves a stray hour. */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseLocalDate(b).getTime() - parseLocalDate(a).getTime()) / 86_400_000)
}

/**
 * The 7-day window the Food page's week strip shows for `selected`. Windows are fixed blocks
 * ending today (today-6..today, then the 7 days before that, and so on), so tapping a day inside
 * the strip never moves it; only stepping past its edge pages to the neighbouring week.
 */
export function weekWindow(today: string, selected: string): { from: string; to: string } {
  const back = Math.max(0, daysBetween(selected, today))
  const to = addDays(today, -7 * Math.floor(back / 7))
  return { from: addDays(to, -6), to }
}

/** The seven dates of a window, oldest first. */
export function windowDays(from: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(from, i))
}
