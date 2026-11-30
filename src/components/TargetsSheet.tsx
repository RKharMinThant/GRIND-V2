import { useEffect, useId, useMemo, useState } from 'react'
import { toLocalDateString } from '../lib/dates'
import { resolveTargets } from '../lib/nutrition'
import {
  ACTIVITY_OPTIONS,
  fmtInt,
  KG_PER_LB,
  kgToLb,
  missingSummary,
  nearestRate,
  parseField,
  rateOptions,
  type NutritionPatch,
} from '../lib/nutritionUi'
import type { WeightUnit } from '../lib/units'
import type { ActivityLevel, NutritionGoal, Profile } from '../types/database'
import { Sheet, SheetCancel, SheetHeader } from './Sheet'

type Props = {
  open: boolean
  onClose: () => void
  profile: Pick<
    Profile,
    | 'sex'
    | 'birth_date'
    | 'height_cm'
    | 'nutrition_goal'
    | 'goal_rate_kg'
    | 'activity_level'
    | 'protein_per_kg'
    | 'target_mode'
    | 'custom_kcal'
    | 'custom_protein_g'
    | 'custom_carbs_g'
    | 'custom_fat_g'
    | 'burn_bonus_enabled'
  > | null
  weightUnit: WeightUnit
  latestWeightKg: number | null
  fitbitConnected: boolean
  onSave: (patch: NutritionPatch) => Promise<void>
  /** Adds a body weight entry for today, in kg */
  onLogWeight: (kg: number) => Promise<void>
}

type Form = {
  sex: 'male' | 'female' | ''
  birth: string
  height: string
  goal: NutritionGoal | ''
  rate: number
  activity: ActivityLevel | ''
  ppk: number
  custom: boolean
  cKcal: string
  cProtein: string
  cCarbs: string
  cFat: string
  bonus: boolean
}

const GOALS: { value: NutritionGoal; label: string }[] = [
  { value: 'lose', label: 'Lose' },
  { value: 'maintain', label: 'Maintain' },
  { value: 'gain', label: 'Gain' },
]

const str = (n: number | null | undefined) => (n == null ? '' : String(n))

function fromProfile(p: Props['profile'], unit: WeightUnit): Form {
  return {
    sex: p?.sex ?? '',
    birth: p?.birth_date ?? '',
    height: str(p?.height_cm != null ? Number(p.height_cm) : null),
    goal: p?.nutrition_goal ?? '',
    rate: nearestRate(p?.goal_rate_kg != null && Number(p.goal_rate_kg) > 0 ? Number(p.goal_rate_kg) : 0.5, unit),
    activity: p?.activity_level ?? '',
    ppk: p?.protein_per_kg != null ? Number(p.protein_per_kg) : 2.0,
    custom: p?.target_mode === 'custom',
    cKcal: str(p?.custom_kcal),
    cProtein: str(p?.custom_protein_g),
    cCarbs: str(p?.custom_carbs_g),
    cFat: str(p?.custom_fat_g),
    bonus: p?.burn_bonus_enabled !== false,
  }
}

/** Whole number within range; '' is fine when optional. Returns an error message or null. */
function intError(v: string, label: string, min: number, max: number, required = false): string | null {
  const n = parseField(v)
  if (n == null) return required ? `${label} is needed` : null
  if (Number.isNaN(n) || !Number.isInteger(n)) return `${label} must be a whole number`
  if (n < min || n > max) return `${label} should be ${min} to ${max}`
  return null
}

