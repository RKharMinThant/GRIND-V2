import { useState } from 'react'
import { useIsDesktop } from '../hooks/useIsDesktop'
import type { Log } from '../types/database'
import { CalendarView } from './CalendarView'
import { LogsList } from './LogsList'

type Props = {
  /** 'list' is the Log segment, 'month' is the Calendar segment */
  view: 'list' | 'month'
  logs: Log[]
  photoUrls: Record<string, string>
  onOpenLog: (id: string) => void
  onCreateForDate: (date: string) => void
}

/** Past sessions: the searchable list, or a month calendar. Lives inside the Train page, which owns the title and segments. */
export function HistoryPage({ view, logs, photoUrls, onOpenLog, onCreateForDate }: Props) {
  const desktop = useIsDesktop()
  const [day, setDay] = useState<string | null>(null)

  // Wide screens show the month and the list together
  if (desktop) {
    return (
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
    )
  }

  return view === 'list' ? (
    <LogsList logs={logs} photoUrls={photoUrls} onOpenLog={onOpenLog} />
  ) : (
    <CalendarView embedded logs={logs} onOpenLog={onOpenLog} onCreateForDate={onCreateForDate} />
  )
}
