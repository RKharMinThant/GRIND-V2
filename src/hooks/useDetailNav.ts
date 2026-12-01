import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Tab } from '../components/Shell'

/** A pushed page that replaces the tab's content until Back */
export type Detail = { kind: 'metric'; id: string } | { kind: 'lift'; liftId: string } | { kind: 'body' } | { kind: 'grind-age' }

type Open = { detail: Detail; tab: Tab }

const MARK = { grindDetail: true }

export type DetailNav = {
  detail: Detail | null
  /** The tab the detail was opened from (its title is the Back label) */
  from: Tab | null
  /** True from closing a detail until the next navigation: the list underneath animates back in */
  returned: boolean
  /**
   * Open a detail page. Pushes a history entry so the system back gesture closes it. `atTab` is the
   * tab the page belongs to (default: the current one); changing tab closes the detail. A deep link
   * passes `push: false`: there is nothing to go back to inside the app, so Back just closes it.
   */
  open: (detail: Detail, atTab?: Tab, opts?: { push?: boolean }) => void
  /** Back button: pops the history entry (which closes it), or just closes when there is none */
  close: () => void
}

/**
 * The in-app detail stack (one level deep): opening pushes a history entry, the browser or iOS
 * back gesture pops it, and changing tab drops it. The list's scroll position is restored on return.
 * `initial` opens a detail without a history entry (dev previews).
 */
export function useDetailNav(tab: Tab, initial?: { detail: Detail; tab: Tab }): DetailNav {
  const [state, setState] = useState<Open | null>(initial ?? null)
  const [returned, setReturned] = useState(false)
  const stateRef = useRef(state)
  stateRef.current = state
  const pushed = useRef(false)
  const ignorePop = useRef(false)
  const savedScroll = useRef(0)
  const wasOpen = useRef(initial != null)
  const returnedRef = useRef(false)
  returnedRef.current = returned

  // The app restores scroll itself (see below); the browser's own restoration fights it on popstate
  useEffect(() => {
    if (!('scrollRestoration' in window.history)) return
    const prev = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    return () => {
      window.history.scrollRestoration = prev
    }
  }, [])

  const open = useCallback(
    (detail: Detail, atTab: Tab = tab, opts?: { push?: boolean }) => {
      if (!stateRef.current) savedScroll.current = window.scrollY
      if (opts?.push === false) {
        // nothing to push
      } else if (pushed.current) window.history.replaceState(MARK, '')
      else {
        window.history.pushState(MARK, '')
        pushed.current = true
      }
      setReturned(false)
      setState({ detail, tab: atTab })
    },
    [tab],
  )

  const close = useCallback(() => {
    if (pushed.current) window.history.back()
    else {
      setReturned(true)
      setState(null)
    }
  }, [])

  // System back / swipe-back / browser Back
  useEffect(() => {
    const onPop = () => {
      if (ignorePop.current) {
        ignorePop.current = false
        return
      }
      if (!stateRef.current) return
      pushed.current = false
      setReturned(true)
      setState(null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Changing tab drops the detail and its history entry
  useEffect(() => {
    if (!state || state.tab === tab) return
    setState(null)
    setReturned(false)
    if (pushed.current) {
      pushed.current = false
      ignorePop.current = true
      window.history.back()
    }
  }, [tab, state])

  // The return animation only plays once
  useEffect(() => {
    if (!returned) return
    const t = window.setTimeout(() => setReturned(false), 500)
    return () => window.clearTimeout(t)
  }, [returned])

  // Scroll: the detail starts at the top; the list returns to where it was
  useLayoutEffect(() => {
    const isOpen = state != null
    if (isOpen && !wasOpen.current) window.scrollTo(0, 0)
    else if (!isOpen && wasOpen.current && returnedRef.current) window.scrollTo(0, savedScroll.current)
    wasOpen.current = isOpen
  }, [state])

  return { detail: state?.detail ?? null, from: state?.tab ?? null, returned, open, close }
}
