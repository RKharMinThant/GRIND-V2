import { useEffect, useMemo, useRef, useState } from 'react'
import {
  activityToWorkoutType,
  roundDurationToOptions,
  workoutLocalDate,
  workoutToHealthFields,
} from '../health/logic'
import { EMPTY_HEALTH_FIELDS, type HealthSource, type HealthWorkout, type LogHealthFields } from '../health/types'
import { addDays, friendlyDate, toLocalDateString } from '../lib/dates'
import { getLiftSets } from '../lib/overload'
import { patternsEqual, suggestSplits, type SplitPattern } from '../lib/patterns'
import { compressImage } from '../lib/photos'
import { applyLiftEdit, cleanNumberInput, durationLabel, toNum, type LiftSave } from '../lib/session'
import { templateFocuses, templateLifts } from '../lib/templates'
import {
  CREATINE_PRESETS,
  FOCUS_AREAS,
  formatFocusAreas,
  parseGrams,
  PROTEIN_PRESETS,
  serializeFocusAreas,
  WORKOUT_TYPES,
  type Log,
  type LogInsert,
  type TrackedLift,
  type WorkoutTemplate,
} from '../types/database'
import { Sheet, SheetCancel, SheetHeader } from './Sheet'
import { WorkoutMetrics } from './WorkoutMetrics'

type Props = {
  open: boolean
  defaultDate?: string
  logs: Log[]
  templates: WorkoutTemplate[]
  lifts: TrackedLift[]
  onClose: () => void
  onSave: (data: LogInsert, photoFile: File | null, removePhoto: boolean) => Promise<void>
  /**
   * Update tracked lifts after the log saved (only lifts whose numbers were edited). Must not throw:
   * the log is already saved, so the caller reports lift failures itself.
   */
  onSaveLifts?: (saves: LiftSave[], logDate: string) => Promise<void>
  /** Tracker workouts available to attach (empty when Fitbit is off) */
  healthWorkouts?: HealthWorkout[]
  healthSource?: HealthSource
  /** Open pre-filled from this tracker workout */
  attachWorkout?: HealthWorkout | null
  /** Template to start with selected */
  initialTemplateId?: string | null
  /** Preview only: start with these sections open */
  previewOpen?: { lifts?: boolean; more?: boolean }
}

const DURATION_CHIPS = [30, 45, 60, 75, 90]

type LiftEdit = { sets: string; reps: string; weight: string }

function initialEdit(lift: TrackedLift, sets = 0, reps = 0): LiftEdit {
  const detail = getLiftSets(lift)
  const top = detail.reduce((m, s) => Math.max(m, s.weight), 0)
  return {
    sets: String(sets || detail.length || lift.sets || ''),
    reps: String(reps || detail[0]?.reps || lift.reps || ''),
    weight: top > 0 ? String(top) : '',
  }
}

function Disclosure({ label, summary, open, onToggle, id, children }: { label: string; summary?: string; open: boolean; onToggle: () => void; id: string; children: React.ReactNode }) {
  return (
    <div className="ql-disclosure">
      <button type="button" className="list-row ql-disclosure-btn" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="list-row-label">{label}</span>
        {summary && <span className="list-row-value">{summary}</span>}
        <svg className="ql-chevron" viewBox="0 0 24 24" aria-hidden data-open={open}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div id={id} className="ql-disclosure-body">
          {children}
        </div>
      )}
    </div>
  )
}

