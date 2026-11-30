import { useId, useState } from 'react'
import type { NutritionTargetsState } from '../hooks/useNutritionTargets'
import { fmtInt, missingSummary } from '../lib/nutritionUi'
import { remaining, type Targets, type Totals } from '../lib/nutrition'
import { Ring } from './charts/Ring'
import { CountUp } from './CountUp'

const BONUS_RULE = "Today's Fitbit burn is well above your usual, so GRIND adds half the extra."

function InfoIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 7.25v3.5" />
      <circle cx="8" cy="5.1" r="0.4" fill="currentColor" />
    </svg>
  )
}

/** "+X kcal from a bigger burn day" with a small info button that explains the rule. */
export function BonusNote({ bonus }: { bonus: number }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  if (bonus <= 0) return null
  return (
    <div
      className="nut-bonus"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          setOpen(false)
        }
      }}
    >
      <p className="nut-bonus-line t-footnote">
        <span>+{fmtInt(bonus)} kcal from a bigger burn day</span>
        <button
          type="button"
          className="nut-info"
          aria-label="How the burn bonus works"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
        >
          <InfoIcon />
        </button>
      </p>
      {open && (
        <p id={id} className="nut-bonus-tip t-footnote" role="note">
          {BONUS_RULE}
        </p>
      )}
    </div>
  )
}

function MacroBar({ label, eaten, target, tone }: { label: string; eaten: number; target: number; tone: 'carbs' | 'fat' }) {
  const pct = target > 0 ? Math.min(1, eaten / target) : 0
  const text = `${label} ${fmtInt(eaten)} of ${fmtInt(target)} grams`
  return (
    <div className="nut-macro">
      <div className="nut-macro-top t-footnote" aria-hidden>
        <span>{label}</span>
        <span className="num">
          {fmtInt(eaten)} / {fmtInt(target)} g
        </span>
      </div>
      <div className="nut-bar" data-tone={tone} role="img" aria-label={text}>
        <span style={{ width: `${pct * 100}%` }} />
      </div>
    </div>
  )
}

/** Protein ring, calories, and carb and fat bars for one day. Shared by the Home card and the Food page; no buttons inside. */
export function NutritionSummary({ targets, totals, bonus }: { targets: Targets; totals: Totals; bonus: number }) {
  const rem = remaining(targets, totals, bonus)
  const kcalTarget = targets.kcal + bonus
  const kcalPct = kcalTarget > 0 ? Math.min(1, totals.kcal / kcalTarget) : 0
  const proteinLeft = Math.round(targets.protein_g - totals.protein_g)
  const proteinNote = proteinLeft > 0 ? `${proteinLeft} g to go` : 'Target reached'
  const kcalNote = rem.over ? `${fmtInt(-rem.kcal)} over` : `${fmtInt(rem.kcal)} left`

  return (
    <>
      <div className="nut-top">
        <div className="nut-protein">
          <Ring
            size={120}
            tone="accent"
            glow
            display
            progress={targets.protein_g > 0 ? totals.protein_g / targets.protein_g : 0}
            label={fmtInt(totals.protein_g)}
            sublabel={`of ${fmtInt(targets.protein_g)} g`}
            ariaLabel={`Protein ${fmtInt(totals.protein_g)} of ${fmtInt(targets.protein_g)} grams. ${proteinNote}`}
          />
          <span className="t-eyebrow t-tone">Protein</span>
          <span className="t-footnote nut-note">{proteinNote}</span>
        </div>

        <div className="nut-kcal">
          <span className="t-eyebrow">Calories</span>
          <span className="nut-kcal-eaten">
            <CountUp className="t-display t-display--l" value={Math.round(totals.kcal)} format={fmtInt} />
            <span className="nut-kcal-of t-footnote">of {fmtInt(kcalTarget)} kcal</span>
          </span>
          <div
            className="nut-bar nut-bar--kcal"
            data-tone={rem.over ? 'over' : 'kcal'}
            role="img"
            aria-label={`Calories ${fmtInt(totals.kcal)} of ${fmtInt(kcalTarget)}. ${kcalNote}`}
          >
            <span style={{ width: `${kcalPct * 100}%` }} />
          </div>
          <span className="nut-remaining" data-over={rem.over ? 'true' : 'false'}>
            {kcalNote}
          </span>
        </div>
      </div>

      <div className="nut-macros">
        <MacroBar label="Carbs" eaten={totals.carbs_g} target={targets.carbs_g} tone="carbs" />
        <MacroBar label="Fat" eaten={totals.fat_g} target={targets.fat_g} tone="fat" />
      </div>
    </>
  )
}

