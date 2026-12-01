import { useMemo, useState } from 'react'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { friendlyDateShort } from '../lib/dates'
import type { LiftHistoryPoint } from '../lib/overload'
import { bucketKeys, bucketOf, buildE1rmMetric, fillBuckets, liftDayStats, localDateOf, rangeStart, type RangeId } from '../lib/metrics'
import { bestOneRepMax, convertSets, prEvents, type WeightUnit } from '../lib/strength'
import { DEFAULT_WEEK_START, type WeekStart } from '../lib/units'
import type { LiftSet, TrackedLift } from '../types/database'
import { MetricChartPanel, TimeChart } from './charts/kit'
import { DetailBlock, DetailColumns, DetailEmpty, DetailError, DetailPage, StatsCard } from './DetailPage'

type Props = {
  lift: TrackedLift | undefined
  /** Every lift_history row (all lifts); this page filters its own */
  history: LiftHistoryPoint[]
  loading: boolean
  /** Load failure from useMetrics, shown with a retry */
  error?: string | null
  onRetry?: () => void
  range: RangeId
  onRange: (r: RangeId) => void
  today: string
  weekStart?: WeekStart
  weightUnit: WeightUnit
  backLabel: string
  onBack: () => void
  /** Opens the lift editor, where saving records a new session */
  onLogSession: (lift: TrackedLift) => void
  onEdit: (lift: TrackedLift) => void
  /** Share the heaviest set */
  onShare?: (lift: TrackedLift, rows: LiftHistoryPoint[], targetId: string) => void
}

const HISTORY_STEP = 20

/** Up to two decimals, trailing zeros dropped: plates come in 1.25 kg steps */
const num = (n: number) => String(Math.round(n * 100) / 100)

/** "92.5 × 7 · 7 · 5": one weight, then the reps; a new weight starts a new group. */
function formatSessionSets(sets: LiftSet[]): string {
  if (!sets.length) return '—'
  const groups: { weight: number; reps: number[] }[] = []
  for (const s of sets) {
    const last = groups[groups.length - 1]
    if (last && last.weight === s.weight) last.reps.push(s.reps)
    else groups.push({ weight: s.weight, reps: [s.reps] })
  }
  return groups.map((g) => (g.weight > 0 ? `${num(g.weight)} × ${g.reps.join(' · ')}` : g.reps.join(' · '))).join('  ·  ')
}

