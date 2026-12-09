import { useMemo } from 'react'
import { unlinkedWorkouts, formatSleep } from '../health/logic'
import { ageGapLabel, gapTone } from '../health/grindAge'
import { ageGap } from '../health/grindAge'
import { readinessView, ZONE_INFO } from '../health/readiness'
import type { HealthWorkout } from '../health/types'
import type { HealthState } from '../health/useHealth'
import { DEFAULT_DISTANCE_UNIT, DEFAULT_WEEK_START, DEFAULT_WEIGHT_UNIT, formatDistance, type DistanceUnit, type WeekStart, type WeightUnit } from '../lib/units'
import { addDays, friendlyDateShort, greetingForHour, startOfWeek, toLocalDateString, weekSessionCount } from '../lib/dates'
import type { StreakStats } from '../lib/streaks'
import { isRestLog, type Log } from '../types/database'
import type { GrindAgeState } from '../hooks/useGrindAge'
import type { NutritionTargetsState } from '../hooks/useNutritionTargets'
import type { Totals } from '../lib/nutrition'
import { fmtInt, kgToLb } from '../lib/nutritionUi'
import type { LiftHistoryPoint } from '../lib/overload'
import { liftingVolumeByDay, loadSummary } from '../lib/trainingLoad'
import { computeVerdict } from '../lib/verdict'
import { ActivityRings } from './ActivityRings'
import { MetricRow, METRIC_ICONS } from './MetricRow'
import { ResumeBanner } from './session/ResumeBanner'
import type { SessionDraft } from '../lib/session'
import { VerdictPanel } from './VerdictPanel'
import { WorkoutDetectedCard } from './WorkoutDetectedCard'

type Props = {
  logs: Log[]
  stats: StreakStats
  photoUrls: Record<string, string>
  displayName: string
  weeklyGoal: number
  onOpenLog: (id: string) => void
  /** Open the log chooser (live workout or quick log) */
  onLogToday: () => void
  /** Today's primary action: start the next-up template's live workout */
  onStartWorkout?: () => void
  /** An unfinished live workout, shown above today's call */
  resume?: { draft: SessionDraft; onResume: () => void; onDiscard: () => void } | null
  onViewAll: () => void
  /** One-tap rest day for today (or a given date). */
  onRestDay: (date?: string) => Promise<void>
  health: HealthState
  /** Open the log form with a tracker workout attached */
  onLogWorkout: (workout: HealthWorkout) => void
  stepGoal: number
  onOpenBody: () => void
  grindAge: GrindAgeState
  onOpenGrindAge: () => void
  onOpenSettings: () => void
  nutrition: NutritionTargetsState
  /** Today's eaten totals */
  foodTotals: Totals
  onOpenFood: () => void
  onSetupTargets: () => void
  foodLoading?: boolean
  foodError?: string | null
  onRetryFood?: () => void
  weekStart?: WeekStart
  distanceUnit?: DistanceUnit
  weightUnit?: WeightUnit
  /** Opens the body weight chart */
  onOpenWeight?: () => void
  /** Lift history, when already loaded elsewhere. Feeds the training-load check; never fetched here. */
  liftHistory?: LiftHistoryPoint[]
  /** Name of the template Start will actually open; null when Start falls back to the quick log */
  nextWorkoutName?: string | null
}

/** Readiness and sleep only count when they describe last night (or the night before at the very latest). */
function isFresh(date: string | undefined, today: string): boolean {
  return !!date && date >= addDays(today, -1)
}

