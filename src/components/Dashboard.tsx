import { useMemo } from 'react'
import { unlinkedWorkouts, formatSleep } from '../health/logic'
import { ageGapLabel, gapTone } from '../health/grindAge'
import { ageGap } from '../health/grindAge'
import { readinessView, ZONE_INFO } from '../health/readiness'
import type { HealthWorkout } from '../health/types'
import type { HealthState } from '../health/useHealth'
import { DEFAULT_DISTANCE_UNIT, DEFAULT_WEEK_START, DEFAULT_WEIGHT_UNIT, formatDistance, type DistanceUnit, type WeekStart, type WeightUnit } from '../lib/units'
import { addDays, greetingForHour, startOfWeek, toLocalDateString, weekSessionCount } from '../lib/dates'
import type { StreakStats } from '../lib/streaks'
import { isRestLog, type Log } from '../types/database'
import type { GrindAgeState } from '../hooks/useGrindAge'
import type { NutritionTargetsState } from '../hooks/useNutritionTargets'
import type { Totals } from '../lib/nutrition'
import { fmtInt, kgToLb } from '../lib/nutritionUi'
import type { LiftHistoryPoint } from '../lib/overload'
import { liftingVolumeByDay, loadSummary } from '../lib/trainingLoad'
import { computeVerdict } from '../lib/verdict'
import { DataCard } from './charts/kit/DataCard'
import { LogCard } from './LogCard'
import { TodayCard } from './TodayCard'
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
  photoUrls,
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

  const dateEyebrow = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })

  // ── Cards ──
  const weekStartDate = startOfWeek(today, weekStart)
  const logged = new Set(logDates)
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekStartDate, i)
    return { on: logged.has(d), today: d === today }
  })
  const left = goal - weekCount

  const cards: { key: string; node: React.ReactNode }[] = []

  cards.push({
    key: 'week',
    node: (
      <TodayCard
        title="This week"
        value={`${weekCount}/${goal}`}
        unit="sessions"
        caption={left <= 0 ? 'Goal hit' : `${left} to go`}
        days={weekDays}
        tone={left <= 0 ? 'good' : undefined}
        ariaLabel={`This week: ${weekCount} of ${goal} sessions. ${left <= 0 ? 'Goal hit' : `${left} to go`}. Open your log`}
        onOpen={onViewAll}
      />
    ),
  })

  cards.push({
    key: 'streak',
    node:
      stats.current > 0 ? (
        <TodayCard
          title="Streak"
          value={stats.current}
          unit={stats.current === 1 ? 'day' : 'days'}
          caption={stats.best > stats.current ? `Best ${stats.best} days` : 'Your best yet'}
          ariaLabel={`Streak: ${stats.current} ${stats.current === 1 ? 'day' : 'days'}. Best ${stats.best}. Open your log`}
          onOpen={onViewAll}
        />
      ) : (
        <TodayCard title="Streak" empty="Log a session to start a streak" onOpen={onLogToday} />
      ),
  })

  if (nutrition.error && !nutrition.targets) {
    cards.push({ key: 'food', node: <TodayCard title="Calories" empty="Could not load targets. Tap to retry" onOpen={() => void nutrition.refreshWeight()} /> })
  } else if (foodError) {
    cards.push({ key: 'food', node: <TodayCard title="Calories" empty="Could not load your food log. Tap to retry" onOpen={() => onRetryFood?.()} /> })
  } else if (nutrition.loading || foodLoading) {
    cards.push({ key: 'food', node: <DataCard.Skeleton /> })
  } else if (!nutrition.targets) {
    cards.push({ key: 'food', node: <TodayCard title="Calories" empty="Set targets to track calories and protein" onOpen={onSetupTargets} /> })
  } else {
    const t = nutrition.targets
    const kcalTarget = t.kcal + nutrition.bonus
    const pLeft = Math.round(t.protein_g - foodTotals.protein_g)
    cards.push({
      key: 'food',
      node: (
        <TodayCard
          title="Calories"
          value={fmtInt(foodTotals.kcal)}
          unit={`of ${fmtInt(kcalTarget)} kcal`}
          caption={`Protein ${fmtInt(foodTotals.protein_g)} of ${fmtInt(t.protein_g)} g`}
          progress={kcalTarget > 0 ? foodTotals.kcal / kcalTarget : 0}
          ariaLabel={`Calories: ${fmtInt(foodTotals.kcal)} of ${fmtInt(kcalTarget)}. Protein ${fmtInt(foodTotals.protein_g)} of ${fmtInt(t.protein_g)} grams, ${pLeft > 0 ? `${pLeft} to go` : 'target reached'}. Open Food`}
          onOpen={onOpenFood}
        />
      ),
    })
  }

  const steps = connected ? health.today?.steps ?? null : null
  if (steps != null) {
    const km = health.today?.distanceKm
    cards.push({
      key: 'steps',
      node: (
        <TodayCard
          title="Steps"
          value={fmtInt(steps)}
          unit={`of ${fmtInt(stepGoal)}`}
          caption={km != null ? formatDistance(km, distanceUnit) : undefined}
          progress={stepGoal > 0 ? steps / stepGoal : 0}
          ariaLabel={`Steps today: ${fmtInt(steps)} of ${fmtInt(stepGoal)}. Open Fitbit details`}
          onOpen={onOpenBody}
        />
      ),
    })
  }

  if (sleepMin != null) {
    cards.push({
      key: 'sleep',
      node: (
        <TodayCard
          title="Sleep"
          value={formatSleep(sleepMin)}
          caption={recovery?.restingHr != null ? `Resting HR ${Math.round(recovery.restingHr)} bpm` : 'Last night'}
          ariaLabel={`Sleep last night: ${formatSleep(sleepMin)}. Open Fitbit details`}
          onOpen={onOpenBody}
        />
      ),
    })
  }

  if (rview?.kind === 'score') {
    cards.push({
      key: 'readiness',
      node: (
        <TodayCard
          title="Readiness"
          value={rview.score}
          unit="/100"
          caption={ZONE_INFO[rview.zone].word}
          tone={rview.zone === 'green' ? 'good' : rview.zone === 'yellow' ? 'warn' : undefined}
          ariaLabel={`Readiness ${rview.score} of 100. ${ZONE_INFO[rview.zone].line}. Open Fitbit details`}
          onOpen={onOpenBody}
        />
      ),
    })
  }

  if (nutrition.latestWeightKg != null) {
    const w = weightUnit === 'lb' ? kgToLb(nutrition.latestWeightKg) : nutrition.latestWeightKg
    cards.push({
      key: 'weight',
      node: (
        <TodayCard
          title="Body weight"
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
      if (grindAge.loading) cards.push({ key: 'age', node: <DataCard.Skeleton /> })
    } else if (ga.status === 'needs_profile') {
      cards.push({ key: 'age', node: <TodayCard title="GRIND Age" empty="Add your birth date and sex" onOpen={onOpenSettings} /> })
    } else if (ga.status === 'ok') {
      const r = ga.result
      cards.push({
        key: 'age',
        node: (
          <TodayCard
            title="GRIND Age"
            value={r.grindAge.toFixed(1)}
            unit="yrs"
            caption={ageGapLabel(r)}
            tone={gapTone(ageGap(r)) === 'accent' ? 'good' : gapTone(ageGap(r)) === 'danger' ? 'warn' : undefined}
            ariaLabel={`GRIND Age ${r.grindAge.toFixed(1)}. ${ageGapLabel(r)}. Open details`}
            onOpen={onOpenGrindAge}
          />
        ),
      })
    }
  }

  return (
    <div className="page home-page today-page">
      <header className="home-greeting">
        <div className="home-greeting-text">
          <div className="t-eyebrow home-date">{dateEyebrow}</div>
          <h1 className="page-title">
            {greetingForHour()}, {firstName}
          </h1>
        </div>
      </header>

      {resume && <ResumeBanner draft={resume.draft} onResume={resume.onResume} onDiscard={resume.onDiscard} />}

      <VerdictPanel verdict={verdict} nextName={nextWorkoutName} onStart={onStartWorkout ?? onLogToday} onRestDay={() => onRestDay()} onViewLog={openTodayLog} />

      <div className="today-grid">
        {cards.map((c) => (
          <div key={c.key} className="today-cell">
            {c.node}
          </div>
        ))}
      </div>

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
            <h2 id="today-recent-title">Recent</h2>
            <button type="button" onClick={onViewAll}>
              View all ›
            </button>
          </div>
          <div className="logs-grid three-col">
            {recent.map((log, i) => (
              <LogCard key={log.id} log={log} photoUrl={photoUrls[log.id]} onOpen={onOpenLog} staggerMs={i * 45} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