/** Lift detail: est. 1RM and volume charts, bests, and every session. */
export function LiftPage({ lift, history, loading, error, onRetry, range, onRange, today, weekStart, weightUnit, backLabel, onBack, onLogSession, onEdit, onShare }: Props) {
  const desktop = useIsDesktop()
  const height = desktop ? 360 : 260
  const [shown, setShown] = useState(HISTORY_STEP)

  const rows = useMemo(() => (lift ? history.filter((p) => p.lift_id === lift.id).sort((a, b) => a.recorded_at.localeCompare(b.recorded_at)) : []), [history, lift])
  const days = useMemo(() => liftDayStats(rows, weightUnit), [rows, weightUnit])

  const e1rm = useMemo(
    () => (lift ? buildE1rmMetric(lift, rows, { today, range, weightUnit, weekStart }) : undefined),
    [lift, rows, today, range, weightUnit, weekStart],
  )

  const volume = useMemo(() => {
    const from = rangeStart(range, today, days[0]?.date)
    const ws = weekStart ?? DEFAULT_WEEK_START
    const sums = new Map<string, number>()
    for (const d of days) {
      if (d.date < from || d.date > today || d.volume <= 0) continue
      const k = bucketOf(d.date, 'week', ws)
      sums.set(k, (sums.get(k) ?? 0) + Math.round(d.volume))
    }
    const points = fillBuckets(bucketKeys(from, today, 'week', ws), sums)
    return [{ id: 'volume', label: 'Volume', unit: weightUnit, points }]
  }, [days, range, today, weightUnit, weekStart])

  const stats = useMemo((): [string, string][] => {
    if (!days.length) return []
    const bestE = days.reduce((m, d) => (d.e1rm > m.e1rm ? d : m), days[0])
    const heavy = days.reduce((m, d) => (d.heaviest > m.heaviest || (d.heaviest === m.heaviest && d.heaviestReps > m.heaviestReps) ? d : m), days[0])
    const bestVol = days.reduce((m, d) => (d.volume > m.volume ? d : m), days[0])
    return [
      ['Best est. 1RM', bestE.e1rm > 0 ? `${num(bestE.e1rm)} ${weightUnit}` : '—'],
      ['Heaviest set', heavy.heaviest > 0 ? `${num(heavy.heaviest)} ${weightUnit} × ${heavy.heaviestReps}` : '—'],
      ['Best volume session', `${Math.round(bestVol.volume).toLocaleString('en-US')} ${weightUnit}`],
      ['Sessions', String(days.length)],
      ['First logged', friendlyDateShort(days[0].date) + (days[0].date.slice(0, 4) !== today.slice(0, 4) ? ` ${days[0].date.slice(0, 4)}` : '')],
    ]
  }, [days, weightUnit, today])

  const sessions = useMemo(() => {
    if (!lift) return []
    const prAt = new Set(
      prEvents(lift.exercise_name, rows, weightUnit)
        .filter((e) => e.kind !== 'volume')
        .map((e) => e.recorded_at),
    )
    return [...rows].reverse().map((p) => {
      const sets = convertSets(p.sets_detail, p.unit === 'lb' ? 'lb' : 'kg', weightUnit)
      return { id: p.id, date: localDateOf(p.recorded_at) ?? p.recorded_at.slice(0, 10), sets, e1rm: bestOneRepMax(sets), pr: prAt.has(p.recorded_at) }
    })
  }, [rows, lift, weightUnit])

  if (!lift) {
    return (
      <DetailPage title={loading ? 'Loading' : 'Lift not found'} backLabel={backLabel} onBack={onBack}>
        {error && !loading ? (
          <DetailError message={error} onRetry={onRetry} />
        ) : (
          <p className="dp-note">{loading ? 'Loading this lift.' : 'This lift was removed or is not available.'}</p>
        )}
      </DetailPage>
    )
  }

  const heaviestRow = rows.length
    ? rows.reduce((best, p) => {
        const w = Math.max(0, ...convertSets(p.sets_detail, p.unit === 'lb' ? 'lb' : 'kg', weightUnit).map((s) => s.weight))
        return w > best.w ? { w, p } : best
      }, { w: -1, p: rows[0] }).p
    : null
  const hasVolume = volume[0].points.some((p) => p.value != null)

  return (
    <DetailPage
      title={lift.exercise_name}
      subtitle={`${lift.muscle_group} · ${weightUnit}`}
      backLabel={backLabel}
      onBack={onBack}
    >
      {error && <DetailError message={error} onRetry={onRetry} />}
      {!loading && !error && rows.length === 0 && (
        <DetailEmpty title="No sessions yet" text="Log a session for this lift and its strength trend will appear here." actionLabel="Log session" onAction={() => onLogSession(lift)} />
      )}
      {(loading || error || rows.length > 0) && <DetailColumns
        left={
          <>
            <DetailBlock order={2}>
              {e1rm && <MetricChartPanel metric={e1rm} range={range} onRange={onRange} height={height} showStats={false} />}
            </DetailBlock>
            <DetailBlock order={3}>
              <section className="card dp-volume" aria-label="Weekly volume">
                <div className="mcp-title">Weekly volume</div>
                {hasVolume ? (
                  <TimeChart series={volume} kind="bar" bucket="week" height={desktop ? 200 : 160} title="Weekly volume" tableToggle={false} />
                ) : (
                  <div className="tc-empty tc-empty--panel" style={{ height: 120 }}>
                    No sessions in this range
                  </div>
                )}
              </section>
            </DetailBlock>
            <DetailBlock order={5}>
              <section aria-label="Session history">
                <div className="section-header dp-section-head">
                  <h2>Session history</h2>
                  <span className="section-header-note">{sessions.length} logged</span>
                </div>
                {sessions.length === 0 ? (
                  <p className="dp-note">{loading ? 'Loading sessions.' : 'No sessions yet. Log one to start the history.'}</p>
                ) : (
                  <>
                    <ul className="list-group dp-history">
                      {sessions.slice(0, shown).map((s) => (
                        <li key={s.id} className="list-row dp-hist-row">
                          <span className="dp-hist-date">{friendlyDateShort(s.date)}</span>
                          <span className="dp-hist-sets num">{formatSessionSets(s.sets)}</span>
                          <span className="dp-hist-e1rm num">
                            {s.e1rm > 0 ? num(s.e1rm) : '—'}
                            <span className="unit"> e1RM</span>
                          </span>
                          {s.pr && <span className="dp-pr">PR</span>}
                        </li>
                      ))}
                    </ul>
                    {sessions.length > shown && (
                      <button type="button" className="btn btn-ghost btn-full dp-more" onClick={() => setShown((n) => n + HISTORY_STEP)}>
                        Show more
                      </button>
                    )}
                  </>
                )}
              </section>
            </DetailBlock>
          </>
        }
        right={
          <>
            <DetailBlock order={1} className="dp-actions">
              <button type="button" className="btn btn-primary" onClick={() => onLogSession(lift)}>
                Log session
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => onEdit(lift)}>
                Edit
              </button>
              {onShare && heaviestRow && (
                <button type="button" className="btn btn-ghost" onClick={() => onShare(lift, rows, heaviestRow.id)}>
                  Share best set
                </button>
              )}
            </DetailBlock>
            <DetailBlock order={4}>
              <StatsCard stats={stats} label="All-time stats" />
            </DetailBlock>
          </>
        }
      />}
    </DetailPage>
  )
}
