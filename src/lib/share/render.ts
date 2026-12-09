// Draws the four share cards. One layout for every card: a small GRIND wordmark top-left, and a
// left-aligned stack (kicker line, title, one hero number, quiet details) anchored bottom-left.
// Photo style puts that over the log photo with a scrim, or on pure black; sticker is transparent.
import { weekLines, workoutStats } from './cardData'
import { canvasToPng } from './share'
import {
  CAP,
  PALETTE,
  drawImageCover,
  drawScrim,
  drawWordmark,
  ellipsize,
  ensureFonts,
  fitFontSize,
  heroFont,
  textFont,
  wrapLines,
  type Ctx,
  type DrawableImage,
} from './canvas'
import { SIDE_MARGIN, type CardSize, type CardSizeId } from './sizes'
import type { AgeCardData, CardData, CardOptions, CardStyle, PrCardData, Stat, WeekCardData, WorkoutCardData } from './types'

/* ── Type scale (px on a 1080-wide canvas). Small text never goes below 34. ────────────────── */

const T = {
  kicker: 38, // "Workout · Tue, Nov 25", semibold, 60% white
  label: 36, // stat labels, regular, 60% white
  line: 40, // quiet detail lines, regular
  value: 56, // stat values, semibold
  title: 84, // workout name, bold
  hero: 200, // the one big number, rounded bold
  wordmark: 56,
}

/** Big type shrinks on shorter canvases; small type stays put so it stays readable. */
const BIG_SCALE: Record<CardSizeId, number> = { story: 1, post: 0.9, square: 0.8 }

/** Tracking on the hero only: SF Pro Display tightens at large sizes */
const HERO_TRACKING = -0.025

type Block = {
  /** Height from the top of the block to its lowest baseline */
  h: number
  /** Space below this block */
  gap: number
  draw: (ctx: Ctx, x: number, y: number) => void
}

type Env = { cw: number; big: number }

/** Workout cards carry a title and a stat grid; the other cards give the hero more room */
const HERO_ROOMY = 1.2

function withTracking(ctx: Ctx, px: number, fn: () => void) {
  const has = 'letterSpacing' in ctx
  const prev = has ? ctx.letterSpacing : ''
  if (has) ctx.letterSpacing = `${(px * HERO_TRACKING).toFixed(1)}px`
  fn()
  if (has) ctx.letterSpacing = prev
}

/* ── Blocks ──────────────────────────────────────────────────────────────────── */

/** One line of small text; shrinks a little, then ellipsizes. */
function textLine(env: Env, ctx: Ctx, text: string, o: { px: number; weight: number; color: string; gap: number }): Block {
  const px = fitFontSize(ctx, text, (n) => textFont(n, o.weight), o.px, Math.max(34, o.px - 4), env.cw)
  ctx.font = textFont(px, o.weight)
  const shown = ellipsize(ctx, text, env.cw)
  return {
    h: px * CAP,
    gap: o.gap,
    draw(c, x, y) {
      c.font = textFont(px, o.weight)
      c.fillStyle = o.color
      c.fillText(shown, x, y + px * CAP)
    },
  }
}

const kicker = (env: Env, ctx: Ctx, text: string, gap: number) =>
  textLine(env, ctx, text, { px: T.kicker, weight: 600, color: PALETTE.muted, gap })

/** Workout name: up to two lines, shrinking before it cuts the end of the last line. */
function titleBlock(env: Env, ctx: Ctx, text: string, gap: number): Block {
  const max = Math.round(T.title * env.big)
  const font = (n: number) => textFont(n, 700)
  let px = max
  let lines: string[] = []
  for (const n of [max, Math.round(max * 0.86), Math.round(max * 0.76)]) {
    px = n
    ctx.font = font(n)
    const measure = (t: string) => ctx.measureText(t).width
    lines = wrapLines(text, measure, env.cw, 2)
    if (!lines.some((l) => l.endsWith('…') && !text.endsWith('…'))) break
  }
  const lead = px * 1.12
  return {
    h: px * CAP + lead * (lines.length - 1),
    gap,
    draw(c, x, y) {
      c.font = font(px)
      c.fillStyle = PALETTE.white
      lines.forEach((l, i) => c.fillText(l, x, y + px * CAP + lead * i))
    },
  }
}

type Seg = { text: string; /** fraction of the hero size */ k: number; color?: string; weight?: number; space?: number }

