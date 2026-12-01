import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useBodySection } from '../health/useBodySection'
import type { HealthState } from '../health/useHealth'
import type { UseMetrics } from '../hooks/useMetrics'
import { useToday } from '../hooks/useToday'
import { friendlyDateShort } from '../lib/dates'
import { METRIC_GROUPS, type Metric, type MetricGroupId, type RangeId } from '../lib/metrics'
import { prEvents, recentPrs, type PrEvent, type PrKind, type WeightUnit } from '../lib/strength'
import { LOAD_STATUS_CHIP, LOAD_STATUS_TEXT, formatVsAverage, liftingVolumeByDay, loadSummary, zoneMinutesByDay, type LoadSummary } from '../lib/trainingLoad'
import type { TrackedLift } from '../types/database'
import { DataCard, RangeControl } from './charts/kit'

type Props = {
  data: UseMetrics
  range: RangeId
  onRange: (r: RangeId) => void
  /** Fitbit is enabled for this account: shows the Health section */
  showHealth: boolean
  health: HealthState
  lifts: TrackedLift[]
  weightUnit: WeightUnit
  onOpenMetric: (metric: Metric) => void
  onOpenLift: (liftId: string) => void
  onAllLifts: () => void
  onOpenFitbit: () => void
  onShareWeek?: () => void
}

/** Consistency is built from logs already in memory, so it never waits */
const WAITS_FOR_DATA: Record<MetricGroupId, boolean> = { strength: true, consistency: false, nutrition: true, body: true, health: true }

