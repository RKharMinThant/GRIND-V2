import { useEffect, useMemo, useRef, useState } from 'react'
import { useGeminiKey, type GeminiKeyStatus } from '../hooks/useGeminiKey'
import type { AddMealInput } from '../hooks/useMeals'
import { friendlyDate, toLocalDateString } from '../lib/dates'
import { compressMealPhoto } from '../lib/mealPhoto'
import { MealScanError, scanMeal, SCAN_MESSAGES, type ScanConfidence, type ScanErrorCode } from '../lib/mealScan'
import { dayTotals, defaultSlotFor } from '../lib/nutrition'
import {
  blankDraft,
  draftFromItem,
  draftIssues,
  draftToInput,
  fmtInt,
  isDraftBlank,
  type Draft,
} from '../lib/nutritionUi'
import { MEAL_SLOTS, type MealItemInput, type MealSlot } from '../types/database'
import { MealItemFields } from './MealItemFields'
import { Sheet, SheetCancel, SheetHeader } from './Sheet'

export type MealSheetSeed = {
  items: MealItemInput[]
  confidence: ScanConfidence
  previewUrl?: string
}

type Props = {
  open: boolean
  /** The day the Food page is showing (today from Home) */
  defaultDate: string
  onClose: () => void
  /** Saves the meal. Resolves with a warning when only the photo failed; throws when nothing was saved. */
  onSave: (input: AddMealInput) => Promise<{ warning?: string } | void>
  /** Design preview only: opens on the review step with these items */
  seed?: MealSheetSeed
  /** Design preview only: opens in this mode */
  startMode?: Mode
  /** Closes the sheet and opens Settings at the Gemini key group */
  onOpenSettings?: () => void
  /** Design preview only: skips the key status fetch. Must be a stable reference. */
  geminiKeyOverride?: GeminiKeyStatus
}

type Mode = 'photo' | 'quick'
type Stage = 'pick' | 'review'
type ScanFailure = { message: string; code?: ScanErrorCode }

const SLOT_LABEL: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }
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

