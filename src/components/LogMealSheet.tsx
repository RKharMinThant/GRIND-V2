import { useState } from 'react'
import type { GeminiKeyStatus } from '../hooks/useGeminiKey'
import type { AddMealInput } from '../hooks/useMeals'
import type { DraftEntry, PortionTarget } from '../lib/addFood'
import { toLocalDateString } from '../lib/dates'
import { defaultSlotFor } from '../lib/nutrition'
import type { MealSlot } from '../types/database'
import { AddFood, type AddMode, type MealSheetSeed } from './AddFood'
import { Sheet, SheetCancel, SheetHeader } from './Sheet'

export type { MealSheetSeed }

type Props = {
  open: boolean
  /** The day the Food page is showing (today from Home) */
  defaultDate: string
  /** Meal slot to start on (from a slot's "+" button); otherwise it follows the time of day */
  defaultSlot?: MealSlot
  onClose: () => void
  /** Saves the meal. Resolves with a warning when only the photo failed; throws when nothing was saved. */
  onSave: (input: AddMealInput) => Promise<{ warning?: string } | void>
  /** Design preview only: opens on the review step with these items */
  seed?: MealSheetSeed
  /** Design preview only: opens in this mode */
  startMode?: AddMode
  /** Design preview only */
  startQuery?: string
  startPortion?: PortionTarget
  startDraft?: DraftEntry[]
  /** Closes the sheet and opens Settings at the Gemini key group */
  onOpenSettings?: () => void
  /** Design preview only: skips the key status fetch. Must be a stable reference. */
  geminiKeyOverride?: GeminiKeyStatus
}

/** Bottom sheet to log a meal: search, scan a barcode or a photo, pick a saved food, or type it in. */
export function LogMealSheet({
  open,
  defaultDate,
  defaultSlot,
  onClose,
  onSave,
  seed,
  startMode,
  startQuery,
  startPortion,
  startDraft,
  onOpenSettings,
  geminiKeyOverride,
}: Props) {
  const [slot, setSlot] = useState<MealSlot>('lunch')
  const [date, setDate] = useState(defaultDate)
  const [status, setStatus] = useState({ dirty: false, busy: false })
  const [footerEl, setFooterEl] = useState<HTMLDivElement | null>(null)
  // A fresh form every time the sheet opens
  const [session, setSession] = useState(0)

  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setSlot(defaultSlot ?? defaultSlotFor(new Date()))
      setDate(defaultDate || toLocalDateString())
      setStatus({ dirty: false, busy: false })
      setSession((n) => n + 1)
    }
  }

  const titleId = 'log-meal-sheet-title'

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!status.busy && !status.dirty}
      labelledBy={titleId}
      className="sheet--log"
      header={
        <SheetHeader
          title="Log meal"
          titleId={titleId}
          leading={<SheetCancel disabled={status.busy} confirm={status.dirty ? 'Discard this meal?' : undefined} />}
        />
      }
      footer={<div ref={setFooterEl} className="af-footer" />}
    >
      {session > 0 && (
        <AddFood
          key={session}
          active={open}
          variant="sheet"
          date={date}
          onDateChange={setDate}
          slot={slot}
          onSlotChange={setSlot}
          onSave={onSave}
          footerEl={footerEl}
          onStatus={setStatus}
          onOpenSettings={onOpenSettings}
          startMode={startMode}
          seed={seed}
          geminiKeyOverride={geminiKeyOverride}
          initialQuery={startQuery}
          initialPortion={startPortion}
          initialDraft={startDraft}
        />
      )}
    </Sheet>
  )
}
