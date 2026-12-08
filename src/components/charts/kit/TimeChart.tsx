import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useElementWidth } from '../../../hooks/useElementWidth'
import type { Bucket, Marker, Polarity, Reference, Series } from '../../../lib/metrics/types'
import { ChartTable } from './ChartTable'
import { formatAxis, formatBucketDate, formatTick, formatValue, toDay, toISO } from './format'
import { bucketDays, dateTicks, isolatedPoints, nearestIndex, niceScale, runPaths, segmentRuns, yExtent, type XY } from './helpers'
import { Legend } from './Legend'
import { seriesColor } from './palette'

export type TimeChartKind = 'line' | 'bar' | 'stacked-bar'

export type TimeChartProps = {
  series: Series[]
  kind?: TimeChartKind
  bucket?: Bucket
  reference?: Reference
  /** Extra markers; markers on series are drawn too */
  markers?: Marker[]
  /** Accepted for API symmetry with Metric; drawing is polarity-neutral */
  polarity?: Polarity
  height?: number
  /** Show the legend (default: when there are 2+ series) */
  legend?: boolean
  /** Show the Table toggle (default true) */
  tableToggle?: boolean
  /** Show the date range under the plot (default true; the metric page shows it in its header instead) */
  showRange?: boolean
  /** Accessible name, e.g. the metric title */
  title?: string
  locale?: string
  className?: string
}

type Model = { days: number[]; isos: string[]; vals: (number | null)[][]; totals: number[] }

function buildModel(series: Series[]): Model {
  const maps = series.map((s) => {
    const m = new Map<number, number | null>()
    for (const p of s.points) {
      const d = toDay(p.date)
      if (!m.has(d)) m.set(d, Number.isFinite(p.value as number) ? p.value : null)
    }
    return m
  })
  const set = new Set<number>()
  for (const m of maps) for (const d of m.keys()) set.add(d)
  const days = [...set].sort((a, b) => a - b)
  const vals = maps.map((m) => days.map((d) => m.get(d) ?? null))
  const totals = days.map((_, i) => vals.reduce((a, v) => a + (v[i] ?? 0), 0))
  return { days, isos: days.map(toISO), vals, totals }
}

type Geo = {
  w: number
  h: number
  padL: number
  padR: number
  padT: number
  plotW: number
  plotH: number
  slot: number
  gap: number
  cx: number[] // centre x per index
  y: (v: number) => number
  y0: number
  yTicks: { v: number; y: number; label: string }[]
  xTicks: { x: number; label: string; anchor: 'start' | 'middle' | 'end' }[]
}

function buildGeo(m: Model, kind: TimeChartKind, bucket: Bucket, ref: Reference | undefined, w: number, h: number, locale?: string): Geo {
  const padT = 8
  const padB = 22
  const n = m.days.length
  const numeric: number[] =
    kind === 'stacked-bar' ? m.totals.filter((_, i) => m.vals.some((v) => v[i] != null)) : m.vals.flat().filter((v): v is number => v != null)
  const [lo, hi] = yExtent(kind, numeric, ref?.value)
  const { domain, ticks } = niceScale(lo, hi, 4)
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1
  const labels = ticks.map((t) => formatAxis(t, step, locale))
  const padL = 4
  const padR = Math.max(...labels.map((l) => l.length), 2) * 6.6 + 10
  const plotW = Math.max(40, w - padL - padR)
  const plotH = Math.max(40, h - padT - padB)
  const y = (v: number) => padT + plotH - ((v - domain[0]) / (domain[1] - domain[0] || 1)) * plotH
  const d0 = m.days[0] ?? 0
  const d1 = m.days[n - 1] ?? 0
  const bd = bucketDays(bucket)
  const isBar = kind !== 'line'
  const spanDays = isBar ? d1 - d0 + bd : d1 - d0
  const dayW = spanDays > 0 ? plotW / spanDays : 0
  const xOf = (d: number) => (spanDays > 0 ? padL + (d - d0) * dayW + (isBar ? (bd * dayW) / 2 : 0) : padL + plotW / 2)
  const slot = isBar ? bd * dayW : 0
  const gap = slot >= 7 ? 2 : slot >= 3.5 ? 1 : 0
  const maxX = Math.max(2, Math.floor(plotW / 62))
  const rawTicks = n ? dateTicks(d0, d1, maxX) : []
  const first = rawTicks[0]?.day
  const xTicks = rawTicks.map((t) => {
    const x = xOf(t.day)
    const showYear = t.day === first || new Date(t.day * 86_400_000).getUTCMonth() === 0
    const label = formatTick(t.day, t.unit, showYear && t.unit === 'month', locale)
    const anchor: 'start' | 'middle' | 'end' = x - label.length * 3.2 < padL - 6 ? 'start' : x + label.length * 3.2 > w - 2 ? 'end' : 'middle'
    return { x, label, anchor }
  })
  return {
    w,
    h,
    padL,
    padR,
    padT,
    plotW,
    plotH,
    slot,
    gap,
    cx: m.days.map(xOf),
    y,
    y0: y(Math.max(domain[0], Math.min(0, domain[1]))),
    yTicks: ticks.map((v, i) => ({ v, y: y(v), label: labels[i] })),
    xTicks,
  }
}