/** Bottom sheet to log a meal: scan a photo and review it, or add the numbers by hand. */
export function LogMealSheet({ open, defaultDate, onClose, onSave, seed, startMode, onOpenSettings, geminiKeyOverride }: Props) {
  const gemini = useGeminiKey(geminiKeyOverride)
  const refreshGemini = gemini.refresh
  const [mode, setMode] = useState<Mode>('photo')
  const [stage, setStage] = useState<Stage>('pick')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanFail, setScanFail] = useState<ScanFailure | null>(null)
  const [confidence, setConfidence] = useState<ScanConfidence>('medium')
  const [photoDrafts, setPhotoDrafts] = useState<Draft[]>([])
  const [quickDrafts, setQuickDrafts] = useState<Draft[]>(() => [blankDraft()])
  const [slot, setSlot] = useState<MealSlot>('lunch')
  const [date, setDate] = useState(defaultDate)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [imageError, setImageError] = useState<string | null>(null)

  const compressed = useRef<Blob | null>(null)
  const objectUrl = useRef<string | null>(null)
  const scanRun = useRef(0)
  const cameraRef = useRef<HTMLInputElement>(null)
  const libraryRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  const releasePreview = () => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = null
  }
  useEffect(() => releasePreview, [])

  // Fresh form every time the sheet opens
  useEffect(() => {
    // Closing mid-scan: a late answer must not land in the next form
    scanRun.current += 1
    if (!open) return
    // The key may have been added or removed in Settings since the last time
    void refreshGemini()
    releasePreview()
    compressed.current = null
    setFile(null)
    setNote('')
    setScanning(false)
    setScanFail(null)
    setImageError(null)
    setSaving(false)
    setSaveError(null)
    setSlot(defaultSlotFor(new Date()))
    setDate(defaultDate || toLocalDateString())
    setQuickDrafts([blankDraft()])
    if (seed) {
      setMode('photo')
      setStage('review')
      setPreview(seed.previewUrl ?? null)
      setConfidence(seed.confidence)
      setPhotoDrafts(seed.items.map(fromInput))
    } else {
      setMode(startMode ?? 'photo')
      setStage('pick')
      setPreview(null)
      setPhotoDrafts([])
    }
    // Only when the sheet opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const reviewing = mode === 'photo' && stage === 'review'
  const drafts = mode === 'photo' ? photoDrafts : quickDrafts
  const setDrafts = mode === 'photo' ? setPhotoDrafts : setQuickDrafts
  const showItems = mode === 'quick' || reviewing

  const filled = useMemo(() => drafts.filter((d) => !isDraftBlank(d) || reviewing), [drafts, reviewing])
  const valid = useMemo(() => filled.filter((d) => draftIssues(d).length === 0), [filled])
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
  if (showItems) {
    if (filled.length === 0) blocker = 'Add at least one item'
    else if (filled.some((d) => !d.name.trim())) blocker = 'Every item needs a name'
    else if (valid.length !== filled.length) blocker = 'Check the highlighted numbers'
  }
  const dirty = mode === 'photo' ? Boolean(file) || reviewing : quickDrafts.some((d) => !isDraftBlank(d))
  const busy = saving || scanning
  // Unknown while loading or when the lookup failed: the scan itself answers no_key then
  const noKey = mode === 'photo' && stage === 'pick' && !gemini.loading && gemini.status?.has_key === false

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
      setPhotoDrafts(result.items.map(fromInput))
      setConfidence(result.confidence)
      setStage('review')
      bodyRef.current?.scrollTo({ top: 0 })
    } catch (e) {
      if (run !== scanRun.current) return
      if (e instanceof MealScanError) {
        setScanFail({ message: e.message, code: e.code })
        if (e.code === 'no_key') void refreshGemini()
      }
      else setScanFail({ message: e instanceof Error ? e.message : SCAN_MESSAGES.upstream })
    } finally {
      if (run === scanRun.current) setScanning(false)
    }
  }

  function addByHand() {
    setScanFail(null)
    setMode('quick')
  }

  async function save() {
    if (blocker || saving) return
    const items = valid.map((d) => draftToInput(d) as MealItemInput)
    setSaving(true)
    setSaveError(null)
    try {
      const isPhoto = reviewing
      await onSave({
        // iOS date inputs ignore max, so a future day is held at today
        eaten_on: date > toLocalDateString() ? toLocalDateString() : date,
        slot,
        source: isPhoto ? 'photo' : 'quick',
        note: isPhoto ? note.trim() || null : null,
        items,
        photo: isPhoto && compressed.current ? compressed.current : undefined,
      })
      // The parent closes the sheet; nothing more to do here
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : (e as { message?: string })?.message || 'Could not save the meal. Try again.')
      setSaving(false)
    }
  }

  const titleId = 'log-meal-sheet-title'

  const footer = reviewing ? (
    <div className="sheet-footer-actions">
      <button type="button" className="btn btn-ghost btn-lg" onClick={() => setStage('pick')} disabled={busy}>
        Back
      </button>
      <button
        type="button"
        className="btn btn-primary btn-lg sheet-footer-main"
        onClick={() => void save()}
        disabled={busy || Boolean(blocker)}
        aria-busy={saving}
      >
        {saving ? 'Saving…' : 'Save meal'}
      </button>
    </div>
  ) : mode === 'photo' ? (
    <div className="sheet-footer-actions">
      <button
        type="button"
        className="btn btn-primary btn-lg sheet-footer-main"
        onClick={() => void scan()}
        disabled={!file || busy || noKey}
        aria-busy={scanning}
      >
        {scanning ? 'Scanning…' : 'Scan'}
      </button>
    </div>
  ) : (
    <div className="sheet-footer-actions">
      <button
        type="button"
        className="btn btn-primary btn-lg sheet-footer-main"
        onClick={() => void save()}
        disabled={busy || Boolean(blocker)}
        aria-busy={saving}
      >
        {saving ? 'Saving…' : 'Save meal'}
      </button>
    </div>
  )

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!busy && !dirty}
      labelledBy={titleId}
      className="sheet--log"
      scrollRef={bodyRef}
      header={
        <SheetHeader
          title="Log meal"
          titleId={titleId}
          leading={<SheetCancel disabled={saving} confirm={dirty ? 'Discard this meal?' : undefined} />}
        />
      }
      footer={footer}
    >
      <div className="segmented segmented--full sheet-steps" role="group" aria-label="How to log">
        <button type="button" aria-pressed={mode === 'photo'} onClick={() => setMode('photo')} disabled={busy}>
          Photo
        </button>
        <button type="button" aria-pressed={mode === 'quick'} onClick={() => setMode('quick')} disabled={busy}>
          Quick add
        </button>
      </div>

      {saveError && (
        <div className="sheet-error" role="alert">
          {saveError}
        </div>
      )}

      {noKey && (
        <div className="sheet-pane">
          <div className="meal-pick-empty meal-nokey">
            <p className="t-headline">Add your Gemini key to scan photos</p>
            <p className="t-subhead">Photo scans use your own free Google Gemini API key. It takes a minute to set up in Settings.</p>
            <div className="meal-pick-actions">
              {onOpenSettings && (
                <button type="button" className="btn btn-primary" onClick={onOpenSettings}>
                  Open Settings
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => setMode('quick')}>
                Use quick add
              </button>
            </div>
          </div>
        </div>
      )}

      {mode === 'photo' && stage === 'pick' && !noKey && (
        <div className="sheet-pane">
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
              <button type="button" className="btn btn-ghost" onClick={() => cameraRef.current?.click()} disabled={busy}>
                {preview ? 'Retake photo' : 'Take photo'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => libraryRef.current?.click()} disabled={busy}>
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
            <label htmlFor="mealNote">Note (optional)</label>
            <input
              id="mealNote"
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
                <button type="button" className="btn btn-ghost btn-sm" onClick={addByHand}>
                  {scanFail.code === 'not_food' ? 'Quick add instead' : 'Add it by hand'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {showItems && (
        <div className="sheet-pane">
          {reviewing && (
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
          )}

          <div className="meal-items">
            {drafts.map((d, idx) => (
              <MealItemFields
                key={d.key}
                draft={d}
                label={`Item ${idx + 1}`}
                onChange={(next) => setDrafts((list) => list.map((x) => (x.key === d.key ? next : x)))}
                onRemove={
                  drafts.length > 1 || reviewing
                    ? () => setDrafts((list) => list.filter((x) => x.key !== d.key))
                    : undefined
                }
              />
            ))}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm meal-add-item"
            onClick={() => setDrafts((list) => [...list, blankDraft()])}
            disabled={saving}
          >
            {mode === 'quick' ? 'Add another item' : 'Add item'}
          </button>

          <div className="meal-totals" aria-label="Meal totals">
            <span className="t-eyebrow">Total</span>
            <span className="num">
              {fmtInt(totals.kcal)} kcal · {fmtInt(totals.protein_g)} g protein · {fmtInt(totals.carbs_g)} g carbs ·{' '}
              {fmtInt(totals.fat_g)} g fat
            </span>
          </div>
          {blocker && <p className="sheet-hint">{blocker}</p>}

          <div className="sheet-section meal-meta">
            <div className="sheet-label" id="mealSlotLabel">
              Meal
            </div>
            <div className="segmented segmented--full" role="group" aria-labelledby="mealSlotLabel">
              {MEAL_SLOTS.map((s) => (
                <button key={s} type="button" aria-pressed={slot === s} onClick={() => setSlot(s)}>
                  {SLOT_LABEL[s]}
                </button>
              ))}
            </div>
          </div>
          <div className="sheet-section">
            <div className="list-group">
              <label className="list-row" htmlFor="mealDate">
                <span className="list-row-label">Date</span>
                <input
                  id="mealDate"
                  className="list-row-input"
                  type="date"
                  value={date}
                  max={toLocalDateString()}
                  onChange={(e) => e.target.value && setDate(e.target.value)}
                />
              </label>
            </div>
            <p className="sheet-hint">{friendlyDate(date)}</p>
          </div>
        </div>
      )}
    </Sheet>
  )
}
