import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GrindAgeOk } from '../health/grindAge'
import { addDays, startOfWeek, toLocalDateString } from '../lib/dates'
import type { LiftHistoryPoint } from '../lib/overload'
import { buildAgeCard, buildPrCard, buildWeekCard, buildWorkoutCard, liftUnit, weekRange } from '../lib/share/cardData'
import type { DrawableImage } from '../lib/share/canvas'
import { loadLogPhoto } from '../lib/share/photo'
import { renderCardPng } from '../lib/share/render'
import { isShareReady, renderKey } from '../lib/share/renderKey'
import { canCopyImage, copyImage, downloadBlob, shareImage } from '../lib/share/share'
import { CARD_SIZES, CARD_SIZE_IDS, type CardSizeId } from '../lib/share/sizes'
import type { CardData, CardOptions, CardStyle } from '../lib/share/types'
import type { PrKind, WeightUnit } from '../lib/strength'
import type { WeekStart } from '../lib/units'
import type { Log, Meal } from '../types/database'
import { safeLocalStorage } from '../health/storage'
import { Sheet, SheetCancel, SheetHeader } from './Sheet'

export type ShareTarget =
  | { kind: 'workout'; log: Log }
  | { kind: 'pr'; liftName: string; history: LiftHistoryPoint[]; targetId?: string; prKind?: PrKind; unit?: string | null }
  | { kind: 'week'; date: string }
  | { kind: 'age'; data: GrindAgeOk }

type Props = {
  target: ShareTarget | null
  onClose: () => void
  weightUnit: WeightUnit
  weekStart: WeekStart
  weeklyGoal: number
  streak: number
  logs: Log[]
  fetchAllHistory: () => Promise<LiftHistoryPoint[]>
  fetchWeekMeals: (from: string, to: string) => Promise<Meal[]>
  /** Replaces the Supabase download (dev preview) */
  loadPhoto?: (path: string) => Promise<DrawableImage>
}

const STORE_KEY = 'grind:share:v1'
const STYLE_LABEL: Record<CardStyle, string> = { photo: 'Photo', sticker: 'Sticker', solid: 'Solid' }
const TITLE: Record<ShareTarget['kind'], string> = {
  workout: 'Session',
  pr: 'Personal record',
  week: 'Weekly recap',
  age: 'GRIND Age',
}

function readPrefs(): { style: CardStyle; size: CardSizeId } {
  try {
    const raw = JSON.parse(safeLocalStorage()?.getItem(STORE_KEY) ?? 'null') as { style?: string; size?: string } | null
    const style = raw?.style === 'photo' || raw?.style === 'sticker' || raw?.style === 'solid' ? raw.style : 'solid'
    const size = raw?.size === 'story' || raw?.size === 'post' || raw?.size === 'square' ? raw.size : 'story'
    return { style, size }
  } catch {
    return { style: 'solid', size: 'story' }
  }
}

function writePrefs(style: CardStyle, size: CardSizeId) {
  try {
    safeLocalStorage()?.setItem(STORE_KEY, JSON.stringify({ style, size }))
  } catch {
    /* not saved */
  }
}

type PhotoState = 'none' | 'loading' | 'ready' | 'failed'

function releaseImage(img: DrawableImage | null) {
  if (img && typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) img.close()
}