export function Dashboard({
  logs,
  stats,
  displayName,
  weeklyGoal,
  onOpenLog,
  onLogToday,
  onStartWorkout,
  resume,
  onViewAll,
  onRestDay,
  health,
  onLogWorkout,
  stepGoal,
  onOpenBody,
  grindAge,
  onOpenGrindAge,
  onOpenSettings,
  nutrition,
  foodTotals,
  onOpenFood,
  onSetupTargets,
  foodLoading,
  foodError,
  onRetryFood,
  weekStart = DEFAULT_WEEK_START,
  distanceUnit = DEFAULT_DISTANCE_UNIT,
  weightUnit = DEFAULT_WEIGHT_UNIT,
  onOpenWeight,
  liftHistory,
  nextWorkoutName = null,
}: Props) {
  const recent = logs.slice(0, 4)
  const logDates = logs.map((l) => l.log_date)
  const today = toLocalDateString()
  const goal = Math.max(1, weeklyGoal)
  const weekCount = weekSessionCount(logDates, today, weekStart)
  const firstName = displayName.split(' ')[0] || displayName
  const connected = health.isConnected
  const detected = connected ? unlinkedWorkouts(health.workouts, logs, health.dismissedIds, today) : []

  // Recovery inputs: only from a connected tracker, only when they describe last night
  const recovery = connected && isFresh(health.recovery?.date, today) ? health.recovery : null
  const rview = connected && isFresh(health.readiness?.date, today) ? readinessView(health.readiness) : null
  const readinessScore = rview?.kind === 'score' ? rview.score : null
  const sleepMin = recovery?.sleepMin ?? null
  const rhr = health.readiness?.restingHr
  const restingHrDelta =
    rview && rhr && rhr.value != null && rhr.baseline != null
      ? rhr.value - rhr.baseline
      : recovery && recovery.restingHr != null && recovery.restingHrAvg != null
        ? recovery.restingHr - recovery.restingHrAvg
        : null

  const load = useMemo(
    () => (liftHistory && liftHistory.length ? loadSummary(liftingVolumeByDay(liftHistory, weightUnit), today) : null),
    [liftHistory, weightUnit, today],
  )

  const verdict = computeVerdict({
    today,
    logs,
    weeklyGoal,
    weekStart,
    readiness: readinessScore,
    restingHrDelta,
    sleepHours: sleepMin != null ? sleepMin / 60 : null,
    load,
  })

  function openTodayLog() {
    const todays = logs.filter((l) => l.log_date === today)
    const pick = todays.find((l) => !isRestLog(l.workout)) ?? todays[0]
    if (pick) onOpenLog(pick.id)
  }

  // Ring progress. Calories only count once targets exist; steps only from a connected tracker.
  const steps = connected ? health.today?.steps ?? null : null
  const kcalTarget = nutrition.targets ? nutrition.targets.kcal + nutrition.bonus : 0
  const kcalProgress = kcalTarget > 0 ? foodTotals.kcal / kcalTarget : 0
  const stepProgress = steps != null && stepGoal > 0 ? steps / stepGoal : 0

  const dateEyebrow = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })

  // ── Rows ──
  const weekStartDate = startOfWeek(today, weekStart)
  const logged = new Set(logDates)
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekStartDate, i)
    return { on: logged.has(d), today: d === today }
  })
  const left = goal - weekCount
  const pct = (n: number) => `${Math.round(Math.max(0, Math.min(1, n)) * 100)}%`
  const bar = (n: number) => (
    <span className="mrow-bar">
      <span style={{ width: pct(n) }} />
    </span>
  )
  const I = METRIC_ICONS

  const rows: { key: string; node: React.ReactNode }[] = []

  rows.push({
    key: 'week',
    node: (
      <MetricRow
        title="This week"
        tone={left <= 0 ? 'good' : 'accent'}
        icon={I.calendar}
        value={`${weekCount}/${goal}`}
        unit="sessions"
        caption={left <= 0 ? 'Goal hit' : `${left} to go`}
        visual={
          <span className="mrow-days">
            {weekDays.map((d, i) => (
              <span key={i} className={`${d.on ? 'on' : ''} ${d.today ? 'today' : ''}`.trim()} />
            ))}
          </span>
        }
        ariaLabel={`This week: ${weekCount} of ${goal} sessions. ${left <= 0 ? 'Goal hit' : `${left} to go`}. Open your log`}
        onOpen={onViewAll}
      />
    ),
  })

  rows.push({
    key: 'streak',
    node:
      stats.current > 0 ? (
        <MetricRow
          title="Streak"
          tone="warn"
          icon={I.flame}
          value={stats.current}
          unit={stats.current === 1 ? 'day' : 'days'}
          caption={stats.best > stats.current ? `Best ${stats.best} days` : 'Your best yet'}
          ariaLabel={`Streak: ${stats.current} ${stats.current === 1 ? 'day' : 'days'}. Best ${stats.best}. Open your log`}
          onOpen={onViewAll}
        />
      ) : (
        <MetricRow title="Streak" tone="warn" icon={I.flame} empty="Log a session to start a streak" onOpen={onLogToday} />
      ),
  })

  const calIcon = I.fork
  if (nutrition.error && !nutrition.targets) {
    rows.push({ key: 'food', node: <MetricRow title="Calories" tone="strength" icon={calIcon} empty="Could not load targets. Tap to retry" onOpen={() => void nutrition.refreshWeight()} /> })
  } else if (foodError) {
    rows.push({ key: 'food', node: <MetricRow title="Calories" tone="strength" icon={calIcon} empty="Could not load your food log. Tap to retry" onOpen={() => onRetryFood?.()} /> })
  } else if (nutrition.loading || foodLoading) {
    rows.push({ key: 'food', node: <RowSkeleton /> })
  } else if (!nutrition.targets) {
    rows.push({ key: 'food', node: <MetricRow title="Calories" tone="strength" icon={calIcon} empty="Set targets to track calories and protein" onOpen={onSetupTargets} /> })
  } else {
    const t = nutrition.targets
    const pLeft = Math.round(t.protein_g - foodTotals.protein_g)
    rows.push({
      key: 'food',
      node: (
        <MetricRow
          title="Calories"
          tone="strength"
          icon={calIcon}
          value={fmtInt(foodTotals.kcal)}
          unit={`of ${fmtInt(kcalTarget)} kcal`}
          visual={bar(kcalProgress)}
          ariaLabel={`Calories: ${fmtInt(foodTotals.kcal)} of ${fmtInt(kcalTarget)}. Open Food`}
          onOpen={onOpenFood}
        />
      ),
    })
    rows.push({
      key: 'protein',
      node: (
        <MetricRow
          title="Protein"
          tone="strength"
          icon={I.bolt}
          value={fmtInt(foodTotals.protein_g)}
          unit={`of ${fmtInt(t.protein_g)} g`}
          caption={pLeft > 0 ? `${fmtInt(pLeft)} g to go` : 'Target reached'}
          visual={bar(t.protein_g > 0 ? foodTotals.protein_g / t.protein_g : 0)}
          ariaLabel={`Protein ${fmtInt(foodTotals.protein_g)} of ${fmtInt(t.protein_g)} grams, ${pLeft > 0 ? `${pLeft} to go` : 'target reached'}. Open Food`}
          onOpen={onOpenFood}
        />
      ),
    })
  }

  if (steps != null) {
    const km = health.today?.distanceKm
    rows.push({
      key: 'steps',
      node: (
        <MetricRow
          title="Steps"
          tone="activity"
          icon={I.steps}
          value={fmtInt(steps)}
          unit={`of ${fmtInt(stepGoal)}`}
          caption={km != null ? formatDistance(km, distanceUnit) : undefined}
          visual={bar(stepProgress)}
          ariaLabel={`Steps today: ${fmtInt(steps)} of ${fmtInt(stepGoal)}. Open Fitbit details`}
          onOpen={onOpenBody}
        />
      ),
    })
  }

  if (sleepMin != null) {
    rows.push({
      key: 'sleep',
      node: (
        <MetricRow
          title="Sleep"
          tone="sleep"
          icon={I.moon}
          value={formatSleep(sleepMin)}
          caption={recovery?.restingHr != null ? `Resting HR ${Math.round(recovery.restingHr)} bpm` : 'Last night'}
          ariaLabel={`Sleep last night: ${formatSleep(sleepMin)}. Open Fitbit details`}
          onOpen={onOpenBody}
        />
      ),
    })
  }

  if (rview?.kind === 'score') {
    rows.push({
      key: 'readiness',
      node: (
        <MetricRow
          title="Readiness"
          tone="heart"
          icon={I.heart}
          value={rview.score}
          unit="/100"
          caption={ZONE_INFO[rview.zone].word}
          ariaLabel={`Readiness ${rview.score} of 100. ${ZONE_INFO[rview.zone].line}. Open Fitbit details`}
          onOpen={onOpenBody}
        />
      ),
    })
  }

  if (nutrition.latestWeightKg != null) {
    const w = weightUnit === 'lb' ? kgToLb(nutrition.latestWeightKg) : nutrition.latestWeightKg
    rows.push({
      key: 'weight',
      node: (
        <MetricRow
          title="Body weight"
          tone="sleep"
          icon={I.scale}
          value={(Math.round(w * 10) / 10).toFixed(1)}
          unit={weightUnit}
          caption="Latest weigh-in"
          ariaLabel={`Body weight ${(Math.round(w * 10) / 10).toFixed(1)} ${weightUnit}, latest weigh-in. Open chart`}
          onOpen={onOpenWeight ?? onOpenBody}
        />
      ),
    })
  }

  if (connected) {
    const ga = grindAge.data
    if (!ga) {
      if (grindAge.loading) rows.push({ key: 'age', node: <RowSkeleton /> })
    } else if (ga.status === 'needs_profile') {
      rows.push({ key: 'age', node: <MetricRow title="GRIND Age" icon={I.clock} empty="Add your birth date and sex" onOpen={onOpenSettings} /> })
    } else if (ga.status === 'ok') {
      const r = ga.result
      const gt = gapTone(ageGap(r))
      rows.push({
        key: 'age',
        node: (
          <MetricRow
            title="GRIND Age"
            tone={gt === 'accent' ? 'good' : gt === 'danger' ? 'warn' : 'accent'}
            icon={I.clock}
            value={r.grindAge.toFixed(1)}
            unit="yrs"
            caption={ageGapLabel(r)}
            ariaLabel={`GRIND Age ${r.grindAge.toFixed(1)}. ${ageGapLabel(r)}. Open details`}
            onOpen={onOpenGrindAge}
          />
        ),
      })
    }
  }

  const rings = (
    <ActivityRings
      ariaLabel={`Sessions ${weekCount} of ${goal} this week, calories ${Math.round(kcalProgress * 100)}% of target, steps ${Math.round(stepProgress * 100)}% of goal`}
      rings={[
        { progress: weekCount / goal, tone: 'accent' },
        { progress: kcalProgress, tone: 'strength' },
        { progress: stepProgress, tone: 'activity' },
      ]}
    />
  )

  return (
    <div className="page home-page today-page">
      <header className="home-greeting">
        <div className="home-greeting-text">
          <div className="home-date">{dateEyebrow}</div>
          <h1 className="page-title">
            {greetingForHour()}, {firstName}
          </h1>
        </div>
      </header>

      {resume && <ResumeBanner draft={resume.draft} onResume={resume.onResume} onDiscard={resume.onDiscard} />}

      <VerdictPanel
        verdict={verdict}
        nextName={nextWorkoutName}
        onStart={onStartWorkout ?? onLogToday}
        onRestDay={() => onRestDay()}
        onViewLog={openTodayLog}
        rings={rings}
      />

      <section aria-labelledby="today-summary-title">
        <div className="section-header">
          <h2 id="today-summary-title">Summary</h2>
        </div>
        <div className="metric-rows">
          {rows.map((r) => (
            <div key={r.key} className="today-row">
              {r.node}
            </div>
          ))}
        </div>
      </section>

      {detected[0] && (
        <div className="today-detected">
          <WorkoutDetectedCard
            workout={detected[0]}
            moreCount={detected.length - 1}
            onLog={onLogWorkout}
            onDismiss={health.dismiss}
          />
        </div>
      )}

      {recent.length > 0 && (
        <section className="today-recent" aria-labelledby="today-recent-title">
          <div className="section-header">
            <h2 id="today-recent-title">Recent workouts</h2>
            <button type="button" onClick={onViewAll}>
              See all
            </button>
          </div>
          <div className="list-group">
            {recent.map((log) => {
              const rest = isRestLog(log.workout)
              const sub = [friendlyDateShort(log.log_date), rest ? null : log.duration].filter(Boolean).join(' · ')
              return (
                <button key={log.id} type="button" className="list-row list-row--nav" onClick={() => onOpenLog(log.id)}>
                  <span className="today-recent-text">
                    <span className="today-recent-title">{rest ? 'Rest day' : log.workout}</span>
                    <span className="today-recent-sub">{sub}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}

/** MetricRow-shaped placeholder while targets or GRIND Age load */
function RowSkeleton() {
  return (
    <div className="mrow today-skel" aria-busy="true" aria-label="Loading">
      <span className="today-skel-bar today-skel-bar--title" />
      <span className="today-skel-bar today-skel-bar--value" />
    </div>
  )
}
