import { useIsDesktop } from '../hooks/useIsDesktop'
import type { Log, TrackedLift } from '../types/database'
import { HistoryPage } from './HistoryPage'
import { LiftBoard } from './LiftBoard'

export type TrainSegment = 'log' | 'calendar' | 'lifts'

type Props = {
  segment: TrainSegment
  onSegment: (s: TrainSegment) => void
  logs: Log[]
  photoUrls: Record<string, string>
  onOpenLog: (id: string) => void
  onCreateForDate: (date: string) => void
  onNewLog: () => void
  byMuscle: { group: string; lifts: TrackedLift[] }[]
  liftsLoading?: boolean
  onOpenAdd: (group?: string) => void
  onOpenLift: (lift: TrackedLift) => void
  /** Open the templates sheet */
  onOpenTemplates?: () => void
}

/** Train: the session log, the month calendar and the lift board behind one segmented control. */
export function TrainPage({
  segment,
  onSegment,
  logs,
  photoUrls,
  onOpenLog,
  onCreateForDate,
  onNewLog,
  byMuscle,
  liftsLoading,
  onOpenAdd,
  onOpenLift,
  onOpenTemplates,
}: Props) {
  const desktop = useIsDesktop()
  // Wide screens show the calendar beside the log, so it has no segment of its own
  const active: TrainSegment = desktop && segment === 'calendar' ? 'log' : segment
  const segments: { id: TrainSegment; label: string }[] = [
    { id: 'log', label: 'Log' },
    ...(desktop ? [] : [{ id: 'calendar' as const, label: 'Calendar' }]),
    { id: 'lifts', label: 'Lifts' },
  ]

  return (
    <div className="page train-page history-page">
      <div className="page-header">
        <h1 className="page-title">Train</h1>
        <button type="button" className="btn btn-primary btn-sm nav-log-btn" onClick={onNewLog}>
          Start workout
        </button>
      </div>

      <div className="segmented segmented--full nav-seg" role="group" aria-label="Train view">
        {segments.map((s) => (
          <button key={s.id} type="button" aria-pressed={active === s.id} onClick={() => onSegment(s.id)}>
            {s.label}
          </button>
        ))}
      </div>

      {active === 'lifts' ? (
        <LiftBoard byMuscle={byMuscle} liftsLoading={liftsLoading} onOpenAdd={onOpenAdd} onOpenLift={onOpenLift} onOpenTemplates={onOpenTemplates} />
      ) : (
        <HistoryPage
          view={active === 'calendar' ? 'month' : 'list'}
          logs={logs}
          photoUrls={photoUrls}
          onOpenLog={onOpenLog}
          onCreateForDate={onCreateForDate}
        />
      )}
    </div>
  )
}
