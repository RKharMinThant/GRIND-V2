import { useMemo, useState, type FormEvent } from 'react'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { addDays, friendlyDateShort } from '../lib/dates'
import { loggedDays, type Metric, type RangeId } from '../lib/metrics'
import { toUnit, type WeightUnit } from '../lib/strength'
import { isRestLog, type Log, type Meal } from '../types/database'
import type { WeekStart } from '../lib/units'
import { MetricChartPanel } from './charts/kit'
import { Heatmap } from './Heatmap'
import { DetailBlock, DetailColumns, DetailEmpty, DetailError, DetailPage, StatsCard } from './DetailPage'

type Props = {
  metric: Metric | undefined
  loading: boolean
  /** Load failure from useMetrics, shown with a retry */
  error?: string | null
  onRetry?: () => void
  range: RangeId
  onRange: (r: RangeId) => void
  today: string
  meals: Meal[]
  logs: Log[]
  weightUnit: WeightUnit
  weekStart?: WeekStart
  backLabel: string
  onBack: () => void
  onOpenLog: (id: string) => void
  /** Saves a weigh-in (kg) */
  onLogWeight: (kg: number) => Promise<void>
}

/** Metric detail: the full chart with range control and table, stats, and a list that suits the metric. */
export function MetricPage({ metric, loading, error, onRetry, range, onRange, today, meals, logs, weightUnit, weekStart, backLabel, onBack, onOpenLog, onLogWeight }: Props) {
  const desktop = useIsDesktop()
  const height = desktop ? 360 : 260

  if (!metric) {
    return (
      <DetailPage title={loading ? 'Loading' : 'Not available'} backLabel={backLabel} onBack={onBack}>
        {error && !loading ? (
          <DetailError message={error} onRetry={onRetry} />
        ) : (
          <p className="dp-note">{loading ? 'Loading this metric.' : 'This metric has no data to show right now.'}</p>
        )}
      </DetailPage>
    )
  }

  const stats = metric.stats ?? []
  const isWeight = metric.id === 'body.weight'
  const brandNew = !loading && !error && logs.length === 0 && metric.value == null && meals.length === 0
  const dayField = metric.id === 'nutrition.calories' ? 'kcal' : metric.id === 'nutrition.protein' ? 'protein_g' : null

  return (
    <DetailPage title={metric.title} backLabel={backLabel} onBack={onBack}>
      {error && <DetailError message={error} onRetry={onRetry} />}
      {brandNew && (
        <DetailEmpty title="Nothing to chart yet" text="Log your first session or entry and this page fills in." />
      )}
      {!brandNew && <DetailColumns
        left={
          <>
            <DetailBlock order={1}>
              {metric.id === 'consistency.heatmap' ? (
                <Heatmap logDates={logs.filter((l) => !isRestLog(l.workout)).map((l) => l.log_date)} weekStart={weekStart} />
              ) : (
                <MetricChartPanel metric={metric} range={range} onRange={onRange} height={height} showStats={false} />
              )}
            </DetailBlock>
            {dayField && (
              <DetailBlock order={4}>
                <DayList metric={metric} field={dayField} meals={meals} today={today} />
              </DetailBlock>
            )}
            {metric.id === 'consistency.sessions' && (
              <DetailBlock order={4}>
                <RecentSessions logs={logs} onOpenLog={onOpenLog} />
              </DetailBlock>
            )}
          </>
        }
        right={
          <>
            <DetailBlock order={2}>
              <StatsCard stats={stats} />
            </DetailBlock>
            {isWeight && (
              <DetailBlock order={3}>
                <LogWeight unit={weightUnit} onSave={onLogWeight} />
              </DetailBlock>
            )}
          </>
        }
      />}
    </DetailPage>
  )
}

// ── Last 14 days of calories or protein ───────────────────────────────────────

function DayList({ metric, field, meals, today }: { metric: Metric; field: 'kcal' | 'protein_g'; meals: Meal[]; today: string }) {
  const target = metric.reference?.value ?? null
  const protein = field === 'protein_g'
  const rows = useMemo(() => {
    const byDate = new Map(loggedDays(meals, today).map((d) => [d.date, d.totals[field]]))
    return Array.from({ length: 14 }, (_, i) => {
      const date = addDays(today, -i)
      return { date, value: byDate.get(date) ?? null }
    })
  }, [meals, today, field])

  return (
    <section aria-label={`${metric.title}, last 14 days`}>
      <div className="section-header dp-section-head">
        <h2>Last 14 days</h2>
        <span className="section-header-note">{target != null ? `Target ${Math.round(target).toLocaleString('en-US')} ${metric.unit}` : 'No target set'}</span>
      </div>
      <ul className="list-group dp-days">
        {rows.map((r) => {
          const diff = r.value != null && target != null ? Math.round(r.value - target) : null
          const good = protein && diff != null && diff >= 0
          return (
            <li key={r.date} className="list-row dp-day">
              <span className="dp-day-date">{r.date === today ? 'Today' : friendlyDateShort(r.date)}</span>
              {r.value == null ? (
                <span className="dp-day-none">Not logged</span>
              ) : (
                <>
                  <span className="dp-day-val num">
                    {Math.round(r.value).toLocaleString('en-US')}
                    <span className="unit"> {metric.unit}</span>
                  </span>
                  <span className={`dp-day-diff num${good ? ' is-good' : ''}`}>
                    {diff == null ? '' : diff === 0 ? 'on target' : `${Math.abs(diff).toLocaleString('en-US')} ${diff > 0 ? 'over' : 'under'}`}
                  </span>
                </>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// ── Recent sessions ───────────────────────────────────────────────────────────

function RecentSessions({ logs, onOpenLog }: { logs: Log[]; onOpenLog: (id: string) => void }) {
  const recent = useMemo(
    () =>
      logs
        .filter((l) => !isRestLog(l.workout))
        .sort((a, b) => b.log_date.localeCompare(a.log_date) || b.created_at.localeCompare(a.created_at))
        .slice(0, 8),
    [logs],
  )
  return (
    <section aria-label="Recent sessions">
      <div className="section-header dp-section-head">
        <h2>Recent sessions</h2>
      </div>
      {recent.length === 0 ? (
        <p className="dp-note">Sessions you log show up here.</p>
      ) : (
        <div className="list-group">
          {recent.map((l) => (
            <button key={l.id} type="button" className="list-row list-row--nav dp-session" onClick={() => onOpenLog(l.id)}>
              <span className="dp-session-main">
                <span className="dp-session-name">{l.workout}</span>
                <span className="dp-session-meta">{[friendlyDateShort(l.log_date), l.duration].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

// ── Log weight ────────────────────────────────────────────────────────────────

function LogWeight({ unit, onSave }: { unit: WeightUnit; onSave: (kg: number) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const n = Number(value)
  const valid = Number.isFinite(n) && n >= 20 && n <= 700

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      await onSave(Math.round(toUnit(n, unit, 'kg') * 100) / 100)
      setValue('')
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your weight')
    }
    setBusy(false)
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-primary btn-full" onClick={() => setOpen(true)}>
        Log weight
      </button>
    )
  }
  return (
    <form className="card dp-weight" onSubmit={(e) => void submit(e)}>
      <label className="dp-weight-label" htmlFor="dp-weight-input">
        Weight today ({unit})
      </label>
      <div className="dp-weight-row">
        <input
          id="dp-weight-input"
          className="dp-weight-input"
          type="number"
          inputMode="decimal"
          step="0.1"
          min="20"
          max="700"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={value !== '' && !valid}
        />
        <button type="submit" className="btn btn-primary" disabled={!valid || busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="dp-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