/**
 * The one big number, with its units set smaller on the same baseline: "1h 20m", "90 kg × 8".
 * Shrinks as a whole to fit the width.
 */
function heroBlock(env: Env, ctx: Ctx, segs: Seg[], gap: number, scale = 1): Block {
  const fontOf = (s: Seg, px: number) => (s.k === 1 ? heroFont(px) : textFont(Math.round(px * s.k), s.weight ?? 600))
  const widthAt = (px: number) =>
    segs.reduce((w, s) => {
      ctx.font = fontOf(s, px)
      const track = s.k === 1 ? px * HERO_TRACKING * s.text.length : 0
      return w + ctx.measureText(s.text).width + track + (s.space ?? 0) * px
    }, 0)
  let px = Math.round(T.hero * env.big * scale)
  const w = widthAt(px)
  if (w > env.cw) px = Math.floor((px * env.cw) / w)
  return {
    h: px * CAP,
    gap,
    draw(c, x, y) {
      const base = y + px * CAP
      let cx = x
      for (const s of segs) {
        cx += (s.space ?? 0) * px
        c.font = fontOf(s, px)
        c.fillStyle = s.color ?? PALETTE.white
        if (s.k === 1) {
          withTracking(c, px, () => c.fillText(s.text, cx, base))
          cx += c.measureText(s.text).width + px * HERO_TRACKING * s.text.length
        } else {
          c.fillText(s.text, cx, base)
          cx += c.measureText(s.text).width
        }
      }
    },
  }
}

/** "1h 20m" → big digits, small letters. Anything else stays one big run. */
function durationSegs(text: string): Seg[] {
  const parts = text.match(/\d+|[^\d\s]+|\s+/g) ?? [text]
  const segs: Seg[] = []
  let pendingSpace = 0
  for (const p of parts) {
    if (/^\s+$/.test(p)) {
      pendingSpace = 0.12
      continue
    }
    const digits = /^\d+$/.test(p)
    segs.push({ text: p, k: digits ? 1 : 0.42, space: pendingSpace + (digits ? 0 : 0.03) })
    pendingSpace = 0
  }
  return segs
}

/** Label above value, up to three columns; the grid keeps its column width when fewer stats show. */
function statGrid(env: Env, ctx: Ctx, stats: Stat[], gap: number): Block | null {
  if (stats.length === 0) return null
  const colW = env.cw / 3
  const inner = colW - 24
  const labelH = T.label * CAP
  const valueH = T.value * CAP
  const between = 22
  const cells = stats.map((s) => {
    const unitPx = 38
    ctx.font = textFont(unitPx, 600)
    const unitW = s.unit ? ctx.measureText(` ${s.unit}`).width : 0
    const vpx = fitFontSize(ctx, s.value, (n) => textFont(n, 600), T.value, 40, inner - unitW)
    ctx.font = textFont(T.label, 400)
    const label = ellipsize(ctx, s.label, inner)
    return { s, vpx, unitPx, label }
  })
  return {
    h: labelH + between + valueH,
    gap,
    draw(c, x, y) {
      cells.forEach((cell, i) => {
        const cx = x + colW * i
        c.font = textFont(T.label, 400)
        c.fillStyle = PALETTE.muted
        c.fillText(cell.label, cx, y + labelH)
        const base = y + labelH + between + valueH
        c.font = textFont(cell.vpx, 600)
        c.fillStyle = PALETTE.white
        c.fillText(cell.s.value, cx, base)
        if (cell.s.unit) {
          const vw = c.measureText(cell.s.value).width
          c.font = textFont(cell.unitPx, 600)
          c.fillStyle = PALETTE.muted
          c.fillText(` ${cell.s.unit}`, cx + vw, base)
        }
      })
    },
  }
}

/** Seven days: a filled lime dot for a day trained, a faint ring otherwise, the day's letter below. */
function dayStrip(env: Env, days: WeekCardData['days'], gap: number): Block {
  const D = Math.round(76 * Math.max(0.85, env.big))
  const step = Math.min((env.cw - D) / 6, D + 44)
  const letterPx = 34
  const h = D + 22 + letterPx * CAP
  return {
    h,
    gap,
    draw(c, x, y) {
      days.forEach((d, i) => {
        const cx = x + D / 2 + step * i
        const cy = y + D / 2
        c.beginPath()
        if (d.trained) {
          c.arc(cx, cy, D / 2, 0, Math.PI * 2)
          c.fillStyle = PALETTE.lime
          c.fill()
        } else {
          c.arc(cx, cy, D / 2 - 2.5, 0, Math.PI * 2)
          c.lineWidth = 5
          c.strokeStyle = PALETTE.faint
          c.stroke()
        }
        c.font = textFont(letterPx, 600)
        c.fillStyle = PALETTE.muted
        c.textAlign = 'center'
        c.fillText(d.letter, cx, y + D + 22 + letterPx * CAP)
        c.textAlign = 'left'
      })
    },
  }
}