/** Trends: one global range, a sticky section bar, and a grid of data cards per section. */
export function TrendsPage({ data, range, onRange, showHealth, health, lifts, weightUnit, onOpenMetric, onOpenLift, onAllLifts, onOpenFitbit, onShareWeek }: Props) {
  const groups = useMemo(() => METRIC_GROUPS.filter((g) => g.id !== 'health' || showHealth), [showHealth])
  const [active, setActive] = useState<MetricGroupId>(groups[0].id)
  const lock = useRef(0)
  const sectionRefs = useRef(new Map<MetricGroupId, HTMLElement>())
  const barRef = useRef<HTMLElement>(null)

  // Highlight the section in view
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const inBand = new Set<MetricGroupId>()
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.section as MetricGroupId
          if (e.isIntersecting) inBand.add(id)
          else inBand.delete(id)
        }
        if (performance.now() < lock.current) return
        const first = groups.find((g) => inBand.has(g.id))
        if (first) setActive(first.id)
      },
      // A band from just under the sticky bars to the middle of the screen
      { rootMargin: '-150px 0px -55% 0px', threshold: 0 },
    )
    for (const g of groups) {
      const el = sectionRefs.current.get(g.id)
      if (el) io.observe(el)
    }
    return () => io.disconnect()
  }, [groups])

  // Keep the active chip visible when the bar scrolls sideways (never moves the page)
  useEffect(() => {
    const bar = barRef.current
    const chip = bar?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!bar || !chip || bar.scrollWidth <= bar.clientWidth) return
    bar.scrollTo({ left: chip.offsetLeft - (bar.clientWidth - chip.offsetWidth) / 2, behavior: 'auto' })
  }, [active, groups])

  function jump(id: MetricGroupId) {
    const el = sectionRefs.current.get(id)
    if (!el) return
    setActive(id)
    lock.current = performance.now() + 700
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }

  const { loading, error } = data
  const brandNew = !loading && !error && data.all.length > 0 && data.all.every((m) => m.value == null) && data.liftHistory.length === 0

  return (
    <div className="page trends-page">
      <div className="page-header">
        <h1 className="page-title">Trends</h1>
      </div>
      <RangeControl value={range} onChange={onRange} className="segmented--full tr-range" />

      <nav ref={barRef} className="tr-chips" aria-label="Trends sections">
        {groups.map((g) => (
          <button key={g.id} type="button" className="tr-chip" aria-current={active === g.id ? 'true' : undefined} onClick={() => jump(g.id)}>
            {g.title}
          </button>
        ))}
      </nav>

      {error && (
        <div className="tr-error" role="alert">
          <span>Could not load everything: {error}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void data.refresh()}>
            Try again
          </button>
        </div>
      )}

      {brandNew && (
        <div className="empty">
          <div className="empty-mark" aria-hidden>
            <svg viewBox="0 0 24 24">
              <path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6" />
            </svg>
          </div>
          <h3>Trends start with your first session</h3>
          <p>Log a workout, a meal or your weight and your charts will build up here.</p>
        </div>
      )}

      {!brandNew && groups.map((g) => {
        const metrics = data.metrics[g.id]
        const pending = loading && WAITS_FOR_DATA[g.id]
        return (
          <section
            key={g.id}
            ref={(el) => {
              if (el) sectionRefs.current.set(g.id, el)
              else sectionRefs.current.delete(g.id)
            }}
            data-section={g.id}
            className="tr-section"
            aria-labelledby={`tr-h-${g.id}`}
          >
            <div className="section-header">
              <h2 id={`tr-h-${g.id}`}>{g.title}</h2>
              {g.id === 'strength' && (
                <button type="button" className="tr-link" onClick={onAllLifts}>
                  All lifts
                </button>
              )}
              {g.id === 'consistency' && onShareWeek && (
                <button type="button" className="tr-link" onClick={onShareWeek}>
                  Share week
                </button>
              )}
            </div>

            {g.id === 'strength' && !pending && metrics.every((m) => !m.id.startsWith('strength.e1rm.')) && (
              <p className="tr-note">No lift history yet. Update a lift in Train, under Lifts, to start your strength trends.</p>
            )}

            <div className="tr-grid">
              {/* Lift cards are not known until lift history arrives, so hold their places */}
              {g.id === 'strength' && pending && !metrics.some((m) => m.id.startsWith('strength.e1rm.')) &&
                Array.from({ length: 4 }, (_, i) => <DataCard.Skeleton key={`e${i}`} />)}
              {metrics.map((m) => (pending && m.value == null ? <DataCard.Skeleton key={m.id} /> : <DataCard key={m.id} metric={m} onOpen={onOpenMetric} />))}
            </div>

            {g.id === 'strength' && <StrengthExtras data={data} lifts={lifts} health={health} weightUnit={weightUnit} onOpenLift={onOpenLift} />}

            {g.id === 'health' && (
              <div className="list-group tr-fitbit">
                <button type="button" className="list-row list-row--nav" onClick={onOpenFitbit}>
                  <span className="tr-fitbit-main">
                    <span className="tr-fitbit-title">Fitbit details</span>
                    <span className="tr-fitbit-sub">Activity, heart, sleep and night vitals by day</span>
                  </span>
                </button>
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

// ── Recent PRs and training load, under the strength cards ────────────────────

function StrengthExtras({ data, lifts, health, weightUnit, onOpenLift }: { data: UseMetrics; lifts: TrackedLift[]; health: HealthState; weightUnit: WeightUnit; onOpenLift: (id: string) => void }) {
  const today = useToday()
  const history = data.liftHistory

  const prs = useMemo(() => {
    const byEvent = new Map<object, TrackedLift>()
    const events = lifts.flatMap((lift) =>
      prEvents(
        lift.exercise_name,
        history.filter((p) => p.lift_id === lift.id),
        lift.unit === 'lb' ? 'lb' : 'kg',
      ).map((event) => {
        byEvent.set(event, lift)
        return event
      }),
    )
    // One row per lift per day: est. 1RM (or heaviest) leads, a same-day volume PR rides along as a tag
    const day = (e: PrEvent) => `${byEvent.get(e)!.id}|${e.recorded_at.slice(0, 10)}`
    const groups = new Map<string, PrEvent[]>()
    for (const e of recentPrs(events, 200)) groups.set(day(e), [...(groups.get(day(e)) ?? []), e])
    const rank: Record<PrKind, number> = { oneRepMax: 0, heaviest: 1, volume: 2 }
    return [...groups.values()]
      .map((g) => {
        const sorted = [...g].sort((a, b) => rank[a.kind] - rank[b.kind])
        const event = sorted[0]
        return { event, lift: byEvent.get(event)!, alsoVolume: event.kind !== 'volume' && sorted.some((e) => e.kind === 'volume') }
      })
      .slice(0, 6)
  }, [history, lifts])

  const lifting = useMemo(() => loadSummary(liftingVolumeByDay(history, weightUnit), today), [history, weightUnit, today])
  const activity = useBodySection(health, 'activity').data
  // The activity section covers 30 days, so the cardio baseline is days 7–29 back
  const cardio = useMemo(() => (health.isConnected && activity ? loadSummary(zoneMinutesByDay(activity), today, 23) : null), [health.isConnected, activity, today])

  return (
    <div className="tr-extras">
      <div className="tr-extra">
        <div className="section-header tr-sub-head">
          <h3>Recent PRs</h3>
        </div>
        {prs.length === 0 ? (
          <p className="tr-note">PRs show up here when you beat a previous best.</p>
        ) : (
          <div className="list-group pr-group">
            {prs.map(({ event, lift, alsoVolume }) => (
              <button type="button" key={`${lift.id}-${event.kind}-${event.recorded_at}`} className="list-row pr-row" onClick={() => onOpenLift(lift.id)}>
                <span className="icon-badge icon-badge--strength" aria-hidden>
                  <TrophyIcon />
                </span>
                <span className="pr-main">
                  <span className="pr-name">{event.liftName}</span>
                  <span className="pr-kind t-footnote">
                    {PR_LABELS[event.kind]}
                    {alsoVolume && ' + volume PR'}
                  </span>
                </span>
                <span className="pr-side">
                  <span className="pr-value num">
                    {formatValue(event.value)}
                    <span className="unit"> {event.unit}</span>
                  </span>
                  <span className="pr-date t-footnote">{shortDate(event.recorded_at)}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="tr-extra">
        <div className="section-header tr-sub-head">
          <h3>Training load</h3>
          <span className="section-header-note">7d vs 4-wk avg</span>
        </div>
        <div className="list-group load-group">
          <LoadRow label="Lifting volume" tone="strength" summary={lifting} unit={weightUnit} />
          {cardio && <LoadRow label="Cardio zone minutes" tone="activity" summary={cardio} unit="min" />}
        </div>
      </div>
    </div>
  )
}

function LoadRow({ label, tone, summary, unit }: { label: string; tone: 'strength' | 'activity'; summary: LoadSummary; unit: string }) {
  const vs = formatVsAverage(summary.ratio)
  const showStatus = summary.status === 'ramping' || summary.status === 'lighter'
  return (
    <div className={`list-row load-row load-row--${tone}`}>
      <span className={`icon-badge icon-badge--${tone}`} aria-hidden>
        {tone === 'strength' ? <DumbbellIcon /> : <PulseIcon />}
      </span>
      <div className="load-main">
        <span className="load-label">{label}</span>
        <span className="load-vs t-footnote">{vs ? `vs 4-wk avg ${vs}` : 'No 4-wk average yet'}</span>
      </div>
      <div className="load-side">
        <span className="load-value num">
          {Math.round(summary.thisWeek).toLocaleString('en-US')}
          <span className="unit"> {unit}</span>
        </span>
        <span className={`chip load-chip load-chip--${summary.status}`} title={LOAD_STATUS_TEXT[summary.status]}>
          {LOAD_STATUS_CHIP[summary.status]}
        </span>
      </div>
      {showStatus && <span className="load-status-text t-footnote">{LOAD_STATUS_TEXT[summary.status]}</span>}
    </div>
  )
}

const icon = (d: string): ReactNode => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
)
const DumbbellIcon = () => icon('M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11')
const PulseIcon = () => icon('M3 12h4l2.5-6 4 12 2.5-6H21')
const TrophyIcon = () => icon('M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H4.5a3 3 0 0 0 3 4M16 6h3.5a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4')

const PR_LABELS: Record<PrKind, string> = { oneRepMax: 'Est. 1RM', heaviest: 'Heaviest', volume: 'Volume' }

function formatValue(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(1)
}

function shortDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : friendlyDateShort(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
}
