/** CSS colour for series `i` of `n`. One series uses the brand chart tokens; several use --cat-1…8 in fixed order. */
export function seriesColor(kind: 'line' | 'bar' | 'stacked-bar', n: number, i: number): string {
  if (n <= 1) return kind === 'line' ? 'var(--chart-line)' : 'var(--chart-fill)'
  return `var(--cat-${Math.min(i, 7) + 1})`
}
