import { useEffect, useState } from 'react'

/** The width the Food page shows the inline "Add food" panel at (matches food.css). */
const WIDE_FOOD = '(min-width: 1024px)'

export function useIsWideFood(): boolean {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(WIDE_FOOD).matches)
  useEffect(() => {
    const mq = window.matchMedia(WIDE_FOOD)
    const onChange = () => setWide(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return wide
}
