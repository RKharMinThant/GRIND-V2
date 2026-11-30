// Draws the four share cards. Each card is a stack of blocks (label, hero, chip, stats...);
// `compose` places the stack for the chosen style and keeps it inside the size's safe zone.
import { workoutStats, weekStats } from './cardData'
import { canvasToPng } from './share'
import {
  BEBAS_CAP,
  CHIP_HEIGHT,
  PALETTE,
  TEXT_CAP,
  TONE_COLOR,
  displayFont,
  drawChip,
  drawImageCover,
  drawRing,
  drawScrim,
  drawSparkline,
  drawSpaced,
  drawWordmark,
  ellipsize,
  ensureFonts,
  fitFontSize,
  measureSpaced,
  roundRectPath,
  textFont,
  withAlpha,
  wrapLines,
  type Ctx,
  type DrawableImage,
  type Tone,
} from './canvas'
import { SIDE_MARGIN, type CardSize, type CardSizeId } from './sizes'
import type { AgeCardData, CardData, CardOptions, CardStyle, PrCardData, Stat, WeekCardData, WorkoutCardData } from './types'

type Metrics = {
  hero: number
  ring: number
  value: number
  label: number
  gap: number
  title: number
  wordmark: number
  spark: number
  pad: number
}

const METRICS: Record<CardSizeId, Metrics> = {
  story: { hero: 400, ring: 600, value: 80, label: 32, gap: 64, title: 340, wordmark: 72, spark: 170, pad: 48 },
  post: { hero: 340, ring: 470, value: 72, label: 30, gap: 50, title: 270, wordmark: 64, spark: 130, pad: 40 },
  square: { hero: 280, ring: 350, value: 64, label: 30, gap: 38, title: 210, wordmark: 60, spark: 100, pad: 32 },
}

type Theme = { ink: string; muted: string; sticker: boolean }

type Block = {
  h: number
  /** Space after this block; the size's default gap when omitted */
  gap?: number
  hero?: boolean
  draw: (ctx: Ctx, cx: number, y: number) => void
}

type Env = { m: Metrics; th: Theme; style: CardStyle; cw: number; size: CardSize }

const SPACING = 0.12

function labelBlock(env: Env, text: string, color?: string, gap?: number, scale = 1): Block {
  const px = env.m.label * scale
  const h = px * TEXT_CAP
  return {
    h,
    gap,
    draw(ctx, cx, y) {
      const upper = text.toUpperCase()
      // Shrink a long line before cutting it
      const fit = fitFontSize(ctx, upper, (n) => textFont(n, 600), px, px * 0.68, env.cw, px * SPACING)
      ctx.font = textFont(fit, 600)
      ctx.fillStyle = color ?? env.th.muted
      const t = ellipsize(ctx, upper, env.cw, fit * SPACING)
      drawSpaced(ctx, t, cx, y + h, fit * SPACING, 'center')
    },
  }
}

function bebasBlock(
  env: Env,
  ctx: Ctx,
  text: string,
  maxSize: number,
  minSize: number,
  color: string,
  opts: { gap?: number; hero?: boolean } = {},
): Block {
  const size = fitFontSize(ctx, text, displayFont, maxSize, minSize, env.cw)
  ctx.font = displayFont(size)
  const shown = ellipsize(ctx, text, env.cw)
  const h = size * BEBAS_CAP
  return {
    h,
    gap: opts.gap,
    hero: opts.hero,
    draw(c, cx, y) {
      c.font = displayFont(size)
      c.fillStyle = color
      drawSpaced(c, shown, cx, y + h, 0, 'center')
    },
  }
}

