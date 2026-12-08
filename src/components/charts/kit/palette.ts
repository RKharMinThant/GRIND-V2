/** CSS colour for series `i` of `n`. One series uses the brand chart tokens; several use --cat-1…8 in fixed order. */
export function seriesColor(kind: 'line' | 'bar' | 'stacked-bar', n: number, i: number): string {
  if (n <= 1) return kind === 'line' ? 'var(--chart-line)' : 'var(--chart-fill)'
  return `var(--cat-${Math.min(i, 7) + 1})`
}

type Tinted = { group: string; id: string }

/**
 * Health-style metric colour: sets --chart-line / --chart-fill (so seriesColor picks them up) and
 * --mc-ink (title and icon colour) on the element it is spread onto.
 */
export function metricTint(m: Tinted): Record<string, string> {
  const pick = (c: string, ink: string) => ({ '--chart-line': c, '--chart-fill': c, '--mc-ink': ink })
  if (m.group === 'strength') return pick('var(--c-strength)', 'var(--strength-ink)')
  if (m.group === 'nutrition') return pick('var(--good)', 'var(--good-ink)')
  if (m.group === 'body') return pick('var(--c-activity)', 'var(--activity-ink)')
  if (m.group === 'health') {
    if (m.id.includes('sleep')) return pick('var(--c-sleep)', 'var(--sleep-ink)')
    if (m.id.includes('steps')) return pick('var(--c-activity)', 'var(--activity-ink)')
    return pick('var(--c-heart)', 'var(--heart-ink)')
  }
  return { '--mc-ink': 'var(--accent-ink)' }
}

/** Small glyph path (24 box, stroked) per metric group, for card titles */
export function groupIconPath(group: string): string {
  switch (group) {
    case 'strength':
      return 'M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11'
    case 'nutrition':
      return 'M12 6c-2-2-6-1-6 3 0 4 3 9 6 9s6-5 6-9c0-4-4-5-6-3zM12 6c0-1.5 1-3 3-3'
    case 'body':
      return 'M12 4v16M5 8h14M7 8l-2 6h4zM17 8l-2 6h4z'
    case 'health':
      return 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z'
    default:
      return 'M3 12h4l2.5-6 4 12 2.5-6H21'
  }
}