type PlotProps = { m: Model; geo: Geo; kind: TimeChartKind; series: Series[]; reference?: Reference; markers: (Marker & { color: string })[] }

/** Path for a bar with only the top corners rounded */
function barPath(x: number, y: number, w: number, h: number, r: number): string {
  if (r <= 0) return `M${x},${y}h${w}v${h}h${-w}z`
  return `M${x},${y + h}V${y + r}a${r},${r} 0 0 1 ${r},${-r}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}V${y + h}z`
}

/** Index of the last series with a drawn segment in bucket i */
function lastSeg(m: Model, series: Series[], i: number): number {
  for (let si = series.length - 1; si >= 0; si--) {
    const v = m.vals[si][i]
    if (v != null && v > 0) return si
  }
  return -1
}

/** The rect(s) of one bucket's bar (one per series when stacked), shared by the plot and the scrub highlight */
function barRects(m: Model, geo: Geo, kind: TimeChartKind, series: Series[], colors: string[], i: number): React.ReactNode[] {
  const bw = Math.max(1, geo.slot - geo.gap)
  const out: React.ReactNode[] = []
  let acc = 0
  series.forEach((s, si) => {
    const v = m.vals[si][i]
    if (v == null || v <= 0) return
    const stacked = kind === 'stacked-bar'
    const base = stacked ? acc : 0
    acc += v
    const yTop = geo.y(base + v)
    const yBot = geo.y(base)
    // 2px surface gap between stacked segments (not above the first)
    const trim = stacked && base > 0 && yBot - yTop > 3 ? 2 : 0
    const h = yBot - yTop - trim
    if (h <= 0) return
    // Rounded top corners on the topmost segment only; stacked segments underneath stay square
    const top = !stacked || si === lastSeg(m, series, i)
    out.push(<path key={`${i}-${s.id}`} d={barPath(geo.cx[i] - bw / 2, yTop, bw, h, top ? Math.min(bw / 2, 4, h) : 0)} fill={colors[si]} />)
  })
  return out
}