type Props = {
  nutrition: NutritionTargetsState
  /** Today's totals */
  totals: Totals
  onOpen: () => void
  onLogMeal: () => void
  onSetup: () => void
  /** Today's meals are still loading, so the totals are unknown rather than zero */
  mealsLoading?: boolean
  mealsError?: string | null
  onRetryMeals?: () => void
}

/** Home card: today's protein and calories at a glance, or a calm prompt to set targets. */
export function NutritionCard({ nutrition, totals, onOpen, onLogMeal, onSetup, mealsLoading = false, mealsError = null, onRetryMeals }: Props) {
  const { targets, missing, bonus, loading } = nutrition

  if (nutrition.error && !targets) {
    return (
      <section className="nutrition" aria-label="Food today">
        <div className="section-header">
          <h2>Food today</h2>
        </div>
        <div className="card nutrition-card">
          <div className="grind-age-line" role="alert">
            <span>Couldn’t load your food targets.</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void nutrition.refreshWeight()}>
              Retry
            </button>
          </div>
        </div>
      </section>
    )
  }

  if (mealsError) {
    return (
      <section className="nutrition" aria-label="Food today">
        <div className="section-header">
          <h2>Food today</h2>
        </div>
        <div className="card nutrition-card">
          <div className="grind-age-line" role="alert">
            <span>Couldn’t load your food log.</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRetryMeals}>
              Retry
            </button>
          </div>
        </div>
      </section>
    )
  }

  if (loading || mealsLoading) {
    return (
      <section className="nutrition" aria-label="Food today" aria-busy="true">
        <div className="section-header">
          <h2>Food today</h2>
        </div>
        <div className="card nutrition-card">
          <div className="grind-age-skeleton" aria-hidden>
            <span />
            <span />
          </div>
        </div>
      </section>
    )
  }

  if (!targets) {
    const need = missingSummary(missing)
    return (
      <section className="nutrition" aria-label="Food today">
        <div className="section-header">
          <h2>Food today</h2>
        </div>
        <div className="card nutrition-card">
          <h3 className="t-headline">Set your food targets</h3>
          <p className="t-subhead nut-setup-copy">
            {need
              ? `To work out your calories and protein, GRIND needs your ${need}.`
              : 'Pick your goal and GRIND works out your calories and protein.'}{' '}
            Your sex and birth date are the same ones used for your GRIND Age.
          </p>
          {totals.kcal > 0 && (
            <p className="t-footnote nut-setup-eaten">
              Eaten today: {fmtInt(totals.kcal)} kcal, {fmtInt(totals.protein_g)} g protein
            </p>
          )}
          <div className="nut-actions">
            <button type="button" className="btn btn-primary" onClick={onSetup}>
              Set targets
            </button>
            <button type="button" className="btn btn-ghost" onClick={onLogMeal}>
              Log meal
            </button>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="nutrition" aria-label="Food today">
      <div className="section-header">
        <h2>Food today</h2>
      </div>
      <div className="card instrument nutrition-card" data-tone="accent">
        <button type="button" className="nut-main" onClick={onOpen}>
          <span className="sr-only">Open food diary</span>
          <NutritionSummary targets={targets} totals={totals} bonus={bonus} />
        </button>
        {/* Outside the tap target: it holds its own button */}
        <BonusNote bonus={bonus} />
        <div className="nut-actions">
          <button type="button" className="btn btn-primary" onClick={onLogMeal}>
            Log meal
          </button>
        </div>
      </div>
    </section>
  )
}