/* ── Cards ───────────────────────────────────────────────────────────────────── */

function workoutBlocks(env: Env, ctx: Ctx, d: WorkoutCardData, o: CardOptions): (Block | null)[] {
  const hero = d.duration ? heroBlock(env, ctx, durationSegs(d.duration), 64) : null
  const stats = workoutStats(d, o, !hero)
  return [
    kicker(env, ctx, `Workout · ${d.dateLabel}`, 24),
    titleBlock(env, ctx, d.title, hero ? 44 : 64),
    hero,
    statGrid(env, ctx, stats, 56),
    d.streak >= 2 ? textLine(env, ctx, `${d.streak}-day streak`, { px: T.line, weight: 600, color: PALETTE.lime, gap: 0 }) : null,
  ]
}

/** "+2.5 kg est. 1RM" says more as "+2.5 kg est. 1RM since last time" */
export function prLine(chip: string): string {
  return /^\+.*(est\. 1RM|volume)$/.test(chip) ? `${chip} since last time` : chip
}

function prBlocks(env: Env, ctx: Ctx, d: PrCardData): (Block | null)[] {
  return [
    kicker(env, ctx, `New best · ${d.dateLabel}`, 24),
    titleBlock(env, ctx, d.liftName, 40),
    heroBlock(
      env,
      ctx,
      [
        { text: d.weight, k: 1 },
        { text: d.unit.toLowerCase(), k: 0.36, space: 0.06 },
        { text: `× ${d.reps}`, k: 0.5, color: PALETTE.muted, weight: 600, space: 0.16 },
      ],
      48,
      HERO_ROOMY,
    ),
    textLine(env, ctx, prLine(d.chip), { px: T.line, weight: 400, color: PALETTE.white, gap: 0 }),
  ]
}

function weekBlocks(env: Env, ctx: Ctx, d: WeekCardData, o: CardOptions): (Block | null)[] {
  const lines = weekLines(d, o)
  return [
    kicker(env, ctx, d.current ? 'This week' : d.rangeLabel, 44),
    heroBlock(
      env,
      ctx,
      [
        { text: String(d.sessions), k: 1 },
        { text: d.sessions === 1 ? 'session' : 'sessions', k: 0.3, space: 0.08 },
      ],
      56,
      HERO_ROOMY,
    ),
    dayStrip(env, d.days, lines.length ? 56 : 0),
    ...lines.map((l, i) =>
      textLine(env, ctx, l, { px: T.line, weight: 400, color: i === 0 ? PALETTE.white : PALETTE.muted, gap: i < lines.length - 1 ? 22 : 0 }),
    ),
  ]
}

/** Green for clearly younger, red for clearly older (the app's ±0.5 year rule), plain otherwise. */
export function ageColor(d: AgeCardData): string {
  return d.tone === 'accent' ? PALETTE.green : d.tone === 'danger' ? PALETTE.red : PALETTE.muted
}

function ageBlocks(env: Env, ctx: Ctx, d: AgeCardData, o: CardOptions): (Block | null)[] {
  const color = ageColor(d)
  const same = d.direction === 'same'
  // With the real age hidden, the gap is the hero: GRIND Age plus the gap would give the real age away
  const hero: Seg[] = o.hideRealAge
    ? [
        { text: same ? '0' : d.gap, k: 1 },
        { text: d.gap === '1.0' ? 'year' : 'years', k: 0.3, space: 0.08 },
      ]
    : [{ text: d.grindAge, k: 1 }]
  const line = same
    ? 'Same as your real age'
    : o.hideRealAge
      ? `${d.direction === 'younger' ? 'Younger' : 'Older'} than your real age`
      : `${d.gapLabel} than you`
  return [
    kicker(env, ctx, 'GRIND Age', 44),
    heroBlock(env, ctx, hero, 48, HERO_ROOMY),
    textLine(env, ctx, line, { px: T.line, weight: 600, color, gap: 22 }),
    o.hideRealAge ? null : textLine(env, ctx, `Real age ${d.realAge}`, { px: T.line, weight: 400, color: PALETTE.muted, gap: 0 }),
  ]
}