/** Static layer: grid, bars/lines, reference, markers. Memoised so scrubbing never re-renders it. */
const Plot = memo(function Plot({ m, geo, kind, series, reference: ref, markers }: PlotProps) {
  const n = series.length
  const colors = series.map((_, i) => seriesColor(kind, n, i))
  const right = geo.padL + geo.plotW
  const content: React.ReactNode[] = []

  if (kind === 'line') {
    series.forEach((s, si) => {
      const pts: (XY | null)[] = m.vals[si].map((v, i) => (v == null ? null : { x: geo.cx[i], y: geo.y(v) }))
      const runs = segmentRuns(pts)
      const dots = isolatedPoints(runs)
      const showAll = m.days.length <= 14
      content.push(
        <g key={s.id} className="tc-line" style={{ color: colors[si] }}>
          {n === 1 &&
            runs
              .filter((r) => r.length > 1)
              .map((r, i) => (
                <path key={`a${i}`} d={`${runPaths([r])[0]}L${r[r.length - 1].x},${geo.padT + geo.plotH}L${r[0].x},${geo.padT + geo.plotH}Z`} fill="currentColor" fillOpacity={0.15} stroke="none" />
              ))}
          {runPaths(runs).map((d, i) => (
            <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {(showAll ? pts.filter((p): p is XY => p != null) : dots).map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={4} fill="currentColor" stroke="var(--surface)" strokeWidth={2} />
          ))}
        </g>,
      )
    })
    // Direct labels at line ends: 2–4 series, wide enough to avoid collisions
    if (n >= 2 && n <= 4 && geo.plotW >= 240) {
      const ends = series
        .map((s, si) => {
          let li = -1
          for (let i = m.vals[si].length - 1; i >= 0; i--) if (m.vals[si][i] != null) { li = i; break }
          return li < 0 ? null : { si, label: s.label, x: geo.cx[li], y: geo.y(m.vals[si][li] as number) - 10 }
        })
        .filter((e): e is { si: number; label: string; x: number; y: number } => e != null)
        .sort((a, b) => a.y - b.y)
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 12) ends[i].y = ends[i - 1].y + 12
      for (const e of ends) {
        content.push(
          <text key={`dl-${e.si}`} x={Math.min(e.x, right)} y={Math.max(e.y, geo.padT + 8)} textAnchor="end" className="tc-direct">
            {e.label}
          </text>,
        )
      }
    }
  } else {
    m.days.forEach((_, i) => content.push(...barRects(m, geo, kind, series, colors, i)))
  }

  return (
    <g>
      {geo.yTicks.map((t) => (
        <g key={t.v}>
          <line x1={geo.padL} x2={right} y1={t.y} y2={t.y} className="tc-grid" />
          <text x={right + 8} y={t.y} textAnchor="start" dominantBaseline="central" className="tc-tick">
            {t.label}
          </text>
        </g>
      ))}
      {content}
      {ref && (
        <g>
          <line x1={geo.padL} x2={right} y1={geo.y(ref.value)} y2={geo.y(ref.value)} className="tc-ref" />
          <text x={right} y={geo.y(ref.value) - 4} textAnchor="end" className="tc-ref-label">
            {ref.label}
          </text>
        </g>
      )}
      {markers.map((mk, i) => {
        const di = m.days.indexOf(toDay(mk.date))
        const x = di >= 0 ? geo.cx[di] : null
        if (x == null) return null
        return <circle key={i} cx={x} cy={geo.y(mk.value)} r={5} fill={mk.color} stroke="var(--surface)" strokeWidth={2} className="tc-marker" />
      })}
      {geo.xTicks.map((t, i) => (
        <text key={i} x={t.x} y={geo.h - 6} textAnchor={t.anchor} className="tc-tick">
          {t.label}
        </text>
      ))}
    </g>
  )
})

function readoutText(m: Model, series: Series[], i: number, bucket: Bucket, markers: Marker[], locale?: string): string {
  const parts = series.map((s, si) => `${series.length > 1 ? `${s.label} ` : ''}${formatValue(m.vals[si][i], s.unit, undefined, locale)}`)
  const mk = markers.filter((x) => toDay(x.date) === m.days[i]).map((x) => x.label)
  return `${formatBucketDate(m.isos[i], bucket, locale)}: ${parts.join(', ')}${mk.length ? `. ${mk.join(', ')}` : ''}`
}