/** Hero title: one line shrunk to fit, or two balanced lines when one line would get too small. */
function titleBlock(env: Env, ctx: Ctx, text: string, maxSize: number, minSize: number, gap: number): Block {
  const one = fitFontSize(ctx, text, displayFont, maxSize, minSize, env.cw)
  const words = text.split(/\s+/)
  if (one >= maxSize * 0.6 || words.length < 2) {
    return bebasBlock(env, ctx, text, maxSize, minSize, PALETTE.white, { gap, hero: true })
  }
  // Split where the two halves are closest in width
  let best = 1
  let bestDiff = Infinity
  ctx.font = displayFont(100)
  for (let i = 1; i < words.length; i++) {
    const diff = Math.abs(ctx.measureText(words.slice(0, i).join(' ')).width - ctx.measureText(words.slice(i).join(' ')).width)
    if (diff < bestDiff) {
      bestDiff = diff
      best = i
    }
  }
  const balanced = [words.slice(0, best).join(' '), words.slice(best).join(' ')]
  const size = Math.min(
    maxSize,
    ...balanced.map((l) => fitFontSize(ctx, l, displayFont, maxSize, minSize * 0.7, env.cw)),
  )
  ctx.font = displayFont(size)
  const measure = (t: string) => ctx.measureText(t).width
  // Balanced halves when both fit; otherwise wrap by words and cut only the end of the last line
  const lines = balanced.every((l) => measure(l) <= env.cw) ? balanced : wrapLines(text, measure, env.cw, 2)
  const lineH = size * BEBAS_CAP
  const lead = size * 0.14
  return {
    h: lineH * lines.length + lead * (lines.length - 1),
    gap,
    hero: true,
    draw(c, cx, y) {
      c.font = displayFont(size)
      c.fillStyle = PALETTE.white
      lines.forEach((l, i) => drawSpaced(c, l, cx, y + lineH * (i + 1) + lead * i, 0, 'center'))
    },
  }
}

function chipBlock(env: Env, text: string, gap?: number): Block {
  const k = env.m.label / 32
  return {
    h: CHIP_HEIGHT * k,
    gap,
    draw(ctx, cx, y) {
      drawChip(ctx, text, cx, y, env.cw, 34 * k)
    },
  }
}

function statsBlock(env: Env, ctx: Ctx, stats: Stat[]): Block | null {
  if (stats.length === 0) return null
  const { m, th } = env
  const panel = env.style === 'solid'
  const cols = stats.length <= 3 ? stats.length : stats.length === 4 ? 2 : 3
  const rows: Stat[][] = []
  for (let i = 0; i < stats.length; i += cols) rows.push(stats.slice(i, i + cols))
  const pad = panel ? m.pad : 0
  const inner = env.cw - pad * 2
  const cellW = inner / cols
  const valueH = m.value * BEBAS_CAP
  const labelPx = m.label * 0.92
  const labelH = labelPx * TEXT_CAP
  const rowH = valueH + 16 + labelH
  const rowGap = m.gap * 0.7
  const h = rows.length * rowH + (rows.length - 1) * rowGap + pad * 2

  // Value (and unit) sizes are fixed up front so the draw pass is only painting
  const cells = rows.map((row) =>
    row.map((s) => {
      const unitPx = m.value * 0.4
      ctx.font = textFont(unitPx, 700)
      const unitW = s.unit ? measureSpaced(ctx, s.unit, unitPx * 0.06) + unitPx * 0.3 : 0
      const vs = fitFontSize(ctx, s.value, displayFont, m.value, m.value * 0.55, cellW - 28 - unitW)
      ctx.font = displayFont(vs)
      return { s, vs, vw: ctx.measureText(s.value).width, unitPx, unitW }
    }),
  )

  return {
    h,
    gap: m.gap * 1.1,
    draw(c, cx, y) {
      const left = cx - env.cw / 2
      if (panel) {
        roundRectPath(c, left, y, env.cw, h, 44)
        c.fillStyle = PALETTE.surface
        c.fill()
      }
      rows.forEach((row, ri) => {
        const ry = y + pad + ri * (rowH + rowGap)
        const start = left + pad + ((cols - row.length) * cellW) / 2
        cells[ri].forEach((cell, ci) => {
          const ccx = start + cellW * ci + cellW / 2
          const total = cell.vw + cell.unitW
          c.font = displayFont(cell.vs)
          c.fillStyle = TONE_COLOR[cell.s.tone ?? 'white']
          drawSpaced(c, cell.s.value, ccx - total / 2, ry + valueH, 0)
          if (cell.s.unit) {
            c.font = textFont(cell.unitPx, 700)
            c.fillStyle = th.muted
            drawSpaced(c, cell.s.unit, ccx - total / 2 + cell.vw + cell.unitPx * 0.3, ry + valueH, cell.unitPx * 0.06)
          }
          c.font = textFont(labelPx, 600)
          c.fillStyle = th.muted
          const l = ellipsize(c, cell.s.label.toUpperCase(), cellW - 24, labelPx * SPACING)
          drawSpaced(c, l, ccx, ry + valueH + 16 + labelH, labelPx * SPACING, 'center')
          if (panel && ci < row.length - 1 && row.length === cols) {
            c.fillStyle = 'rgba(255, 255, 255, 0.08)'
            c.fillRect(start + cellW * (ci + 1) - 1, ry, 2, rowH)
          }
        })
      })
    },
  }
}

