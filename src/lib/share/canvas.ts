// Canvas 2D helpers for the share cards. Everything is drawn directly (no DOM screenshots),
// in white on black or on a photo: cards are brand assets, so they never follow the app theme.

import { WORDMARK } from '../../components/brand/logoGeometry'

export const PALETTE = {
  black: '#000000',
  white: '#ffffff',
  /** Secondary text: white at 60% */
  muted: 'rgba(255, 255, 255, 0.6)',
  /** Not-trained day outline: white at 20% */
  faint: 'rgba(255, 255, 255, 0.2)',
  lime: '#c8f135',
  /** iOS system green / red (dark), for better / worse */
  green: '#30d158',
  red: '#ff453a',
} as const

/** System SF Pro on Apple devices; Inter elsewhere */
export const FONT_DISPLAY = '-apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, "Inter", sans-serif'
export const FONT_TEXT = FONT_DISPLAY
/** SF Pro Rounded for the one big number, where the platform has it */
export const FONT_ROUNDED = `ui-rounded, "SF Pro Rounded", ${FONT_DISPLAY}`

/** Cap height of the logo geometry (Inter Black at 100 units) */
const WORDMARK_CAP = 72.75

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Cap height of SF Pro as a fraction of the font size (digits and capitals) */
export const CAP = 0.705

const loadedSamples = new Set<string>()

/**
 * Loads the faces the cards use and waits for them, so the first draw never falls back.
 * `sample` is the text about to be drawn: the face is loaded for those exact characters, so
 * unicode-range subsets (Latin Extended and so on) arrive too. Never rejects.
 */
export function ensureFonts(sample = ''): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve()
  const text = `0123456789GRIND.${sample}`
  if (loadedSamples.has(text)) return Promise.resolve()
  const load = async () => {
    try {
      await Promise.all([
        // System SF Pro resolves at once; Inter (the non-Apple fallback) may need fetching
        document.fonts.load('700 64px "Inter"', text),
        document.fonts.load('600 32px "Inter"', text),
        document.fonts.load('400 32px "Inter"', text),
      ])
      await document.fonts.ready
    } catch {
      /* fall back to the system stack */
    }
  }
  // A blocked font host must not hang the sheet
  return Promise.race([load(), new Promise<void>((r) => setTimeout(r, 4000))]).then(() => {
    // Remember only when the face arrived; otherwise retry on the next call
    loadedSamples.add(text)
  })
}

export const textFont = (px: number, weight = 400) => `${weight} ${px}px ${FONT_TEXT}`
export const heroFont = (px: number) => `700 ${px}px ${FONT_ROUNDED}`

/** letterSpacing is missing from older Safari; `drawSpaced` and `measureSpaced` cover that. */
function hasLetterSpacing(ctx: Ctx): boolean {
  return 'letterSpacing' in ctx
}

export function measureSpaced(ctx: Ctx, text: string, spacing: number): number {
  if (spacing === 0) return ctx.measureText(text).width
  if (hasLetterSpacing(ctx)) {
    const prev = ctx.letterSpacing
    ctx.letterSpacing = `${spacing}px`
    const w = ctx.measureText(text).width
    ctx.letterSpacing = prev
    // The trailing gap after the last glyph is not part of the visible text
    return w - spacing
  }
  let w = 0
  for (const ch of text) w += ctx.measureText(ch).width + spacing
  return w - spacing
}

/** Draws text with tracking at (x, baseline). align: where x sits relative to the text. */
export function drawSpaced(
  ctx: Ctx,
  text: string,
  x: number,
  baseline: number,
  spacing: number,
  align: 'left' | 'center' | 'right' = 'left',
): void {
  const w = measureSpaced(ctx, text, spacing)
  const start = align === 'left' ? x : align === 'center' ? x - w / 2 : x - w
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  if (spacing === 0) {
    ctx.fillText(text, start, baseline)
    return
  }
  if (hasLetterSpacing(ctx)) {
    const prev = ctx.letterSpacing
    ctx.letterSpacing = `${spacing}px`
    ctx.fillText(text, start, baseline)
    ctx.letterSpacing = prev
    return
  }
  let cx = start
  for (const ch of text) {
    ctx.fillText(ch, cx, baseline)
    cx += ctx.measureText(ch).width + spacing
  }
}

/** Largest font size in [min, max] at which `text` fits `maxWidth`. */
export function fitFontSize(
  ctx: Ctx,
  text: string,
  fontFor: (px: number) => string,
  maxSize: number,
  minSize: number,
  maxWidth: number,
  spacing = 0,
): number {
  ctx.font = fontFor(maxSize)
  const w = measureSpaced(ctx, text, spacing)
  if (w <= maxWidth) return maxSize
  // Width scales linearly with size (spacing included, scaled below), so one step lands close
  let size = Math.max(minSize, Math.floor((maxSize * maxWidth) / w))
  for (let i = 0; i < 6 && size > minSize; i++) {
    ctx.font = fontFor(size)
    if (measureSpaced(ctx, text, spacing) <= maxWidth) break
    size -= 2
  }
  return Math.max(minSize, size)
}