/* ── Composition ─────────────────────────────────────────────────────────────── */

function blocksFor(env: Env, ctx: Ctx, data: CardData, o: CardOptions): Block[] {
  const list =
    data.kind === 'workout'
      ? workoutBlocks(env, ctx, data, o)
      : data.kind === 'pr'
        ? prBlocks(env, ctx, data)
        : data.kind === 'week'
          ? weekBlocks(env, ctx, data, o)
          : ageBlocks(env, ctx, data, o)
  const out = list.filter((b): b is Block => b != null)
  if (out.length) out[out.length - 1] = { ...out[out.length - 1], gap: 0 }
  return out
}

const stackHeight = (bs: Block[]) => bs.reduce((s, b) => s + b.h + b.gap, 0)

/**
 * Draws one card onto `ctx`, which belongs to a canvas of `size`. Fonts must already be loaded
 * (see ensureFonts). `photo` is only used by the photo style; without one the card is pure black.
 */
export function drawCard(
  ctx: Ctx,
  size: CardSize,
  style: CardStyle,
  data: CardData,
  options: CardOptions = {},
  photo: DrawableImage | null = null,
): void {
  const { width: W, height: H } = size
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'

  const x = SIDE_MARGIN
  const top = Math.max(size.safeTop, SIDE_MARGIN)
  const bottom = H - Math.max(size.safeBottom, SIDE_MARGIN + 24)
  const wmCap = T.wordmark * CAP

  // Lay out first: shrink the big type until the stack clears the wordmark, scale it as a last resort
  const room = bottom - (top + wmCap + 96)
  const cw = W - SIDE_MARGIN * 2
  let big = BIG_SCALE[size.id]
  let blocks = blocksFor({ cw, big }, ctx, data, options)
  while (stackHeight(blocks) > room && big > 0.55) {
    big -= 0.05
    blocks = blocksFor({ cw, big }, ctx, data, options)
  }
  const total = stackHeight(blocks)
  const s = Math.min(1, room / total)
  const stackTop = bottom - total * s

  const usePhoto = style === 'photo' && photo != null
  if (style === 'photo') {
    ctx.fillStyle = PALETTE.black
    ctx.fillRect(0, 0, W, H)
    if (usePhoto) {
      drawImageCover(ctx, photo, W, H)
      // The bottom 55%, reaching higher when a tall stack needs it
      drawScrim(ctx, W, H, Math.max(0, Math.min(H * 0.45, stackTop - 160)), 0.7)
    }
  }
  // Over a photo (or as a sticker on someone's photo) the text carries a soft shadow
  if (style === 'sticker' || usePhoto) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'
    ctx.shadowBlur = 24
    ctx.shadowOffsetY = 4
  }

  drawWordmark(ctx, x, top + wmCap, T.wordmark)
  ctx.translate(x, stackTop)
  ctx.scale(s, s)
  let y = 0
  for (const b of blocks) {
    ctx.save()
    b.draw(ctx, 0, y)
    ctx.restore()
    y += b.h + b.gap
  }
  ctx.restore()
}

/** Every string a card draws, so the fonts are loaded for those exact glyphs. */
export function cardText(d: CardData): string {
  const parts = Object.values(d).filter((v): v is string => typeof v === 'string')
  return `${parts.join(' ')} Workout New best Real age since last time This week sessions GRIND Age years younger older than your real age streak lifted protein a day kcal bpm × ·`
}

// One canvas for every render: a fresh 8 MB bitmap per preview piles up on iOS
let shared: HTMLCanvasElement | null = null

/**
 * Draws and encodes a card. Fonts are awaited first; after that the draw and the encode start in
 * the same tick, so a concurrent render can't resize the shared canvas in between. The bitmap is
 * freed once the PNG exists.
 */
export async function renderCardPng(
  size: CardSize,
  style: CardStyle,
  data: CardData,
  options: CardOptions = {},
  photo: DrawableImage | null = null,
): Promise<Blob> {
  await ensureFonts(cardText(data))
  const canvas = (shared ??= document.createElement('canvas'))
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw images')
  drawCard(ctx, size, style, data, options, photo)
  // toBlob snapshots the bitmap synchronously, so the canvas can be released straight away
  const png = canvasToPng(canvas)
  canvas.width = 0
  canvas.height = 0
  return png
}