function sparkBlock(env: Env, values: number[], color: string, caption: string): Block | null {
  if (values.length < 2) return null
  const w = Math.min(env.cw, 760)
  const capPx = env.m.label * 0.85
  const capH = capPx * TEXT_CAP
  const h = env.m.spark + 16 + capH
  return {
    h,
    gap: env.m.gap,
    draw(ctx, cx, y) {
      drawSparkline(ctx, cx - w / 2, y, w, env.m.spark, values, color, env.m.spark > 120 ? 9 : 7)
      ctx.font = textFont(capPx, 600)
      ctx.fillStyle = env.th.muted
      drawSpaced(ctx, caption.toUpperCase(), cx, y + h, capPx * SPACING, 'center')
    },
  }
}

/* ── Composition ─────────────────────────────────────────────────────────────── */

function compose(
  ctx: Ctx,
  env: Env,
  blocks: (Block | null)[],
  footer: string,
  accent: string,
): void {
  const { m, size, style, th } = env
  const W = size.width
  const H = size.height
  const cx = W / 2
  const list = blocks.filter((b): b is Block => b != null)
  const gapOf = (b: Block) => b.gap ?? m.gap
  const total = list.reduce((s, b, i) => s + b.h + (i < list.length - 1 ? gapOf(b) : 0), 0)

  const wmCap = m.wordmark * BEBAS_CAP
  const footPx = m.label * 0.95
  const footH = footPx * TEXT_CAP

  const drawStack = (y0: number) => {
    // A soft wash of the accent behind the hero, the instrument look
    if (style === 'solid') {
      let y = y0
      for (const b of list) {
        if (b.hero) {
          const cy = y + b.h / 2
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, W * 0.62)
          g.addColorStop(0, withAlpha(accent, 0.2))
          g.addColorStop(1, withAlpha(accent, 0))
          ctx.save()
          ctx.fillStyle = g
          ctx.fillRect(-W, -H, W * 3, H * 3)
          ctx.restore()
        }
        y += b.h + gapOf(b)
      }
    }
    let y = y0
    for (const b of list) {
      ctx.save()
      b.draw(ctx, cx, y)
      ctx.restore()
      y += b.h + gapOf(b)
    }
  }

  const footerAt = (baseline: number) => {
    ctx.font = textFont(footPx, 600)
    ctx.fillStyle = th.muted
    drawSpaced(ctx, footer.toUpperCase(), cx, baseline, footPx * SPACING, 'center')
  }

  if (style === 'sticker') {
    // Compact and centred: wordmark, the stack, the date, as one group
    const gapWm = m.gap
    const groupH = wmCap + gapWm + total + gapWm * 0.9 + footH
    const scale = Math.min(1, (H * 0.9) / groupH)
    const top = (H - groupH * scale) / 2
    ctx.save()
    ctx.translate(cx, top)
    ctx.scale(scale, scale)
    ctx.translate(-cx, 0)
    drawWordmark(ctx, cx, wmCap, m.wordmark, 'center')
    ctx.save()
    ctx.translate(0, wmCap + gapWm)
    drawStack(0)
    ctx.restore()
    footerAt(wmCap + gapWm + total + gapWm * 0.9 + footH)
    ctx.restore()
    return
  }

  const top = size.safeTop
  const bottom = H - size.safeBottom
  drawWordmark(ctx, SIDE_MARGIN, top + wmCap, m.wordmark, 'left')
  footerAt(bottom)

  const start = top + wmCap + m.gap
  const end = bottom - footH - m.gap
  const avail = end - start
  const scale = Math.min(1, avail / total)
  const used = total * scale
  const y0 = style === 'photo' ? end - used : start + (avail - used) / 2
  ctx.save()
  ctx.translate(cx, y0)
  ctx.scale(scale, scale)
  ctx.translate(-cx, 0)
  drawStack(0)
  ctx.restore()
}

