// Canvas 2D helpers for the share cards. Everything is drawn directly (no DOM screenshots),
// using only the brand palette below: cards are brand assets, so they never follow the app theme.

import { WORDMARK } from '../../components/brand/logoGeometry'

export const PALETTE = {
  black: '#0b0c0a',
  surface: '#191c16',
  white: '#f3f6ec', // bone
  muted: 'rgba(238, 242, 230, 0.62)',
  lime: '#c8f135',
  limeInk: '#0a0c08',
  heart: '#ff6b5b',
  strength: '#ff8a3d',
  activity: '#5fd0c5',
  sleep: '#a395ff',
} as const

export type Tone = 'lime' | 'white' | 'heart' | 'strength' | 'activity' | 'sleep'

export const TONE_COLOR: Record<Tone, string> = {
  lime: PALETTE.lime,
  white: PALETTE.white,
  heart: PALETTE.heart,
  strength: PALETTE.strength,
  activity: PALETTE.activity,
  sleep: PALETTE.sleep,
}

export const FONT_DISPLAY = '-apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, "Inter", sans-serif'
/** Labels, units and the footer: same SF Pro family as the app */
export const FONT_TEXT = FONT_DISPLAY

/** Cap height of the logo geometry (Inter Black at 100 units) */
const WORDMARK_CAP = 72.75

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Cap height of SF Pro Display as a fraction of the font size (digits and capitals) */
export const BEBAS_CAP = 0.705
/** Cap height of the system font stack, close enough for centring uppercase labels */
export const TEXT_CAP = 0.72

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
        document.fonts.load('500 32px "Inter"', text),
      ])
      await document.fonts.ready
    } catch {
      /* fall back to the condensed stack */
    }
  }
  // A blocked font host must not hang the sheet
  return Promise.race([load(), new Promise<void>((r) => setTimeout(r, 4000))]).then(() => {
    // Remember only when the face arrived; otherwise retry on the next call
    loadedSamples.add(text)
  })
}

export const displayFont = (px: number) => `700 ${px}px ${FONT_DISPLAY}`
export const textFont = (px: number, weight = 600) => `${weight} ${px}px ${FONT_TEXT}`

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

export function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.arcTo(x + w, y, x + w, y + radius, radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
  ctx.lineTo(x + radius, y + h)
  ctx.arcTo(x, y + h, x, y + h - radius, radius)
  ctx.lineTo(x, y + radius)
  ctx.arcTo(x, y, x + radius, y, radius)
  ctx.closePath()
}

/** `color` at a given alpha, for ring tracks and washes. Accepts #rrggbb. */
export function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** Instrument ring: a faint full track plus a round-capped arc from 12 o'clock. progress 0..1 (clamped). */
export function drawRing(
  ctx: Ctx,
  cx: number,
  cy: number,
  diameter: number,
  progress: number,
  color: string,
  thickness = 0.13,
): void {
  const stroke = diameter * thickness
  const r = (diameter - stroke) / 2
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0))
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineWidth = stroke
  ctx.strokeStyle = withAlpha(color, 0.18)
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()
  if (p > 0) {
    ctx.strokeStyle = color
    ctx.beginPath()
    const start = -Math.PI / 2
    // A full ring is drawn as a circle: a 360 degree arc with round caps leaves a seam
    ctx.arc(cx, cy, r, start, p >= 0.999 ? start + Math.PI * 2 : start + Math.PI * 2 * p)
    ctx.stroke()
  }
  ctx.restore()
}

/** Line chart with a dot on the last point. Needs two or more finite values. */
export function drawSparkline(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  values: number[],
  color: string,
  lineWidth = 8,
): void {
  const nums = values.filter((v) => Number.isFinite(v))
  if (nums.length < 2) return
  const min = Math.min(...nums)
  const max = Math.max(...nums)
  const span = max - min || 1
  const pad = lineWidth * 1.5
  const px = (i: number) => x + pad + (i / (nums.length - 1)) * (w - pad * 2)
  const py = (v: number) => y + pad + (1 - (v - min) / span) * (h - pad * 2)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = lineWidth
  ctx.strokeStyle = color
  ctx.beginPath()
  nums.forEach((v, i) => (i === 0 ? ctx.moveTo(px(i), py(v)) : ctx.lineTo(px(i), py(v))))
  ctx.stroke()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(px(nums.length - 1), py(nums[nums.length - 1]), lineWidth * 1.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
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

/** Black scrim fading in from `fromY` to the bottom edge. */
export function drawScrim(ctx: Ctx, w: number, h: number, fromY: number, maxAlpha = 0.85): void {
  const g = ctx.createLinearGradient(0, fromY, 0, h)
  g.addColorStop(0, 'rgba(0, 0, 0, 0)')
  g.addColorStop(0.55, `rgba(0, 0, 0, ${maxAlpha * 0.6})`)
  g.addColorStop(1, `rgba(0, 0, 0, ${maxAlpha})`)
  ctx.fillStyle = g
  ctx.fillRect(0, fromY, w, h - fromY)
}

export const CHIP_FONT_PX = 34
export const CHIP_HEIGHT = 76

/** Lime pill with dark text, centred on cx. Returns its width. `y` is the top edge. */
export function drawChip(ctx: Ctx, text: string, cx: number, y: number, maxWidth: number, px = CHIP_FONT_PX): number {
  ctx.save()
  ctx.font = textFont(px, 700)
  const spacing = px * 0.08
  const label = ellipsize(ctx, text.toUpperCase(), maxWidth - px * 2.4, spacing)
  const w = measureSpaced(ctx, label, spacing) + px * 2.4
  const h = CHIP_HEIGHT * (px / CHIP_FONT_PX)
  roundRectPath(ctx, cx - w / 2, y, w, h, h / 2)
  ctx.fillStyle = PALETTE.lime
  ctx.fill()
  // The soft shadow belongs to the pill, not to the dark text on it
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.fillStyle = PALETTE.limeInk
  drawSpaced(ctx, label, cx, y + h / 2 + px * TEXT_CAP * 0.5, spacing, 'center')
  ctx.restore()
  return w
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
 * matches a `px` display font so existing layouts keep their rhythm. Returns the drawn width.
 * `dotColor` is kept for call-site compatibility and colours the larger piece.
 */
export function drawWordmark(
  ctx: Ctx,
  x: number,
  baseline: number,
  px: number,
  align: 'left' | 'center' = 'left',
  dotColor: string = PALETTE.white,
): number {
  const g = WORDMARK
  const s = (px * BEBAS_CAP) / WORDMARK_CAP
  const total = g.vb.w * s
  const start = (align === 'left' ? x : x - total / 2) - g.vb.x * s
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