export function TimeChart({
  series,
  kind = 'line',
  bucket = 'day',
  reference,
  markers: extraMarkers,
  height = 220,
  legend,
  tableToggle = true,
  showRange = true,
  title,
  locale,
  className,
}: TimeChartProps) {
  const [wrapRef, width] = useElementWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  /** Index announced to screen readers: set by the keyboard only, so hover and drag stay silent */
  const [announced, setAnnounced] = useState<number | null>(null)
  const [showTable, setShowTable] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<SVGRectElement>(null)
  const pointerType = useRef<string>('mouse')
  const uid = useId()

  const model = useMemo(() => buildModel(series), [series])
  const hasData = model.vals.some((v) => v.some((x) => x != null))
  const geo = useMemo(
    () => (width > 0 && hasData ? buildGeo(model, kind, bucket, reference, width, height, locale) : null),
    [model, kind, bucket, reference, width, height, hasData, locale],
  )
  const markers = useMemo(() => {
    const out: (Marker & { color: string })[] = []
    series.forEach((s, i) => (s.markers ?? []).forEach((mk) => out.push({ ...mk, color: seriesColor(kind, series.length, i) })))
    ;(extraMarkers ?? []).forEach((mk) => out.push({ ...mk, color: seriesColor(kind, series.length, 0) }))
    return out
  }, [series, extraMarkers, kind])

  const setIdx = useCallback((i: number | null) => setActive((prev) => (prev === i ? prev : i)), [])

  const indexFromEvent = (clientX: number) => {
    const el = overlayRef.current
    if (!el || !geo) return null
    const r = el.getBoundingClientRect()
    return nearestIndex(geo.cx, clientX - r.left + geo.padL)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    pointerType.current = e.pointerType
    setAnnounced(null)
    setIdx(indexFromEvent(e.clientX))
  }
  const onPointerMove = (e: React.PointerEvent) => {
    pointerType.current = e.pointerType
    // Touch moves only arrive while dragging (pan-y hands vertical scrolls to the browser)
    setIdx(indexFromEvent(e.clientX))
  }
  const onPointerLeave = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') setIdx(null)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const n = model.days.length
    if (!n) return
    let next: number | null = null
    if (e.key === 'ArrowLeft') next = active == null ? n - 1 : Math.max(0, active - 1)
    else if (e.key === 'ArrowRight') next = active == null ? n - 1 : Math.min(n - 1, active + 1)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = n - 1
    else if (e.key === 'Escape') {
      setIdx(null)
      setAnnounced(null)
      return
    }
    if (next != null) {
      e.preventDefault()
      setIdx(next)
      setAnnounced(next)
    }
  }

  // Touch readouts persist after lift; tapping elsewhere dismisses them
  useEffect(() => {
    if (active == null) return
    const off = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && !rootRef.current?.contains(e.target as Node)) setActive(null)
    }
    document.addEventListener('pointerdown', off)
    return () => document.removeEventListener('pointerdown', off)
  }, [active])

  const multi = series.length > 1
  const showLegend = legend ?? multi
  const readoutLines = multi ? 3 : 1
  const aIdx = active != null && active < model.days.length ? active : null
  const liveIdx = announced != null && announced < model.days.length ? announced : null
  const liveText = liveIdx != null ? readoutText(model, series, liveIdx, bucket, markers, locale) : ''
  const total = kind === 'stacked-bar' && multi
  const rangeText = model.days.length
    ? `${formatBucketDate(model.isos[0], bucket, locale)} – ${formatBucketDate(model.isos[model.isos.length - 1], bucket, locale)}`
    : ''
  const ariaLabel = `${title ?? series[0]?.label ?? 'Chart'}, ${kind === 'line' ? 'line' : 'bar'} chart. Use arrow keys to inspect values.`

  return (
    <div ref={rootRef} className={`tc${className ? ` ${className}` : ''}`}>
      {(showLegend || tableToggle) && (
        <div className="tc-toolbar">
          {showLegend ? <Legend series={series} kind={kind} /> : <span />}
          {tableToggle && hasData && (
            <button type="button" className="tc-table-btn" aria-expanded={showTable} aria-controls={`${uid}-table`} onClick={() => setShowTable((v) => !v)}>
              Table
            </button>
          )}
        </div>
      )}

      <div className="tc-readout" style={{ minHeight: readoutLines * 16 + 4 + (multi ? 16 : 0) }} aria-hidden>
        {aIdx == null ? (
          <span className="tc-readout-idle">{hasData ? 'Drag across the chart to inspect' : ''}</span>
        ) : (
          <>
            <span className="tc-readout-date">{formatBucketDate(model.isos[aIdx], bucket, locale)}</span>
            <span className="tc-readout-vals">
              {series.map((s, si) => (
                <span key={s.id} className="tc-readout-val">
                  {multi && <i className="tc-sw" style={{ background: seriesColor(kind, series.length, si) }} />}
                  {multi && <span className="tc-readout-name">{s.label}</span>}
                  <b>{formatValue(model.vals[si][aIdx], s.unit, undefined, locale)}</b>
                </span>
              ))}
              {total && (
                <span className="tc-readout-val tc-readout-total">
                  <span className="tc-readout-name">Total</span>
                  <b>{formatValue(model.totals[aIdx], series[0]?.unit ?? '', undefined, locale)}</b>
                </span>
              )}
            </span>
            {markers.some((x) => toDay(x.date) === model.days[aIdx]) && (
              <span className="tc-readout-mark">{markers.filter((x) => toDay(x.date) === model.days[aIdx]).map((x) => x.label).join(' · ')}</span>
            )}
          </>
        )}
      </div>

      <div ref={wrapRef} className="tc-plot" style={{ height }}>
        {geo ? (
          <div
            className="tc-focus"
            tabIndex={0}
            role="group"
            aria-roledescription="chart"
            aria-label={ariaLabel}
            onKeyDown={onKeyDown}
            onBlur={() => pointerType.current === 'mouse' || setIdx(null)}
          >
            <svg width={geo.w} height={geo.h} viewBox={`0 0 ${geo.w} ${geo.h}`} className="tc-svg" aria-hidden>
              <Plot m={model} geo={geo} kind={kind} series={series} reference={reference} markers={markers} />
              {aIdx != null && (
                <g className="tc-cursor">
                  {kind !== 'line' && (
                    <>
                      {/* Dim every bar to ~45% by veiling the plot, then redraw the active one on top */}
                      <rect x={geo.padL} y={geo.padT} width={geo.plotW} height={geo.plotH} className="tc-dim" />
                      {barRects(model, geo, kind, series, series.map((_, si) => seriesColor(kind, series.length, si)), aIdx)}
                    </>
                  )}
                  {kind === 'line' && <line x1={geo.cx[aIdx]} x2={geo.cx[aIdx]} y1={geo.padT} y2={geo.padT + geo.plotH} className="tc-cross" />}
                  {kind === 'line' &&
                    series.map((s, si) => {
                      const v = model.vals[si][aIdx]
                      return v == null ? null : (
                        <circle
                          key={s.id}
                          cx={geo.cx[aIdx]}
                          cy={geo.y(v)}
                          r={5}
                          fill={seriesColor(kind, series.length, si)}
                          stroke="var(--surface)"
                          strokeWidth={2}
                        />
                      )
                    })}
                </g>
              )}
              <rect
                ref={overlayRef}
                x={geo.padL}
                y={0}
                width={geo.plotW}
                height={geo.h}
                fill="transparent"
                className="tc-hit"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerLeave={onPointerLeave}
              />
            </svg>
          </div>
        ) : (
          width > 0 && <div className="tc-empty">No data in this range</div>
        )}
      </div>

      <div className="sr-only" aria-live="polite" role="status">
        {liveText}
      </div>
      {hasData && showRange && <div className="tc-range">{rangeText}</div>}

      {tableToggle && showTable && <ChartTable id={`${uid}-table`} series={series} bucket={bucket} markers={markers} locale={locale} />}
    </div>
  )
}