/* ── Cards ───────────────────────────────────────────────────────────────────── */

function workoutBlocks(env: Env, ctx: Ctx, d: WorkoutCardData, o: CardOptions): (Block | null)[] {
  const { m } = env
  const sub = d.subtitle ? labelBlock(env, d.subtitle, env.th.sticker ? PALETTE.white : PALETTE.lime, m.gap * 0.9, 1.1) : null
  return [
    titleBlock(env, ctx, d.title.toUpperCase(), m.title, 96, sub ? m.gap * 0.45 : m.gap),
    sub,
    d.streak >= 2 ? chipBlock(env, `${d.streak} day streak`, m.gap * 1.1) : null,
    statsBlock(env, ctx, workoutStats(d, o)),
  ]
}

function prBlocks(env: Env, ctx: Ctx, d: PrCardData): (Block | null)[] {
  const { m } = env
  const nameMax = m.title * 0.52
  const unitPx = m.hero * 0.3
  const line = `${d.unit} × ${d.reps}`
  return [
    labelBlock(env, 'New personal record', PALETTE.lime, m.gap * 0.55),
    bebasBlock(env, ctx, d.liftName.toUpperCase(), nameMax, 70, PALETTE.white, { gap: m.gap * 0.6 }),
    bebasBlock(env, ctx, d.weight, m.hero, m.hero * 0.5, PALETTE.lime, { gap: m.gap * 0.4, hero: true }),
    bebasBlock(env, ctx, line, unitPx, unitPx * 0.5, PALETTE.white, { gap: m.gap * 1.1 }),
    chipBlock(env, d.chip),
  ]
}

function weekBlocks(env: Env, ctx: Ctx, d: WeekCardData, o: CardOptions): (Block | null)[] {
  const { m } = env
  const D = m.ring
  const numPx = D * 0.4
  const subPx = m.label * 0.9
  const ring: Block = {
    h: D,
    hero: true,
    gap: m.gap * 1.1,
    draw(c, cx, y) {
      const cy = y + D / 2
      drawRing(c, cx, cy, D, d.sessions / d.goal, PALETTE.lime)
      const numH = numPx * BEBAS_CAP
      const subH = subPx * TEXT_CAP
      const top = cy - (numH + 18 + subH) / 2
      c.font = displayFont(numPx)
      c.fillStyle = PALETTE.white
      drawSpaced(c, `${d.sessions}/${d.goal}`, cx, top + numH, 0, 'center')
      c.font = textFont(subPx, 600)
      c.fillStyle = env.th.muted
      drawSpaced(c, d.goal === 1 ? 'SESSION' : 'SESSIONS', cx, top + numH + 18 + subH, subPx * SPACING, 'center')
    },
  }
  return [labelBlock(env, 'Weekly recap', PALETTE.lime, m.gap * 0.8), ring, statsBlock(env, ctx, weekStats(d, o))]
}

