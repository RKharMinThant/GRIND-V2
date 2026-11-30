import { useEffect, useState } from 'react'
import { toLocalDateString } from '../lib/dates'

/** Today's local date, kept current: re-read on focus, when the app becomes visible, and at midnight. */
export function useToday(): string {
  const [today, setToday] = useState(() => toLocalDateString())

  useEffect(() => {
    let timer: number | undefined
    const update = () => setToday(toLocalDateString())
    const schedule = () => {
      const now = new Date()
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
      timer = window.setTimeout(() => {
        update()
        schedule()
      }, next.getTime() - now.getTime())
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        update()
        window.clearTimeout(timer)
        schedule()
      }
    }
    schedule()
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return today
}
