import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useGeminiKey, type GeminiKeyStatus } from '../../hooks/useGeminiKey'
import { compressMealPhoto } from '../../lib/mealPhoto'
import { MealScanError, scanMeal, SCAN_MESSAGES, type ScanConfidence, type ScanErrorCode } from '../../lib/mealScan'
import { dayTotals } from '../../lib/nutrition'
import { draftFromItem, draftIssues, draftToInput, fmtInt, blankDraft, type Draft } from '../../lib/nutritionUi'
import type { MealItemInput } from '../../types/database'
import { MealItemFields } from '../MealItemFields'

export type MealSheetSeed = {
  items: MealItemInput[]
  confidence: ScanConfidence
  previewUrl?: string
}

type Props = {
  /** Whether this tab is on screen (the Gemini key is re-read each time it comes back) */
  visible: boolean
  /** Items the user confirmed, with the compressed photo and note */
  onAdd: (items: MealItemInput[], photo: Blob | null, note: string) => void
  onManual: () => void
  onOpenSettings?: () => void
  onStatus: (s: { dirty: boolean; busy: boolean }) => void
  /** Design preview only: opens on the review step */
  seed?: MealSheetSeed
  geminiKeyOverride?: GeminiKeyStatus
}

type Stage = 'pick' | 'review'
type ScanFailure = { message: string; code?: ScanErrorCode }

const CONFIDENCE_LABEL: Record<ScanConfidence, string> = { low: 'Low', medium: 'Medium', high: 'High' }
/** Failures where adding the meal by hand is the sensible next step */
const OFFER_BY_HAND: ScanErrorCode[] = ['not_food', 'daily_limit', 'busy', 'not_configured', 'upstream', 'no_key', 'bad_key', 'region']
/** Failures that Settings fixes */
const OFFER_SETTINGS: ScanErrorCode[] = ['no_key', 'bad_key']

const fromInput = (i: MealItemInput): Draft =>
  draftFromItem({
    name: i.name,
    grams: i.grams ?? null,
    kcal: i.kcal,
    protein_g: i.protein_g ?? 0,
    carbs_g: i.carbs_g ?? 0,
    fat_g: i.fat_g ?? 0,
    fiber_g: i.fiber_g ?? null,
  })