/** Cuts `text` to fit `maxWidth` with a closing ellipsis; `measure` gives a string's width. */
export function ellipsizeWith(measure: (t: string) => number, text: string, maxWidth: number): string {
  if (measure(text) <= maxWidth) return text
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (measure(`${text.slice(0, mid).trimEnd()}…`) <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return lo === 0 ? '…' : `${text.slice(0, lo).trimEnd()}…`
}

/** Cuts `text` to fit `maxWidth` using the current font, ending with an ellipsis. */
export function ellipsize(ctx: Ctx, text: string, maxWidth: number, spacing = 0): string {
  return ellipsizeWith((t) => measureSpaced(ctx, t, spacing), text, maxWidth)
}

/**
 * Greedy word wrap onto at most `maxLines` lines. Only the END of the last line is ellipsized:
 * earlier lines break between words (a single word wider than a line is the one exception).
 */
export function wrapLines(text: string, measure: (t: string) => number, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let i = 0
  while (i < words.length && lines.length < maxLines - 1) {
    let line = words[i++]
    while (i < words.length && measure(`${line} ${words[i]}`) <= maxWidth) line += ` ${words[i++]}`
    lines.push(measure(line) <= maxWidth ? line : ellipsizeWith(measure, line, maxWidth))
  }
  if (i < words.length) lines.push(ellipsizeWith(measure, words.slice(i).join(' '), maxWidth))
  return lines.length ? lines : ['']
}

export type DrawableImage = ImageBitmap | HTMLImageElement | HTMLCanvasElement

export function imageSize(img: DrawableImage): { w: number; h: number } {
  if ('naturalWidth' in img) return { w: img.naturalWidth, h: img.naturalHeight }
  return { w: img.width, h: img.height }
}

/** Fills the w × h box with `img`, cropping the overflow and keeping the aspect ratio. */
export function drawImageCover(ctx: Ctx, img: DrawableImage, w: number, h: number): void {
  const { w: iw, h: ih } = imageSize(img)
  if (!iw || !ih) return
  const scale = Math.max(w / iw, h / ih)
  const dw = iw * scale
  const dh = ih * scale
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh)
}

/** Smooth black fade, transparent at `fromY` to `maxAlpha` at the bottom edge (eased, no banding step). */
export function drawScrim(ctx: Ctx, w: number, h: number, fromY: number, maxAlpha = 0.7): void {
  const g = ctx.createLinearGradient(0, fromY, 0, h)
  // Half linear, half smoothstep, sampled into stops: no hard edge at the top, dark soon enough for text
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    const a = maxAlpha * (0.5 * t + 0.5 * t * t * (3 - 2 * t))
    g.addColorStop(t, `rgba(0, 0, 0, ${a.toFixed(3)})`)
  }
  ctx.fillStyle = g
  ctx.fillRect(0, fromY, w, h - fromY)
}

/** Polygon "x,y x,y …" → closed Path2D */
function polygonPath(points: string): Path2D {
  const p = new Path2D()
  points.split(' ').forEach((pt, i) => {
    const [x, y] = pt.split(',').map(Number)
    if (i === 0) p.moveTo(x, y)
    else p.lineTo(x, y)
  })
  p.closePath()
  return p
}

/**
 * The cut GRIND wordmark (same geometry as the app's Logo). `y` is the baseline; the cap height
 * matches a `px` SF Pro font. Returns the drawn width. `dotColor` colours the larger piece.
 */
export function drawWordmark(ctx: Ctx, x: number, baseline: number, px: number, dotColor: string = PALETTE.white): number {
  const g = WORDMARK
  const s = (px * CAP) / WORDMARK_CAP
  const total = g.vb.w * s
  const start = x - g.vb.x * s
  const glyphs = new Path2D(g.d)
  ctx.save()
  ctx.translate(start, baseline)
  ctx.scale(s, s)
  // Larger piece, with the soft shadow the lifted piece casts along the cut
  ctx.save()
  ctx.clip(polygonPath(g.bottom))
  ctx.fillStyle = dotColor
  ctx.fill(glyphs)
  const grad = ctx.createLinearGradient(g.shadow.x1, g.shadow.y1, g.shadow.x2, g.shadow.y2)
  grad.addColorStop(0, 'rgba(0,0,0,0.42)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = grad
  ctx.fill(glyphs)
  ctx.restore()
  // Lime piece, slid a little along the cut
  ctx.translate(g.slide.x, g.slide.y)
  ctx.clip(polygonPath(g.top))
  ctx.fillStyle = PALETTE.lime
  ctx.fill(glyphs)
  ctx.restore()
  return total
}
