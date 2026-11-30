import { useState } from 'react'
import { useIsDesktop } from '../hooks/useIsDesktop'
import type { Log } from '../types/database'
import { CalendarView } from './CalendarView'
import { LogsList } from './LogsList'

type Props = {
  /** 'list' is the history tab, 'month' is the calendar tab */
  view: 'list' | 'month'
  onView: (view: 'list' | 'month') => void
  logs: Log[]
  photoUrls: Record<string, string>
  onOpenLog: (id: string) => void
  onCreateForDate: (date: string) => void
}

/** One page for past sessions: the searchable list, or a month calendar. The segment switches the app's tab. */
export function HistoryPage({ view, onView, logs, photoUrls, onOpenLog, onCreateForDate }: Props) {
  const desktop = useIsDesktop()
  const [day, setDay] = useState<string | null>(null)

  // Wide screens show the month and the list together, so there is no switch
  if (desktop) {
    return (
      <div className="page history-page">
        <div className="page-header">
          <h1 className="page-title">History</h1>
        </div>
        <div className="history-split">
          <aside className="history-cal" aria-label="Month calendar">
            <CalendarView
              embedded
              logs={logs}
              onOpenLog={onOpenLog}
              onCreateForDate={onCreateForDate}
              selectedDate={day}
              onSelectDate={setDay}
            />
          </aside>
          <div className="history-main">
            <LogsList
              logs={logs}
              photoUrls={photoUrls}
              onOpenLog={onOpenLog}
              dateFilter={day}
              onClearDate={() => setDay(null)}
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="page history-page">
      <div className="page-header">
        <h1 className="page-title">History</h1>
      </div>

      <div className="segmented segmented--full history-seg" role="group" aria-label="History view">
        <button type="button" aria-pressed={view === 'list'} onClick={() => onView('list')}>
          List
        </button>
        <button type="button" aria-pressed={view === 'month'} onClick={() => onView('month')}>
          Month
        </button>
      </div>

      {view === 'list' ? (
        <LogsList logs={logs} photoUrls={photoUrls} onOpenLog={onOpenLog} />
      ) : (
        <CalendarView embedded logs={logs} onOpenLog={onOpenLog} onCreateForDate={onCreateForDate} />
      )}
    </div>
  )
}
