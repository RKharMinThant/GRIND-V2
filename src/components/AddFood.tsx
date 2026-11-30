import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GeminiKeyStatus } from '../hooks/useGeminiKey'
import type { AddMealInput } from '../hooks/useMeals'
import { draftTotals, mealSourceFor, type DraftEntry, type DraftSource, type PortionTarget } from '../lib/addFood'
import { friendlyDate, toLocalDateString } from '../lib/dates'
import { createId } from '../lib/id'
import { fmtInt } from '../lib/nutritionUi'
import { MEAL_SLOTS, type NutrientHit, type MealItemInput, type MealSlot } from '../types/database'
import { CloseIcon } from './addfood/icons'
import { ManualPane } from './addfood/ManualPane'
import { PhotoPane, type MealSheetSeed } from './addfood/PhotoPane'
import { PortionStep } from './addfood/PortionStep'
import { SavedPane } from './addfood/SavedPane'
import { ScanPane } from './addfood/ScanPane'
import { SearchPane } from './addfood/SearchPane'

export type { MealSheetSeed }
export type AddMode = 'search' | 'scan' | 'photo' | 'saved' | 'manual'

const MODES: { id: AddMode; label: string }[] = [
  { id: 'search', label: 'Search' },
  { id: 'scan', label: 'Scan' },
  { id: 'photo', label: 'Photo' },
  { id: 'saved', label: 'Saved' },
  { id: 'manual', label: 'Manual' },
]

const SLOT_LABEL: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }

type Props = {
  /** 'sheet' lives in the Log meal sheet; 'panel' is the inline card on the Food page */
  variant: 'sheet' | 'panel'
  date: string
  /** Sheet only: the day can be changed */
  onDateChange?: (date: string) => void
  slot: MealSlot
  onSlotChange: (slot: MealSlot) => void
  /** Saves the meal. Resolves with a warning when only the photo failed; throws when nothing was saved. */
  onSave: (input: AddMealInput) => Promise<{ warning?: string } | void>
  /** False while something else (a sheet over the panel) is on screen: the camera must be off */
  active?: boolean
  /** Sheet: the log button is rendered into this element (the sheet footer) */
  footerEl?: HTMLElement | null
  onStatus?: (s: { dirty: boolean; busy: boolean }) => void
  onOpenSettings?: () => void
  /** Design preview only */
  startMode?: AddMode
  seed?: MealSheetSeed
  geminiKeyOverride?: GeminiKeyStatus
  initialQuery?: string
  initialPortion?: PortionTarget
  initialDraft?: DraftEntry[]
}