/** Same ±0.5 year rule as the app's own GRIND Age page (gapTone). */
export function ageTone(d: AgeCardData): Tone {
  return d.tone === 'accent' ? 'lime' : d.tone === 'danger' ? 'heart' : 'activity'
}

function ageBlocks(env: Env, ctx: Ctx, d: AgeCardData, o: CardOptions): (Block | null)[] {
  const { m } = env
  const tone = TONE_COLOR[ageTone(d)]
  const hide = o.hideRealAge
  const dirWord = d.direction === 'same' ? 'on par' : d.direction
  const sub = hide
    ? d.direction === 'same'
      ? 'ON PAR'
      : `YEARS ${dirWord.toUpperCase()}`
    : d.gapLabel.toUpperCase()
  const subPx = m.hero * 0.24
  const real: Stat[] = hide ? [] : [{ label: 'Real age', value: d.realAge }]
  return [
    labelBlock(env, hide ? 'GRIND Age vs real age' : 'GRIND Age', PALETTE.lime, m.gap * 0.8),
    bebasBlock(env, ctx, hide ? d.gap : d.grindAge, m.hero, m.hero * 0.5, TONE_COLOR.white, { gap: m.gap * 0.55, hero: true }),
    bebasBlock(env, ctx, sub, subPx, subPx * 0.5, tone, { gap: m.gap * 1.1 }),
    sparkBlock(env, d.history, tone, `Last ${d.history.length} weeks`),
    statsBlock(env, ctx, real),
  ]
}

/* ── Entry point ─────────────────────────────────────────────────────────────── */

export function footerFor(d: CardData): string {
  return d.kind === 'week' ? d.rangeLabel : d.kind === 'workout' || d.kind === 'pr' || d.kind === 'age' ? d.dateLabel : ''
}

/**
 * Draws one card onto `ctx`, which belongs to a canvas of `size`. Fonts must already be loaded
 * (see ensureFonts). `photo` is only used by the photo style.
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
  const usePhoto = style === 'photo' && photo != null
  const sticker = style === 'sticker'
  const th: Theme = {
    ink: PALETTE.white,
    muted: sticker ? 'rgba(255, 255, 255, 0.82)' : PALETTE.muted,
    sticker,
  }

  if (sticker) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
    ctx.shadowBlur = 24
  } else {
    ctx.fillStyle = PALETTE.black
    ctx.fillRect(0, 0, W, H)
    if (usePhoto) {
      drawImageCover(ctx, photo, W, H)
      const top = ctx.createLinearGradient(0, 0, 0, H * 0.22)
      top.addColorStop(0, 'rgba(0, 0, 0, 0.45)')
      top.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = top
      ctx.fillRect(0, 0, W, H * 0.22)
      drawScrim(ctx, W, H, H * 0.42)
      ctx.shadowColor = 'rgba(0, 0, 0, 0.4)'
      ctx.shadowBlur = 14
    }
  }

  const env: Env = {
    m: METRICS[size.id],
    th,
    style: usePhoto || style !== 'photo' ? style : 'solid',
    cw: sticker ? 780 : W - SIDE_MARGIN * 2,
    size,
  }

  switch (data.kind) {
    case 'workout':
      compose(ctx, env, workoutBlocks(env, ctx, data, options), footerFor(data), PALETTE.lime)
      break
    case 'pr':
      compose(ctx, env, prBlocks(env, ctx, data), footerFor(data), PALETTE.lime)
      break
    case 'week':
      compose(ctx, env, weekBlocks(env, ctx, data, options), footerFor(data), PALETTE.lime)
      break
    case 'age':
      compose(ctx, env, ageBlocks(env, ctx, data, options), footerFor(data), TONE_COLOR[ageTone(data)])
      break
  }
  ctx.restore()
}

/** Every string a card draws, so the fonts are loaded for those exact glyphs. */
export function cardText(d: CardData): string {
  const parts = Object.values(d).filter((v): v is string => typeof v === 'string')
  const all = parts.join(' ')
  return `${all} ${all.toUpperCase()}`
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