function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T | ''
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  const labelId = useId()
  return (
    <div className="list-row targets-choice">
      <span className="list-row-label" id={labelId}>
        {label}
      </span>
      <div className="segmented" role="group" aria-labelledby={labelId}>
        {options.map((o) => (
          <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Sheet to set what the calorie and protein targets are built from, with the result shown live. */
export function TargetsSheet({ open, onClose, profile, weightUnit, latestWeightKg, fitbitConnected, onSave, onLogWeight }: Props) {
  const uid = useId()
  const [form, setForm] = useState<Form>(() => fromProfile(profile, weightUnit))
  const [initial, setInitial] = useState<string>(() => JSON.stringify(fromProfile(profile, weightUnit)))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [weightInput, setWeightInput] = useState('')
  const [weightBusy, setWeightBusy] = useState(false)
  const [weightMsg, setWeightMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const patch = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    if (!open) return
    const f = fromProfile(profile, weightUnit)
    setForm(f)
    setInitial(JSON.stringify(f))
    setSaving(false)
    setError(null)
    setWeightInput('')
    setWeightMsg(null)
    // Reset only when the sheet opens, not on every profile refresh while it's open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const today = toLocalDateString()
  const heightN = parseField(form.height)
  const heightError =
    heightN == null ? null : Number.isNaN(heightN) || heightN < 100 || heightN > 250 ? 'Height should be 100 to 250 cm' : null
  const customErrors = form.custom
    ? {
        cKcal: intError(form.cKcal, 'Calories', 800, 6000, true),
        cProtein: intError(form.cProtein, 'Protein', 0, 500),
        cCarbs: intError(form.cCarbs, 'Carbs', 0, 1000),
        cFat: intError(form.cFat, 'Fat', 0, 400),
      }
    : { cKcal: null, cProtein: null, cCarbs: null, cFat: null }
  const birthError =
    form.birth && (form.birth > today || form.birth < '1900-01-01') ? 'Check your birth date' : null
  const hasError = Boolean(heightError || birthError || Object.values(customErrors).some(Boolean))

  const resolved = useMemo(() => {
    const num = (v: string) => {
      const n = parseField(v)
      return n == null || Number.isNaN(n) ? null : n
    }
    return resolveTargets(
      {
        sex: form.sex || null,
        birth_date: form.birth || null,
        height_cm: heightError ? null : num(form.height),
        nutrition_goal: form.goal || null,
        goal_rate_kg: form.goal === 'maintain' ? 0 : form.rate,
        activity_level: form.activity || null,
        protein_per_kg: form.ppk,
        target_mode: form.custom ? 'custom' : 'auto',
        custom_kcal: form.custom && !customErrors.cKcal ? num(form.cKcal) : null,
        custom_protein_g: form.custom && !customErrors.cProtein ? num(form.cProtein) : null,
        custom_carbs_g: form.custom && !customErrors.cCarbs ? num(form.cCarbs) : null,
        custom_fat_g: form.custom && !customErrors.cFat ? num(form.cFat) : null,
      },
      latestWeightKg,
      today,
    )
  }, [form, heightError, customErrors.cKcal, customErrors.cProtein, customErrors.cCarbs, customErrors.cFat, latestWeightKg, today])

  const dirty = JSON.stringify(form) !== initial
  const showWeight = (kg: number) => (weightUnit === 'lb' ? `${(Math.round(kgToLb(kg) * 10) / 10).toFixed(1)} lb` : `${(Math.round(kg * 10) / 10).toFixed(1)} kg`)

  async function logWeight() {
    const n = parseField(weightInput)
    if (n == null || Number.isNaN(n)) {
      setWeightMsg({ text: 'Enter a number', ok: false })
      return
    }
    const kg = weightUnit === 'lb' ? n * KG_PER_LB : n
    if (kg < 25 || kg > 350) {
      setWeightMsg({ text: weightUnit === 'lb' ? 'Weight should be 55 to 770 lb' : 'Weight should be 25 to 350 kg', ok: false })
      return
    }
    setWeightBusy(true)
    setWeightMsg(null)
    try {
      await onLogWeight(Math.round(kg * 10) / 10)
      setWeightInput('')
      setWeightMsg({ text: 'Weight logged', ok: true })
    } catch (e) {
      setWeightMsg({ text: e instanceof Error ? e.message : 'Could not save', ok: false })
    } finally {
      setWeightBusy(false)
    }
  }

  async function save() {
    if (hasError || saving) return
    const num = (v: string) => {
      const n = parseField(v)
      return n == null || Number.isNaN(n) ? null : n
    }
    const out: NutritionPatch = {
      height_cm: num(form.height),
      nutrition_goal: form.goal || null,
      goal_rate_kg: form.goal && form.goal !== 'maintain' ? form.rate : form.goal ? 0 : null,
      activity_level: form.activity || null,
      protein_per_kg: Math.round(form.ppk * 10) / 10,
      target_mode: form.custom ? 'custom' : 'auto',
      // With custom mode off the fields are hidden, so keep what the profile already has
      custom_kcal: form.custom ? num(form.cKcal) : (profile?.custom_kcal ?? null),
      custom_protein_g: form.custom ? num(form.cProtein) : (profile?.custom_protein_g ?? null),
      custom_carbs_g: form.custom ? num(form.cCarbs) : (profile?.custom_carbs_g ?? null),
      custom_fat_g: form.custom ? num(form.cFat) : (profile?.custom_fat_g ?? null),
      burn_bonus_enabled: form.bonus,
    }
    if (form.sex && form.sex !== (profile?.sex ?? '')) out.sex = form.sex
    if (form.birth && form.birth !== (profile?.birth_date ?? '')) out.birth_date = form.birth
    setSaving(true)
    setError(null)
    try {
      await onSave(out)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
      setSaving(false)
    }
  }

  const titleId = 'targets-sheet-title'
  const t = resolved.targets
  const weightKnown = latestWeightKg != null

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!saving && !dirty}
      labelledBy={titleId}
      className="sheet--log"
      header={
        <SheetHeader
          title="Food targets"
          titleId={titleId}
          leading={<SheetCancel disabled={saving} confirm={dirty ? 'Discard your changes?' : undefined} />}
        />
      }
      footer={
        <div className="sheet-footer-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg sheet-footer-main"
            onClick={() => void save()}
            disabled={saving || hasError || !dirty}
            aria-busy={saving}
          >
            {saving ? 'Saving…' : 'Save targets'}
          </button>
        </div>
      }
    >
      {error && (
        <div className="sheet-error" role="alert">
          {error}
        </div>
      )}

      {/* Result first, so every change below shows its effect */}
      <section className="targets-result card" aria-label="Your targets" aria-live="polite">
        {t ? (
          <>
            <p className="t-eyebrow">{resolved.mode === 'custom' ? 'Your numbers' : 'Your daily targets'}</p>
            <p className="targets-result-main">
              <span className="t-display t-display--m">{fmtInt(t.protein_g)} g</span> <span className="t-subhead">protein</span>
              <span className="targets-sep" aria-hidden>
                ·
              </span>
              <span className="t-display t-display--m">{fmtInt(t.kcal)}</span> <span className="t-subhead">kcal</span>
            </p>
            <p className="t-footnote">
              {fmtInt(t.carbs_g)} g carbs · {fmtInt(t.fat_g)} g fat
            </p>
          </>
        ) : (
          <>
            <p className="t-eyebrow">Your daily targets</p>
            <p className="t-subhead">Still needed: {missingSummary(resolved.missing)}.</p>
          </>
        )}
        <p className="t-footnote targets-estimate">These are a starting estimate. Watch how your weight moves for a few weeks and adjust.</p>
      </section>

      <div className="sheet-section">
        <div className="sheet-label">About you</div>
        <div className="list-group">
          <Choice
            label="Sex"
            value={form.sex}
            options={[
              { value: 'male' as const, label: 'Male' },
              { value: 'female' as const, label: 'Female' },
            ]}
            onChange={(v) => patch('sex', v)}
          />
          <label className="list-row" htmlFor={`${uid}-birth`}>
            <span className="list-row-label">Birth date</span>
            <input
              id={`${uid}-birth`}
              className="list-row-input"
              type="date"
              min="1900-01-01"
              max={today}
              value={form.birth}
              // Cleared on purpose is ignored: GRIND Age needs it
              onChange={(e) => e.target.value && patch('birth', e.target.value)}
            />
          </label>
          <label className="list-row" htmlFor={`${uid}-height`}>
            <span className="list-row-label">Height</span>
            <input
              id={`${uid}-height`}
              className="list-row-input num"
              type="text"
              inputMode="decimal"
              placeholder="175"
              value={form.height}
              aria-invalid={heightError ? true : undefined}
              aria-describedby={heightError ? `${uid}-height-err` : undefined}
              onChange={(e) => patch('height', e.target.value)}
            />
            <span className="list-row-unit">cm</span>
          </label>
          <div className="list-row targets-weight">
            <span className="list-row-label">Body weight</span>
            <span className="list-row-value">{weightKnown ? showWeight(latestWeightKg) : 'Not logged'}</span>
          </div>
          <div className="list-row">
            <label className="list-row-label" htmlFor={`${uid}-weight`}>
              Log weight
            </label>
            <input
              id={`${uid}-weight`}
              className="list-row-input num"
              type="text"
              inputMode="decimal"
              placeholder={weightUnit === 'lb' ? '170.0' : '77.0'}
              value={weightInput}
              disabled={weightBusy}
              onChange={(e) => setWeightInput(e.target.value)}
            />
            <span className="list-row-unit">{weightUnit}</span>
            <button
              type="button"
              className="set-inline-btn"
              onClick={() => void logWeight()}
              disabled={weightBusy || !weightInput.trim()}
              aria-busy={weightBusy}
            >
              {weightBusy ? 'Saving…' : 'Log'}
            </button>
          </div>
        </div>
        {birthError && (
          <p className="mif-error" role="alert">
            {birthError}
          </p>
        )}
        {heightError && (
          <p id={`${uid}-height-err`} className="mif-error" role="alert">
            {heightError}
          </p>
        )}
        {weightMsg && (
          <p className="sheet-hint" data-ok={weightMsg.ok} role="status">
            {weightMsg.text}
          </p>
        )}
        <p className="sheet-hint">Sex and birth date are shared with your GRIND Age. Your targets use your latest body weight.</p>
      </div>

      <div className="sheet-section">
        <div className="sheet-label">Goal</div>
        <div className="list-group">
          <Choice
            label="Goal"
            value={form.goal}
            options={GOALS}
            onChange={(v) => patch('goal', v)}
          />
          {form.goal && form.goal !== 'maintain' && (
            <Choice
              label="Pace per week"
              value={form.rate}
              options={rateOptions(weightUnit).map((o) => ({ value: o.kg, label: o.label }))}
              onChange={(v) => patch('rate', v)}
            />
          )}
        </div>
      </div>

      <div className="sheet-section">
        <div className="sheet-label" id={`${uid}-act`}>
          Activity level
        </div>
        <div className="list-group" role="radiogroup" aria-labelledby={`${uid}-act`}>
          {ACTIVITY_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={form.activity === o.value}
              className="list-row targets-activity"
              onClick={() => patch('activity', o.value)}
            >
              <span className="set-switch-text">
                <span className="set-switch-label">{o.label}</span>
                <span className="set-switch-desc">{o.hint}</span>
              </span>
              {form.activity === o.value && (
                <svg className="targets-check" viewBox="0 0 16 16" aria-hidden width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m3 8.5 3.2 3L13 4.5" />
                </svg>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="sheet-section">
        <div className="sheet-label">Protein</div>
        <div className="list-group">
          <div className="list-row targets-slider">
            <label className="list-row-label" htmlFor={`${uid}-ppk`}>
              Per kg of body weight
            </label>
            <output htmlFor={`${uid}-ppk`} className="num">
              {form.ppk.toFixed(1)} g
            </output>
          </div>
          <div className="list-row">
            <input
              id={`${uid}-ppk`}
              type="range"
              className="targets-range"
              min={1}
              max={3}
              step={0.1}
              value={form.ppk}
              aria-valuetext={`${form.ppk.toFixed(1)} grams per kilogram`}
              onChange={(e) => patch('ppk', Math.round(Number(e.target.value) * 10) / 10)}
            />
          </div>
        </div>
        <p className="sheet-hint">2.0 is a good default for training. Most people land between 1.6 and 2.2.</p>
      </div>

      <div className="sheet-section">
        <div className="sheet-label">Your own numbers</div>
        <div className="list-group">
          <div className="list-row set-switch-row">
            <div className="set-switch-text">
              <span className="set-switch-label" id={`${uid}-custom`}>
                Use my own numbers
              </span>
              <p className="set-switch-desc">Skip the estimate and enter your own targets.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.custom}
              aria-labelledby={`${uid}-custom`}
              className={`switch ${form.custom ? 'on' : ''}`}
              onClick={() => patch('custom', !form.custom)}
            >
              <span className="switch-knob" aria-hidden />
            </button>
          </div>
          {form.custom &&
            (
              [
                ['cKcal', 'Calories', 'kcal'],
                ['cProtein', 'Protein', 'g'],
                ['cCarbs', 'Carbs', 'g'],
                ['cFat', 'Fat', 'g'],
              ] as const
            ).map(([key, label, unit]) => (
              <label className="list-row" htmlFor={`${uid}-${key}`} key={key}>
                <span className="list-row-label">{label}</span>
                <input
                  id={`${uid}-${key}`}
                  className="list-row-input num"
                  type="text"
                  inputMode="numeric"
                  placeholder={key === 'cKcal' ? '2400' : 'Auto'}
                  value={form[key]}
                  aria-invalid={customErrors[key] ? true : undefined}
                  aria-describedby={customErrors[key] ? `${uid}-${key}-err` : undefined}
                  onChange={(e) => patch(key, e.target.value)}
                />
                <span className="list-row-unit">{unit}</span>
              </label>
            ))}
        </div>
        {form.custom &&
          (['cKcal', 'cProtein', 'cCarbs', 'cFat'] as const).map(
            (k) =>
              customErrors[k] && (
                <p key={k} id={`${uid}-${k}-err`} className="mif-error" role="alert">
                  {customErrors[k]}
                </p>
              ),
          )}
        {form.custom && <p className="sheet-hint">Leave protein, carbs or fat on Auto and GRIND fills them in.</p>}
      </div>

      <div className="sheet-section">
        <div className="list-group">
          <div className="list-row set-switch-row">
            <div className="set-switch-text">
              <span className="set-switch-label" id={`${uid}-bonus`}>
                Add calories on big Fitbit burn days
              </span>
              <p className="set-switch-desc">
                {fitbitConnected
                  ? "On days your burn is well above your usual, GRIND adds half the extra to that day's calories."
                  : 'Needs Fitbit. Connect it in Settings to use this.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={fitbitConnected && form.bonus}
              aria-labelledby={`${uid}-bonus`}
              className={`switch ${fitbitConnected && form.bonus ? 'on' : ''}`}
              disabled={!fitbitConnected}
              onClick={() => patch('bonus', !form.bonus)}
            >
              <span className="switch-knob" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </Sheet>
  )
}