export function ShareCardSheet({
  target: targetProp,
  onClose,
  weightUnit,
  weekStart,
  weeklyGoal,
  streak,
  logs,
  fetchAllHistory,
  fetchWeekMeals,
  loadPhoto = loadLogPhoto,
}: Props) {
  // Keep the last target on screen while the sheet slides away
  const lastTarget = useRef<ShareTarget | null>(targetProp)
  if (targetProp) lastTarget.current = targetProp
  const target = targetProp ?? lastTarget.current
  const open = Boolean(targetProp)

  const [prefs, setPrefs] = useState(readPrefs)
  const [options, setOptions] = useState<CardOptions>({})
  const [weekDate, setWeekDate] = useState(() => (target?.kind === 'week' ? target.date : toLocalDateString()))
  const [data, setData] = useState<CardData | null>(null)
  const [dataError, setDataError] = useState<string | null>(null)
  const [photo, setPhoto] = useState<DrawableImage | null>(null)
  const [photoVer, setPhotoVer] = useState(0)
  const [photoState, setPhotoState] = useState<PhotoState>('none')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [blobKey, setBlobKey] = useState<string | null>(null)
  const [rendering, setRendering] = useState(false)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [busy, setBusy] = useState<null | 'share' | 'save' | 'copy'>(null)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  /** The PNG and the render key it was drawn from; null while anything is stale */
  const blobRef = useRef<{ blob: Blob; key: string } | null>(null)
  const urlRef = useRef<string | null>(null)
  const busyRef = useRef(false)
  const renderId = useRef(0)
  const historyCache = useRef<LiftHistoryPoint[] | null>(null)

  /** Makes any render in flight discard its result */
  const invalidate = useCallback(() => {
    renderId.current++
  }, [])

  /** Drops the preview and the PNG, and makes any render in flight discard its result. */
  const clearPreview = useCallback(() => {
    renderId.current++
    blobRef.current = null
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
    setPreviewUrl(null)
    setBlobKey(null)
    setRendering(false)
  }, [])

  // Reset per target (the sheet component itself stays mounted)
  const targetKey = targetProp
  useEffect(() => {
    if (!targetKey) return
    setOptions({})
    setNote(null)
    setRenderError(null)
    setData(null)
    clearPreview()
    setWeekDate(targetKey.kind === 'week' ? targetKey.date : toLocalDateString())
    historyCache.current = null
  }, [targetKey, clearPreview])

  // Card data
  useEffect(() => {
    if (!targetKey) return
    let cancelled = false
    setDataError(null)
    if (targetKey.kind === 'workout') {
      setData(buildWorkoutCard(targetKey.log, streak))
      return
    }
    if (targetKey.kind === 'pr') {
      const card = buildPrCard({
        liftName: targetKey.liftName,
        history: targetKey.history,
        unit: liftUnit(targetKey.unit, weightUnit),
        targetId: targetKey.targetId,
        kind: targetKey.prKind,
      })
      setData(card)
      if (!card) setDataError("Couldn't load this record.")
      return
    }
    if (targetKey.kind === 'age') {
      setData(buildAgeCard(targetKey.data))
      return
    }
    // Stepping weeks: never keep the previous week's card or PNG around
    setData(null)
    clearPreview()
    const { from, to } = weekRange(weekDate, weekStart)
    void (async () => {
      try {
        historyCache.current ??= await fetchAllHistory()
        // Food is optional: a failed read just drops the food stats
        const meals = await fetchWeekMeals(from, to).catch(() => null)
        if (cancelled) return
        setData(
          buildWeekCard({
            logs,
            date: weekDate,
            weekStart,
            weeklyGoal,
            streak,
            history: historyCache.current ?? [],
            unit: weightUnit,
            meals,
          }),
        )
      } catch {
        if (!cancelled) setDataError("Couldn't load that week. Try again in a moment.")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [targetKey, weekDate, weekStart, weeklyGoal, streak, logs, weightUnit, fetchAllHistory, fetchWeekMeals, clearPreview])

  // Photo (workout only). The bitmap is closed when replaced, cancelled or the sheet closes.
  const photoPath = targetKey?.kind === 'workout' ? targetKey.log.photo_path : null
  useEffect(() => {
    if (!photoPath) {
      setPhoto(null)
      setPhotoVer((v) => v + 1)
      setPhotoState('none')
      return
    }
    let cancelled = false
    let loaded: DrawableImage | null = null
    setPhotoState('loading')
    loadPhoto(photoPath).then(
      (img) => {
        if (cancelled) {
          releaseImage(img)
          return
        }
        loaded = img
        setPhoto(img)
        setPhotoVer((v) => v + 1)
        setPhotoState('ready')
      },
      () => {
        if (cancelled) return
        setPhoto(null)
        setPhotoVer((v) => v + 1)
        setPhotoState('failed')
      },
    )
    return () => {
      cancelled = true
      setPhoto((cur) => (cur === loaded ? null : cur))
      releaseImage(loaded)
    }
  }, [photoPath, loadPhoto])

  const styles: CardStyle[] = photoState === 'ready' ? ['photo', 'sticker', 'solid'] : ['sticker', 'solid']
  const style: CardStyle = styles.includes(prefs.style) ? prefs.style : 'solid'
  const size = CARD_SIZES[prefs.size]
  const key = renderKey({ data, style, size: size.id, options, photo: photoVer })

  // Preview, debounced. Any change drops the PNG at once; a newer request makes older ones drop their result.
  useEffect(() => {
    if (!open || !data || dataError || photoState === 'loading') return
    blobRef.current = null
    const id = ++renderId.current
    setRendering(true)
    const t = setTimeout(() => {
      void (async () => {
        try {
          const blob = await renderCardPng(size, style, data, options, style === 'photo' ? photo : null)
          if (id !== renderId.current) return
          blobRef.current = { blob, key }
          const url = URL.createObjectURL(blob)
          if (urlRef.current) URL.revokeObjectURL(urlRef.current)
          urlRef.current = url
          setPreviewUrl(url)
          setBlobKey(key)
          setRenderError(null)
        } catch {
          if (id === renderId.current) setRenderError("Couldn't draw this card. Try another style or size.")
        } finally {
          if (id === renderId.current) setRendering(false)
        }
      })()
    }, 150)
    return () => {
      clearTimeout(t)
      invalidate()
    }
  }, [open, data, dataError, style, size, options, photo, photoState, key, invalidate])

  // Closing: no late render may land, and the preview URL goes
  useEffect(() => {
    if (!open) clearPreview()
  }, [open, clearPreview])

  useEffect(
    () => () => {
      renderId.current++
      // oxlint-disable-next-line react-hooks/exhaustive-deps
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    },
    [invalidate],
  )

  const update = useCallback((next: Partial<{ style: CardStyle; size: CardSizeId }>) => {
    setPrefs((p) => {
      const merged = { ...p, ...next }
      writePrefs(merged.style, merged.size)
      return merged
    })
    setNote(null)
  }, [])

  const filename = `grind-${target?.kind ?? 'card'}-${style}-${size.id}.png`

  async function run(kind: 'share' | 'save' | 'copy') {
    // Only a PNG drawn from exactly what is on screen now
    const current = blobRef.current
    if (busyRef.current || !current || current.key !== key || key === '') return
    busyRef.current = true
    const blob = current.blob
    setBusy(kind)
    setNote(null)
    try {
      if (kind === 'copy') {
        if (!canCopyImage()) {
          setNote({ text: "This browser can't copy images. Use Save image instead.", error: true })
        } else if (await copyImage(blob)) {
          setNote({ text: 'Copied. Paste it into an Instagram story.' })
        }
      } else if (kind === 'save') {
        downloadBlob(blob, filename)
        setNote({ text: 'Saved to your downloads.' })
      } else {
        const result = await shareImage(blob, filename)
        if (result === 'downloaded') setNote({ text: 'Sharing files isn’t supported here, so the image was saved instead.' })
      }
    } catch {
      setNote({ text: "That didn't work. Try Save image instead.", error: true })
    } finally {
      busyRef.current = false
      setBusy(null)
    }
  }

  const range = useMemo(() => weekRange(weekDate, weekStart), [weekDate, weekStart])
  const thisWeek = startOfWeek(toLocalDateString(), weekStart)
  const toggles = useMemo(() => {
    if (!data) return []
    if (data.kind === 'workout')
      return [{ key: 'hideHealth' as const, label: 'Hide heart rate and calories', show: Boolean(data.avgHr || data.calories) }]
    if (data.kind === 'week')
      return [{ key: 'hideFood' as const, label: 'Hide food', show: Boolean(data.protein && data.kcal) }]
    if (data.kind === 'age') return [{ key: 'hideRealAge' as const, label: 'Hide real age', show: true }]
    return []
  }, [data])

  if (!target) return null
  const ready = Boolean(previewUrl) && isShareReady({ blobKey, key, rendering, dataError: Boolean(dataError), renderError: Boolean(renderError) })
  const noData = !data && !dataError && target.kind === 'workout'

  return (
    <Sheet
      open={open}
      onClose={onClose}
      className="sheet--share"
      labelledBy="share-title"
      header={
        <SheetHeader title={<span id="share-title">{TITLE[target.kind]}</span>} leading={<SheetCancel>Close</SheetCancel>} />
      }
      footer={
        <div className="sheet-footer-actions share-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg sheet-footer-main"
            disabled={!ready || busy != null}
            aria-busy={busy === 'share'}
            onClick={() => void run('share')}
          >
            Share
          </button>
          <button type="button" className="btn btn-ghost btn-lg" disabled={!ready || busy != null} onClick={() => void run('save')}>
            Save image
          </button>
        </div>
      }
    >
      {target.kind === 'week' && (
        <div className="share-weekstep">
          <button type="button" className="btn-icon" aria-label="Previous week" onClick={() => setWeekDate(addDays(range.from, -1))}>
            ‹
          </button>
          <span className="share-weekstep-label">{data?.kind === 'week' ? data.rangeLabel : '…'}</span>
          <button
            type="button"
            className="btn-icon"
            aria-label="Next week"
            disabled={range.from >= thisWeek}
            onClick={() => setWeekDate(addDays(range.to, 1))}
          >
            ›
          </button>
        </div>
      )}

      <div className="share-preview-wrap">
        <div
          className="share-preview"
          data-sticker={style === 'sticker'}
          style={{ aspectRatio: `${size.width} / ${size.height}` }}
        >
          {previewUrl && !dataError && <img src={previewUrl} alt={`${TITLE[target.kind]} card preview`} className="share-img" />}
          {(rendering || photoState === 'loading' || (!data && !dataError)) && !renderError && (
            <div className="share-spinner" role="status" aria-label="Drawing card">
              <div className="spinner" />
            </div>
          )}
        </div>
      </div>

      {(dataError || renderError) && (
        <div className="sheet-error" role="alert">
          {dataError ?? renderError}
        </div>
      )}
      {noData && <div className="sheet-error">Rest days can&rsquo;t be shared.</div>}

      <div className="sheet-section">
        <div className="sheet-label">Style</div>
        <div className="segmented segmented--full" role="group" aria-label="Card style">
          {styles.map((s) => (
            <button key={s} type="button" aria-pressed={style === s} onClick={() => update({ style: s })}>
              {STYLE_LABEL[s]}
            </button>
          ))}
        </div>
        {photoState === 'failed' && (
          <p className="sheet-hint">The Photo style isn&rsquo;t available: this photo couldn&rsquo;t be read on this device.</p>
        )}
      </div>

      <div className="sheet-section">
        <div className="sheet-label">Size</div>
        <div className="segmented segmented--full" role="group" aria-label="Card size">
          {CARD_SIZE_IDS.map((id) => (
            <button key={id} type="button" aria-pressed={size.id === id} onClick={() => update({ size: id })}>
              {CARD_SIZES[id].label}
            </button>
          ))}
        </div>
      </div>

      {toggles
        .filter((t) => t.show)
        .map((t) => (
          <div key={t.key} className="share-toggle">
            <span className="set-switch-label" id={`share-toggle-${t.key}`}>
              {t.label}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(options[t.key])}
              aria-labelledby={`share-toggle-${t.key}`}
              className={`switch ${options[t.key] ? 'on' : ''}`}
              onClick={() => setOptions((o) => ({ ...o, [t.key]: !o[t.key] }))}
            >
              <span className="switch-knob" aria-hidden />
            </button>
          </div>
        ))}

      {style === 'sticker' && (
        <div className="sheet-section share-sticker">
          <button type="button" className="btn btn-ghost btn-full" disabled={!ready || busy != null} onClick={() => void run('copy')}>
            Copy sticker
          </button>
          <p className="sheet-hint">Paste it into an Instagram story to place it as a sticker.</p>
        </div>
      )}

      {note && (
        <p className="sheet-note share-note" data-ok={!note.error} role="status">
          {note.text}
        </p>
      )}
    </Sheet>
  )
}