/** Snap a plate, let Gemini estimate it, check the numbers, then add them to the meal. */
export function PhotoPane({ visible, onAdd, onManual, onOpenSettings, onStatus, seed, geminiKeyOverride }: Props) {
  const noteId = useId()
  const gemini = useGeminiKey(geminiKeyOverride)
  const refreshGemini = gemini.refresh
  const [stage, setStage] = useState<Stage>(seed ? 'review' : 'pick')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(seed?.previewUrl ?? null)
  const [note, setNote] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanFail, setScanFail] = useState<ScanFailure | null>(null)
  const [confidence, setConfidence] = useState<ScanConfidence>(seed?.confidence ?? 'medium')
  const [drafts, setDrafts] = useState<Draft[]>(() => (seed ? seed.items.map(fromInput) : []))
  const [imageError, setImageError] = useState<string | null>(null)

  const compressed = useRef<Blob | null>(null)
  const objectUrl = useRef<string | null>(null)
  const scanRun = useRef(0)
  const cameraRef = useRef<HTMLInputElement>(null)
  const libraryRef = useRef<HTMLInputElement>(null)

  const releasePreview = () => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = null
  }
  useEffect(
    () => () => {
      releasePreview()
      // Leaving mid-scan: a late answer must not land anywhere
      scanRun.current += 1
    },
    [],
  )

  useEffect(() => {
    // The key may have been added or removed in Settings since the last time
    if (visible) void refreshGemini()
  }, [visible, refreshGemini])

  const reviewing = stage === 'review'
  useEffect(() => {
    onStatus({ dirty: Boolean(file) || reviewing, busy: scanning })
  }, [file, reviewing, scanning, onStatus])

  const valid = useMemo(() => drafts.filter((d) => draftIssues(d).length === 0), [drafts])
  const totals = useMemo(
    () =>
      dayTotals(
        valid.map((d) => {
          const i = draftToInput(d) as MealItemInput
          return { kcal: i.kcal, protein_g: i.protein_g ?? 0, carbs_g: i.carbs_g ?? 0, fat_g: i.fat_g ?? 0, fiber_g: null }
        }),
      ),
    [valid],
  )

  let blocker: string | null = null
  if (reviewing) {
    if (drafts.length === 0) blocker = 'Add at least one item'
    else if (drafts.some((d) => !d.name.trim())) blocker = 'Every item needs a name'
    else if (valid.length !== drafts.length) blocker = 'Check the highlighted numbers'
  }
  // Unknown while loading or when the lookup failed: the scan itself answers no_key then
  const noKey = stage === 'pick' && !gemini.loading && gemini.status?.has_key === false

  function onPick(picked: File | undefined) {
    if (!picked) return
    const looksLikeImage = picked.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(picked.name)
    if (!looksLikeImage) {
      setImageError('Please choose an image file')
      return
    }
    setImageError(null)
    releasePreview()
    objectUrl.current = URL.createObjectURL(picked)
    setPreview(objectUrl.current)
    setFile(picked)
    compressed.current = null
    setScanFail(null)
  }

  async function scan() {
    if (!file || scanning) return
    const run = ++scanRun.current
    setScanning(true)
    setScanFail(null)
    try {
      const photo = compressed.current ?? (await compressMealPhoto(file))
      compressed.current = photo
      const result = await scanMeal(photo, note)
      if (run !== scanRun.current) return
      if (result.items.length === 0) throw new MealScanError('not_food')
      setDrafts(result.items.map(fromInput))
      setConfidence(result.confidence)
      setStage('review')
    } catch (e) {
      if (run !== scanRun.current) return
      if (e instanceof MealScanError) {
        setScanFail({ message: e.message, code: e.code })
        if (e.code === 'no_key') void refreshGemini()
      } else setScanFail({ message: e instanceof Error ? e.message : SCAN_MESSAGES.upstream })
    } finally {
      if (run === scanRun.current) setScanning(false)
    }
  }

  function add() {
    if (blocker) return
    onAdd(
      valid.map((d) => draftToInput(d) as MealItemInput),
      compressed.current,
      note.trim(),
    )
    // Ready for another photo
    releasePreview()
    compressed.current = null
    setFile(null)
    setPreview(null)
    setNote('')
    setDrafts([])
    setScanFail(null)
    setStage('pick')
  }

  if (reviewing) {
    return (
      <div className="sheet-pane af-photo">
        <div className="meal-review-head">
          {preview && <img className="meal-review-thumb" src={preview} alt="" />}
          <div>
            <p className="t-headline">Check what we found</p>
            <p className="t-footnote meal-confidence">
              <span className="chip" data-confidence={confidence}>
                Confidence: {CONFIDENCE_LABEL[confidence]}
              </span>
              {confidence === 'low' && <span> Check portions</span>}
            </p>
          </div>
        </div>

        <div className="meal-items">
          {drafts.map((d, idx) => (
            <MealItemFields
              key={d.key}
              draft={d}
              label={`Item ${idx + 1}`}
              onChange={(next) => setDrafts((list) => list.map((x) => (x.key === d.key ? next : x)))}
              onRemove={() => setDrafts((list) => list.filter((x) => x.key !== d.key))}
            />
          ))}
        </div>
        <button type="button" className="btn btn-ghost btn-sm meal-add-item" onClick={() => setDrafts((list) => [...list, blankDraft()])}>
          Add item
        </button>

        <div className="meal-totals" aria-label="Scan totals">
          <span className="t-eyebrow">Total</span>
          <span className="num">
            {fmtInt(totals.kcal)} kcal · {fmtInt(totals.protein_g)} g protein · {fmtInt(totals.carbs_g)} g carbs · {fmtInt(totals.fat_g)} g fat
          </span>
        </div>
        {blocker && <p className="sheet-hint">{blocker}</p>}

        <div className="af-pane-actions">
          <button type="button" className="btn btn-ghost btn-lg" onClick={() => setStage('pick')}>
            Back
          </button>
          <button type="button" className="btn btn-primary btn-lg af-pane-main" onClick={add} disabled={Boolean(blocker)}>
            Add to meal
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="sheet-pane af-photo">
      {noKey ? (
        <div className="meal-pick-empty meal-nokey">
          <p className="t-headline">Add your Gemini key to scan photos</p>
          <p className="t-subhead">Photo scans use your own free Google Gemini API key. It takes a minute to set up in Settings.</p>
          <div className="meal-pick-actions">
            {onOpenSettings && (
              <button type="button" className="btn btn-primary" onClick={onOpenSettings}>
                Open Settings
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={onManual}>
              Add by hand
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="sheet-section">
            {preview ? (
              <div className="photo-preview meal-photo-preview">
                <img src={preview} alt="Your meal photo, ready to scan" />
              </div>
            ) : (
              <div className="meal-pick-empty">
                <p className="t-subhead">Snap your plate and GRIND estimates the calories and protein. You check it before anything is saved.</p>
              </div>
            )}
            <div className="meal-pick-actions">
              <button type="button" className="btn btn-ghost" onClick={() => cameraRef.current?.click()} disabled={scanning}>
                {preview ? 'Retake photo' : 'Take photo'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => libraryRef.current?.click()} disabled={scanning}>
                Choose from library
              </button>
            </div>
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              aria-label="Take a photo of your meal"
              onChange={(e) => {
                onPick(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <input
              ref={libraryRef}
              type="file"
              accept="image/*"
              hidden
              aria-label="Choose a meal photo from your library"
              onChange={(e) => {
                onPick(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            {imageError && (
              <p className="mif-error" role="alert">
                {imageError}
              </p>
            )}
          </div>

          <div className="field">
            <label htmlFor={noteId}>Note (optional)</label>
            <input
              id={noteId}
              type="text"
              value={note}
              maxLength={300}
              autoComplete="off"
              placeholder="Anything the photo can't show? e.g. cooked in butter, 2 eggs"
              onChange={(e) => setNote(e.target.value)}
              disabled={scanning}
            />
          </div>
          <p className="sheet-hint meal-privacy">Photos are analysed by Google Gemini using your own key. Avoid faces or personal details.</p>

          {scanning && (
            <div className="list-group" role="status">
              <div className="list-row" style={{ minHeight: 56 }}>
                <span className="list-row-label">Reading your photo…</span>
                <div className="spinner" style={{ width: 22, height: 22, borderWidth: 2 }} />
              </div>
            </div>
          )}

          {scanFail && (
            <div className="sheet-error meal-scan-error" role="alert">
              <p>{scanFail.message}</p>
              {scanFail.code && OFFER_SETTINGS.includes(scanFail.code) && onOpenSettings && (
                <button type="button" className="btn btn-primary btn-sm" onClick={onOpenSettings}>
                  Open Settings
                </button>
              )}
              {scanFail.code && OFFER_BY_HAND.includes(scanFail.code) && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={onManual}>
                  {scanFail.code === 'not_food' ? 'Add by hand instead' : 'Add it by hand'}
                </button>
              )}
            </div>
          )}

          <div className="af-pane-actions">
            <button type="button" className="btn btn-primary btn-lg af-pane-main" onClick={() => void scan()} disabled={!file || scanning} aria-busy={scanning}>
              {scanning ? 'Scanning…' : 'Scan'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