/** One-screen log for a finished workout. Replaces the five-step form for new logs. */
export function QuickLogSheet({
  open,
  defaultDate: defaultDateProp,
  logs,
  templates,
  lifts,
  onClose,
  onSave,
  onSaveLifts,
  healthWorkouts,
  healthSource = 'demo',
  attachWorkout: attachProp,
  initialTemplateId,
  previewOpen,
}: Props) {
  // The parent clears these as it saves; keep what the sheet opened with while it slides away
  const incoming = { defaultDate: defaultDateProp, attachWorkout: attachProp, initialTemplateId }
  const held = useRef(incoming)
  if (open) held.current = incoming
  const { defaultDate, attachWorkout, initialTemplateId: initialTpl } = held.current

  const [logDate, setLogDate] = useState(toLocalDateString())
  const [pickDate, setPickDate] = useState(false)
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [sessionName, setSessionName] = useState('')
  const [focuses, setFocuses] = useState<string[]>([])
  const [workoutType, setWorkoutType] = useState('')
  const [isRest, setIsRest] = useState(false)
  const [durMin, setDurMin] = useState<number | null>(null)
  const [customDur, setCustomDur] = useState(false)
  const [notes, setNotes] = useState('')
  const [protein, setProtein] = useState('')
  const [creatine, setCreatine] = useState('')
  const [meal, setMeal] = useState('')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [compressing, setCompressing] = useState(false)
  const [health, setHealth] = useState<LogHealthFields>(EMPTY_HEALTH_FIELDS)
  const [edits, setEdits] = useState<Record<string, LiftEdit>>({})
  const [liftsOpen, setLiftsOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [baseline, setBaseline] = useState<string | null>(null)
  const [opened, setOpened] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)

  const suggestions = useMemo(() => suggestSplits(logs, 7), [logs])
  const template = templates.find((t) => t.id === templateId) ?? null
  const tplLifts = useMemo(() => (template ? templateLifts(template, lifts) : []), [template, lifts])
  const today = toLocalDateString()
  const yesterday = addDays(today, -1)
  const dayWorkouts = useMemo(() => (healthWorkouts ?? []).filter((w) => workoutLocalDate(w) === logDate), [healthWorkouts, logDate])

  function chooseTemplate(t: WorkoutTemplate | null) {
    setTemplateId(t?.id ?? null)
    if (!t) {
      setEdits({})
      return
    }
    setIsRest(false)
    setFocuses(templateFocuses(t, lifts))
    if (t.workout_type) setWorkoutType(t.workout_type)
    const next: Record<string, LiftEdit> = {}
    for (const { item, lift } of templateLifts(t, lifts)) next[lift.id] = initialEdit(lift, item.sets, item.reps)
    setEdits(next)
  }

  function applyWorkout(w: HealthWorkout) {
    const d = roundDurationToOptions(w.durationMin)
    setLogDate(workoutLocalDate(w))
    setDurMin(d.hours * 60 + d.minutes || null)
    setCustomDur(!DURATION_CHIPS.includes(d.hours * 60 + d.minutes))
    setWorkoutType((t) => t || activityToWorkoutType(w.activity))
    setIsRest(false)
    setHealth(workoutToHealthFields(w, healthSource))
  }

  useEffect(() => {
    if (!open) return
    setBaseline(null)
    setOpened((n) => n + 1)
    setLogDate(defaultDate || toLocalDateString())
    setPickDate(false)
    setTemplateId(null)
    setSessionName('')
    setFocuses([])
    setWorkoutType('')
    setIsRest(false)
    setDurMin(null)
    setCustomDur(false)
    setNotes('')
    setProtein('')
    setCreatine('')
    setMeal('')
    setPhotoFile(null)
    setPreview(null)
    setHealth(EMPTY_HEALTH_FIELDS)
    setEdits({})
    setLiftsOpen(previewOpen?.lifts ?? false)
    setMoreOpen(previewOpen?.more ?? false)
    setCompressing(false)
    setError(null)
    setBusy(false)
    const tpl = initialTpl ? templates.find((t) => t.id === initialTpl) : null
    if (tpl) chooseTemplate(tpl)
    if (attachWorkout) applyWorkout(attachWorkout)
    // The open effect only reads the props it was opened with
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultDate, attachWorkout, initialTpl])

  const snapshot = JSON.stringify([logDate, templateId, sessionName, focuses, workoutType, isRest, durMin, notes, protein, creatine, meal, photoFile?.size, health, edits])
  useEffect(() => {
    if (open) setBaseline(snapshot)
    // After the open effect's values have rendered
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened])
  const dirty = baseline !== null && snapshot !== baseline

  useEffect(() => {
    if (!photoFile) return
    const url = URL.createObjectURL(photoFile)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photoFile])

  function workoutTitle(): string {
    if (isRest) return sessionName.trim() || 'Rest'
    return sessionName.trim() || template?.name.trim() || formatFocusAreas(serializeFocusAreas(focuses))
  }

  function applySplit(p: SplitPattern) {
    setTemplateId(null)
    setEdits({})
    if (p.rest) {
      setIsRest(true)
      setFocuses([])
      setSessionName('Rest')
      setWorkoutType('')
      return
    }
    setIsRest(false)
    setFocuses([...p.focuses])
    if (p.type) setWorkoutType(p.type)
    setSessionName((n) => (n === 'Rest' ? '' : n))
  }

  function toggleFocus(area: string) {
    setIsRest(false)
    setSessionName((n) => (n === 'Rest' ? '' : n))
    setFocuses((prev) => (prev.includes(area) ? prev.filter((a) => a !== area) : [...prev, area]))
  }

  async function onFile(file: File | undefined) {
    if (!file) return
    const looksLikeImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(file.name)
    if (!looksLikeImage) {
      setError('Please choose an image file')
      return
    }
    setError(null)
    setCompressing(true)
    try {
      setPhotoFile(await compressImage(file))
    } catch (err) {
      setPhotoFile(null)
      setPreview(null)
      setError(err instanceof Error ? err.message : 'Could not process image')
    } finally {
      setCompressing(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  /** Lifts whose numbers were changed, as updates. Null with a message when one is invalid. */
  function collectLiftSaves(): { saves: LiftSave[] } | { error: string } {
    const saves: LiftSave[] = []
    for (const { lift } of tplLifts) {
      const e = edits[lift.id]
      if (!e) continue
      const base = initialEdit(lift, template?.items.find((i) => i.lift_id === lift.id)?.sets, template?.items.find((i) => i.lift_id === lift.id)?.reps)
      if (e.sets === base.sets && e.reps === base.reps && e.weight === base.weight) continue
      const sc = e.sets !== base.sets
      const rc = e.reps !== base.reps
      const wc = e.weight !== base.weight
      const original = getLiftSets(lift)
      if (sc && Math.floor(toNum(e.sets)) < 1) return { error: `${lift.exercise_name} needs at least 1 set` }
      if (rc && Math.floor(toNum(e.reps)) < 1) return { error: `${lift.exercise_name} needs at least 1 rep` }
      if (wc && e.weight.trim() && !/^(\d+\.?\d*|\.\d+)$/.test(e.weight.trim())) return { error: `${lift.exercise_name} weight is not a valid number` }
      if (!original.length && (Math.floor(toNum(e.sets)) < 1 || Math.floor(toNum(e.reps)) < 1)) return { error: `${lift.exercise_name} needs sets and reps` }
      saves.push({
        liftId: lift.id,
        name: lift.exercise_name,
        input: { muscle_group: lift.muscle_group, exercise_name: lift.exercise_name, sets_detail: applyLiftEdit(original, e, base), unit: lift.unit },
      })
    }
    return { saves }
  }

  async function submit() {
    if (!logDate) return setError('Pick a date')
    if (!isRest && !focuses.length && !sessionName.trim() && !template) return setError('Pick a split, focus areas, or name this session')
    if (protein.trim() && parseGrams(protein) == null) return setError('Protein must be a number (grams)')
    if (creatine.trim() && parseGrams(creatine) == null) return setError('Creatine must be a number (grams)')
    const collected = collectLiftSaves()
    if ('error' in collected) {
      setLiftsOpen(true)
      return setError(collected.error)
    }
    const workout = workoutTitle()
    if (!workout) return setError('Pick a split, focus areas, or name this session')

    setBusy(true)
    setError(null)
    try {
      await onSave(
        {
          log_date: logDate,
          workout,
          workout_type: isRest ? null : workoutType || null,
          focus_areas: isRest ? null : serializeFocusAreas(focuses),
          duration: durationLabel(durMin ?? 0),
          meal: meal.trim() || null,
          notes: notes.trim() || null,
          protein_g: parseGrams(protein),
          creatine_g: parseGrams(creatine),
          ...(isRest ? EMPTY_HEALTH_FIELDS : health),
        },
        photoFile,
        false,
      )
      if (!isRest && collected.saves.length && onSaveLifts) await onSaveLifts(collected.saves, logDate)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  const titleId = 'quick-log-title'
  const dateLabel = logDate === today ? 'Today' : logDate === yesterday ? 'Yesterday' : friendlyDate(logDate)
  const moreSummary = [protein.trim() && `${protein} g protein`, creatine.trim() && `${creatine} g creatine`, meal.trim() && 'meal'].filter(Boolean).join(' · ')

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!busy && !dirty}
      labelledBy={titleId}
      className="sheet--log sheet--quick"
      header={<SheetHeader title="Quick log" titleId={titleId} leading={<SheetCancel disabled={busy} confirm={dirty ? 'Discard this session?' : undefined} />} />}
      footer={
        <button type="button" className="btn btn-primary btn-lg btn-full" onClick={() => void submit()} disabled={busy || compressing}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      }
    >
      {error && (
        <div className="sheet-error" role="alert">
          {error}
        </div>
      )}

      <div className="sheet-section">
        <div className="sheet-label">Date</div>
        <div className="chip-row" role="group" aria-label="Date">
          <button type="button" className="chip chip--button sheet-chip" aria-pressed={logDate === today && !pickDate} onClick={() => { setLogDate(today); setPickDate(false) }}>
            Today
          </button>
          <button type="button" className="chip chip--button sheet-chip" aria-pressed={logDate === yesterday && !pickDate} onClick={() => { setLogDate(yesterday); setPickDate(false) }}>
            Yesterday
          </button>
          <button
            type="button"
            className="chip chip--button sheet-chip"
            aria-pressed={pickDate || (logDate !== today && logDate !== yesterday)}
            aria-expanded={pickDate}
            onClick={() => setPickDate((v) => !v)}
          >
            {logDate !== today && logDate !== yesterday && !pickDate ? dateLabel : 'Pick date'}
          </button>
        </div>
        {(pickDate || (logDate !== today && logDate !== yesterday)) && (
          <div className="field ql-date">
            <label htmlFor="ql-date">Date</label>
            <input id="ql-date" type="date" value={logDate} max={today} onChange={(e) => setLogDate(e.target.value)} />
          </div>
        )}
      </div>

      {!isRest && health.health_workout_id && (
        <div className="sheet-section">
          <div className="sheet-label">From Fitbit</div>
          <div className="list-group">
            <div className="list-row sheet-workout">
              <div className="sheet-workout-main">
                <span>Fitbit workout</span>
                <WorkoutMetrics fields={health} />
              </div>
              <button type="button" className="sheet-icon-btn" aria-label="Detach Fitbit workout" title="Detach" onClick={() => setHealth(EMPTY_HEALTH_FIELDS)}>
                <svg viewBox="0 0 24 24" aria-hidden>
                  <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm3.7 12.3a1 1 0 0 1-1.4 1.4L12 13.4l-2.3 2.3a1 1 0 0 1-1.4-1.4l2.3-2.3-2.3-2.3a1 1 0 0 1 1.4-1.4l2.3 2.3 2.3-2.3a1 1 0 0 1 1.4 1.4L13.4 12l2.3 2.3Z" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
      {!isRest && !health.health_workout_id && dayWorkouts.length > 0 && (
        <div className="sheet-section">
          <div className="sheet-label">Fitbit workouts on this day</div>
          <div className="list-group">
            {dayWorkouts.map((w) => {
              const taken = logs.some((l) => l.health_workout_id === w.id)
              const time = new Date(w.start).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
              return (
                <button key={w.id} type="button" className="list-row sheet-workout" disabled={taken} onClick={() => applyWorkout(w)}>
                  <span className="sheet-workout-main">
                    <span>{w.activity}</span>
                    <span className="sheet-workout-sub">
                      {time} · {w.durationMin} min{w.calories != null ? ` · ${w.calories} kcal` : ''}
                    </span>
                  </span>
                  <span className={`list-row-trail${taken ? ' list-row-trail--muted' : ''}`}>{taken ? 'Logged' : 'Attach'}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {templates.length > 0 && (
        <div className="sheet-section">
          <div className="sheet-label">Template</div>
          <div className="chip-row" role="group" aria-label="Templates">
            {templates.map((t) => (
              <button key={t.id} type="button" className="chip chip--button sheet-chip" aria-pressed={templateId === t.id} onClick={() => chooseTemplate(templateId === t.id ? null : t)}>
                {t.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sheet-section">
        <div className="sheet-label">Split</div>
        <div className="chip-row" role="group" aria-label="Workout splits">
          {suggestions.map((p) => {
            const active = p.rest ? isRest : !isRest && !templateId && patternsEqual(focuses, p.focuses) && focuses.length > 0
            return (
              <button key={p.id} type="button" className={`chip chip--button sheet-chip${p.rest ? ' sheet-chip--muted' : ''}`} onClick={() => applySplit(p)} aria-pressed={active}>
                <span>{p.label}</span>
                {p.source === 'you' && p.count != null && p.count > 0 && <span className="sheet-chip__meta">×{p.count}</span>}
              </button>
            )
          })}
        </div>
      </div>

      {isRest ? (
        <div className="sheet-banner">Rest day. Recovery counts.</div>
      ) : (
        <>
          <div className="sheet-section">
            <div className="sheet-label">Type</div>
            <div className="chip-row" role="group" aria-label="Workout type">
              {WORKOUT_TYPES.map((t) => (
                <button key={t} type="button" className="chip chip--button sheet-chip" aria-pressed={workoutType === t} onClick={() => setWorkoutType(workoutType === t ? '' : t)}>
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="ql-name">Session name (optional)</label>
            <input
              id="ql-name"
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
              placeholder={template ? template.name : focuses.length ? formatFocusAreas(serializeFocusAreas(focuses)) : 'e.g. Tempo run'}
              autoComplete="off"
            />
          </div>
        </>
      )}

      <div className="sheet-section">
        <div className="sheet-label">Duration</div>
        <div className="chip-row" role="group" aria-label="Duration in minutes">
          {DURATION_CHIPS.map((m) => (
            <button key={m} type="button" className="chip chip--button sheet-chip" aria-pressed={!customDur && durMin === m} onClick={() => { setDurMin(durMin === m && !customDur ? null : m); setCustomDur(false) }}>
              {m} min
            </button>
          ))}
          <button type="button" className="chip chip--button sheet-chip" aria-pressed={customDur} onClick={() => setCustomDur((v) => !v)}>
            Custom
          </button>
        </div>
        {customDur && (
          <div className="field ql-date">
            <label htmlFor="ql-dur">Minutes</label>
            <input id="ql-dur" className="num" type="text" inputMode="numeric" value={durMin ? String(durMin) : ''} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '').slice(0, 3)); setDurMin(n > 0 ? n : null) }} placeholder="e.g. 50" autoComplete="off" />
          </div>
        )}
      </div>

      {!isRest && template && (
        <Disclosure
          id="ql-lifts"
          label="Lifts"
          summary={`${tplLifts.length} ${tplLifts.length === 1 ? 'lift' : 'lifts'}`}
          open={liftsOpen}
          onToggle={() => setLiftsOpen((v) => !v)}
        >
          {tplLifts.length === 0 ? (
            <p className="sheet-hint">This template has no lifts you still track.</p>
          ) : (
            <>
              <ul className="ql-lifts">
                {tplLifts.map(({ lift }) => {
                  const e = edits[lift.id] ?? initialEdit(lift)
                  const set = (patch: Partial<LiftEdit>) => setEdits((p) => ({ ...p, [lift.id]: { ...e, ...patch } }))
                  return (
                    <li key={lift.id} className="ql-lift">
                      <span className="ql-lift-name">{lift.exercise_name}</span>
                      <div className="ql-lift-fields">
                        <label className="ql-lift-field">
                          <span className="label">Sets</span>
                          <input className="num" type="text" inputMode="numeric" aria-label={`${lift.exercise_name} sets`} value={e.sets} onChange={(ev) => set({ sets: ev.target.value.replace(/\D/g, '').slice(0, 2) })} onFocus={(ev) => ev.currentTarget.select()} />
                        </label>
                        <label className="ql-lift-field">
                          <span className="label">Reps</span>
                          <input className="num" type="text" inputMode="numeric" aria-label={`${lift.exercise_name} reps`} value={e.reps} onChange={(ev) => set({ reps: ev.target.value.replace(/\D/g, '').slice(0, 3) })} onFocus={(ev) => ev.currentTarget.select()} />
                        </label>
                        <label className="ql-lift-field">
                          <span className="label">{lift.unit}</span>
                          <input className="num" type="text" inputMode="decimal" aria-label={`${lift.exercise_name} weight, ${lift.unit}`} value={e.weight} onChange={(ev) => set({ weight: cleanNumberInput(ev.target.value, true) })} onFocus={(ev) => ev.currentTarget.select()} />
                        </label>
                      </div>
                    </li>
                  )
                })}
              </ul>
              <p className="sheet-hint">Only lifts you change are updated.</p>
            </>
          )}
        </Disclosure>
      )}

      <div className="field">
        <label htmlFor="ql-notes">Notes</label>
        <textarea id="ql-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="How it felt, PRs, adjustments" />
      </div>

      <div className="sheet-section">
        <div className="sheet-label">Photo</div>
        {compressing ? (
          <div className="list-group">
            <div className="list-row" style={{ minHeight: 56 }} role="status">
              <span className="list-row-label">Compressing…</span>
              <div className="spinner" style={{ width: 22, height: 22, borderWidth: 2 }} />
            </div>
          </div>
        ) : !preview ? (
          <div className="list-group sheet-photo-add">
            <div className="list-row">
              <span className="list-row-label" style={{ color: 'var(--accent-ink)' }}>
                Add proof photo
              </span>
              <span className="list-row-value t-footnote">Optional</span>
            </div>
            <input ref={fileRef} type="file" accept="image/*" aria-label="Add proof photo" onChange={(e) => void onFile(e.target.files?.[0])} />
          </div>
        ) : (
          <div className="photo-preview photo-preview--portrait">
            <img src={preview} alt="Preview" />
            <button
              type="button"
              className="remove"
              onClick={() => {
                setPhotoFile(null)
                setPreview(null)
                if (fileRef.current) fileRef.current.value = ''
              }}
            >
              Remove
            </button>
          </div>
        )}
      </div>

      <Disclosure id="ql-more" label="More" summary={moreSummary || 'Focus, protein, creatine, meal'} open={moreOpen} onToggle={() => setMoreOpen((v) => !v)}>
        {!isRest && (
          <div className="sheet-section">
            <div className="sheet-label">Focus areas</div>
            <div className="chip-row" role="group" aria-label="Focus areas">
              {FOCUS_AREAS.map((area) => (
                <button key={area} type="button" className="chip chip--button sheet-chip sheet-chip--small" aria-pressed={focuses.includes(area)} onClick={() => toggleFocus(area)}>
                  {area}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="sheet-section">
          <div className="field">
            <label htmlFor="ql-protein">Protein (g)</label>
            <input id="ql-protein" className="num" type="text" inputMode="decimal" value={protein} onChange={(e) => setProtein(e.target.value)} placeholder="e.g. 40" autoComplete="off" />
          </div>
          <div className="chip-row">
            {PROTEIN_PRESETS.map((g) => (
              <button key={g} type="button" className="chip chip--button sheet-chip sheet-chip--small" aria-pressed={protein === String(g)} onClick={() => setProtein(String(g))}>
                {g} g
              </button>
            ))}
          </div>
        </div>
        <div className="sheet-section">
          <div className="field">
            <label htmlFor="ql-creatine">Creatine (g)</label>
            <input id="ql-creatine" className="num" type="text" inputMode="decimal" value={creatine} onChange={(e) => setCreatine(e.target.value)} placeholder="e.g. 5" autoComplete="off" />
          </div>
          <div className="chip-row">
            {CREATINE_PRESETS.map((g) => (
              <button key={g} type="button" className="chip chip--button sheet-chip sheet-chip--small" aria-pressed={creatine === String(g)} onClick={() => setCreatine(String(g))}>
                {g} g
              </button>
            ))}
            <button type="button" className="chip chip--button sheet-chip sheet-chip--small sheet-chip--muted" onClick={() => setCreatine('')}>
              Off
            </button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="ql-meal">Meal of the day</label>
          <textarea id="ql-meal" value={meal} onChange={(e) => setMeal(e.target.value)} placeholder="What you ate" />
        </div>
      </Disclosure>
    </Sheet>
  )
}