/** Search, scan, photo, saved foods or manual entry, all building one meal that is logged together. */
export function AddFood({
  variant,
  date,
  onDateChange,
  slot,
  onSlotChange,
  onSave,
  active = true,
  footerEl,
  onStatus,
  onOpenSettings,
  startMode,
  seed,
  geminiKeyOverride,
  initialQuery,
  initialPortion,
  initialDraft,
}: Props) {
  const [mode, setMode] = useState<AddMode>(seed ? 'photo' : (startMode ?? 'search'))
  // Tabs mount the first time they're opened and stay mounted (their typing is kept) while hidden
  const [visited, setVisited] = useState<Set<AddMode>>(() => new Set([seed ? 'photo' : (startMode ?? 'search')]))
  const [portion, setPortion] = useState<PortionTarget | null>(initialPortion ?? null)
  const [entries, setEntries] = useState<DraftEntry[]>(initialDraft ?? [])
  const [photo, setPhoto] = useState<{ blob: Blob | null; note: string } | null>(null)
  const [barcodeNote, setBarcodeNote] = useState('')
  const [savedKey, setSavedKey] = useState(0)
  const [photoStatus, setPhotoStatus] = useState({ dirty: false, busy: false })
  const [manualDirty, setManualDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [photoKept, setPhotoKept] = useState(false)
  const [leaveAsk, setLeaveAsk] = useState(false)

  const goMode = (m: AddMode) => {
    setMode(m)
    setPortion(null)
    setVisited((v) => (v.has(m) ? v : new Set(v).add(m)))
  }

  const onPhotoStatus = useCallback((s: { dirty: boolean; busy: boolean }) => setPhotoStatus(s), [])
  const onManualStatus = useCallback((s: { dirty: boolean }) => setManualDirty(s.dirty), [])

  const dirty = entries.length > 0 || photoStatus.dirty || manualDirty
  const busy = saving || photoStatus.busy
  useEffect(() => {
    onStatus?.({ dirty, busy })
  }, [dirty, busy, onStatus])

  const totals = useMemo(() => draftTotals(entries), [entries])

  const push = (items: MealItemInput[], source: DraftSource) =>
    setEntries((list) => [...list, ...items.map((item) => ({ id: createId(), item, source }))])

  function pickHit(hit: NutrientHit, source: 'search' | 'barcode') {
    setPortion({ kind: 'hit', hit, source })
  }

  function addPortion(item: MealItemInput, source: DraftSource) {
    push([item], source)
    setPortion(null)
  }

  function byHand(barcode?: string) {
    if (barcode) setBarcodeNote(`Barcode ${barcode}`)
    goMode('manual')
  }

  async function save() {
    if (entries.length === 0 || saving) return
    const keepPhoto = photo?.blob && entries.some((e) => e.source === 'photo') ? photo.blob : undefined
    const note = [entries.some((e) => e.source === 'photo') ? photo?.note : '', barcodeNote].filter(Boolean).join(' · ')
    setSaving(true)
    setSaveError(null)
    try {
      await onSave({
        // iOS date inputs ignore max, so a future day is held at today
        eaten_on: date > toLocalDateString() ? toLocalDateString() : date,
        slot,
        source: mealSourceFor(entries),
        note: note || null,
        items: entries.map((e) => e.item),
        photo: keepPhoto,
      })
      // Saved: start over (the sheet's parent also closes it)
      setEntries([])
      setPhoto(null)
      setBarcodeNote('')
      setPhotoKept(false)
      setLeaveAsk(false)
      setPortion(null)
      setResetKey((k) => k + 1)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : (e as { message?: string })?.message || 'Could not save the meal. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const slotName = SLOT_LABEL[slot]
  const logButton = (
    <button
      type="button"
      className="btn btn-primary btn-lg btn-full af-log"
      onClick={() => void save()}
      disabled={entries.length === 0 || busy}
      aria-busy={saving}
    >
      {saving ? 'Saving…' : `Log to ${slotName}`}
    </button>
  )

  return (
    <div className={`af af--${variant}`}>
      <div className="af-slotbar">
        <div className="sheet-label" id={`afSlot-${variant}`}>
          Meal
        </div>
        <div className="segmented segmented--full af-slots" role="group" aria-labelledby={`afSlot-${variant}`}>
          {MEAL_SLOTS.map((s) => (
            <button key={s} type="button" aria-pressed={slot === s} onClick={() => onSlotChange(s)}>
              {SLOT_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      {!portion && (
        <div className="segmented segmented--full af-modes" role="group" aria-label="How to add food">
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => goMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
      )}

      <div className="af-body">
        {portion && (
          <PortionStep
            // A fresh step (own amount, own pin state) for every food
            key={`${portion.kind}:${portion.kind === 'hit' ? portion.hit.origin_ref : portion.kind === 'saved' ? portion.food.id : portion.item.name}`}
            target={portion}
            onBack={() => setPortion(null)}
            onAdd={addPortion}
            onSavedChanged={() => setSavedKey((k) => k + 1)}
          />
        )}

        {visited.has('search') && (
          <div hidden={mode !== 'search' || portion != null}>
            <SearchPane onPick={(h) => pickHit(h, 'search')} onManual={() => byHand()} initialQuery={initialQuery} />
          </div>
        )}
        {mode === 'scan' && !portion && active && <ScanPane onFound={(h) => pickHit(h, 'barcode')} onManual={byHand} />}
        {visited.has('photo') && (
          <div hidden={mode !== 'photo' || portion != null}>
            <PhotoPane
              key={resetKey}
              visible={mode === 'photo' && !portion}
              onAdd={(items, blob, note) => {
                push(items, 'photo')
                if (photo?.blob && blob) {
                  // One photo per meal: the first one stays
                  setPhotoKept(true)
                } else if (blob || note) {
                  setPhoto({ blob: blob ?? photo?.blob ?? null, note: photo?.blob ? photo.note : note })
                }
              }}
              onManual={() => byHand()}
              onOpenSettings={onOpenSettings && (() => (entries.length > 0 ? setLeaveAsk(true) : onOpenSettings()))}
              onStatus={onPhotoStatus}
              seed={seed}
              geminiKeyOverride={geminiKeyOverride}
            />
          </div>
        )}
        {visited.has('saved') && (
          <div hidden={mode !== 'saved' || portion != null}>
            <SavedPane
              visible={mode === 'saved' && !portion}
              refreshKey={savedKey}
              onPickSaved={(food) => setPortion({ kind: 'saved', food })}
              onPickRecent={(item) => setPortion({ kind: 'recent', item })}
            />
          </div>
        )}
        {visited.has('manual') && (
          <div hidden={mode !== 'manual' || portion != null}>
            <ManualPane key={resetKey} onAdd={(items) => push(items, 'quick')} onStatus={onManualStatus} />
          </div>
        )}
      </div>

      <section className="af-draft" aria-label="Your meal">
        <div className="af-draft-head">
          <h3 className="t-eyebrow">Your meal</h3>
          {entries.length > 0 && (
            <span className="t-footnote af-quiet">
              {entries.length} {entries.length === 1 ? 'item' : 'items'}
            </span>
          )}
        </div>

        {entries.length === 0 ? (
          <p className="t-subhead af-quiet af-draft-empty">Foods you add show up here, from any tab, and are logged together.</p>
        ) : (
          <>
            <ul className="list-group af-draft-list">
              {entries.map((e) => (
                <li className="list-row af-draft-row" key={e.id}>
                  <span className="af-draft-main">
                    <span className="af-hit-name">{e.item.name}</span>
                    <span className="t-footnote af-hit-nums num">
                      {e.item.grams != null && `${fmtInt(e.item.grams)} g · `}
                      {fmtInt(e.item.kcal)} kcal · {fmtInt(e.item.protein_g ?? 0)} g P
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn-icon af-draft-remove"
                    aria-label={`Remove ${e.item.name}`}
                    onClick={() => setEntries((list) => list.filter((x) => x.id !== e.id))}
                  >
                    <CloseIcon />
                  </button>
                </li>
              ))}
            </ul>
            <div className="meal-totals af-draft-total" aria-label="Meal totals">
              <span className="t-eyebrow">Total</span>
              <span className="num">
                {fmtInt(totals.kcal)} kcal · {fmtInt(totals.protein_g)} g protein · {fmtInt(totals.carbs_g)} g carbs · {fmtInt(totals.fat_g)} g fat
              </span>
            </div>
          </>
        )}
        {photoKept && entries.length > 0 && (
          <p className="t-footnote af-quiet">This meal already has a photo; the new scan's items were added without it.</p>
        )}
        {leaveAsk && onOpenSettings && (
          <div className="af-note" role="alert">
            <p className="t-subhead">Opening Settings leaves this screen and discards the {entries.length === 1 ? 'item' : `${entries.length} items`} in your meal.</p>
            <div className="af-note-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={onOpenSettings}>
                Discard and open Settings
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLeaveAsk(false)}>
                Stay
              </button>
            </div>
          </div>
        )}
        {barcodeNote && entries.length > 0 && <p className="t-footnote af-quiet">Note: {barcodeNote}</p>}

        {variant === 'sheet' && onDateChange ? (
          <div className="sheet-section af-date">
            <div className="list-group">
              <label className="list-row" htmlFor="mealDate">
                <span className="list-row-label">Date</span>
                <input
                  id="mealDate"
                  className="list-row-input"
                  type="date"
                  value={date}
                  max={toLocalDateString()}
                  onChange={(e) => e.target.value && onDateChange(e.target.value)}
                />
              </label>
            </div>
            <p className="sheet-hint">{friendlyDate(date)}</p>
          </div>
        ) : (
          <p className="t-footnote af-quiet af-date-line">Logging for {friendlyDate(date)}</p>
        )}

        {saveError && (
          <div className="sheet-error" role="alert">
            {saveError}
          </div>
        )}
        {variant === 'sheet' ? footerEl && createPortal(<div className="sheet-footer-actions">{logButton}</div>, footerEl) : logButton}
      </section>
    </div>
  )
}
