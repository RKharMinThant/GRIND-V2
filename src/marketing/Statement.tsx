import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

type Part = { text: string; strong?: boolean }

const clamp = (n: number) => Math.min(1, Math.max(0, n))

/**
 * The page's one scroll moment (tasteskill "word-highlight", ported to React):
 * a statement rests at half ink and turns to ink word by word as it crosses the middle of the
 * screen; the <strong> words turn to the tint. It runs back on the way up.
 * Reduced motion: the whole statement in ink from the start.
 */
export function Statement({ parts, id }: { parts: Part[]; id?: string }) {
  const ref = useRef<HTMLParagraphElement | null>(null)
  const words = useMemo(
    () =>
      parts.flatMap((p, pi) =>
        p.text
          .split(/(\s+)/)
          .filter((w) => w.length > 0)
          .map((w, wi) => ({
            w,
            strong: !!p.strong,
            space: /^\s+$/.test(w),
            key: `${pi}-${wi}`,
          })),
      ),
    [parts],
  )
  const count = words.filter((w) => !w.space).length
  const [lit, setLit] = useState(count)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const node = ref.current
    if (!node) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setLit(count)
      return
    }
    let frame = 0
    const update = () => {
      frame = 0
      const r = node.getBoundingClientRect()
      const vh = window.innerHeight
      const start = vh * 0.85
      const end = vh * 0.45
      const t = clamp((start - r.top) / Math.max(1, start - end + r.height))
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      setLit(atEnd ? count : Math.round(t * count))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [count])

  let n = 0
  const out: ReactNode[] = []
  let strongRun: ReactNode[] = []
  const flush = () => {
    if (strongRun.length) {
      out.push(<strong key={`s-${out.length}`}>{strongRun}</strong>)
      strongRun = []
    }
  }
  for (const w of words) {
    let node: ReactNode
    if (w.space) node = w.w
    else {
      const on = n < lit
      n += 1
      node = (
        <span key={w.key} className={on ? 'mo-w is-on' : 'mo-w'}>
          {w.w}
        </span>
      )
    }
    if (w.strong) strongRun.push(typeof node === 'string' ? <span key={w.key}>{node}</span> : node)
    else {
      flush()
      out.push(typeof node === 'string' ? <span key={w.key}>{node}</span> : node)
    }
  }
  flush()

  return (
    <p
      ref={ref}
      id={id}
      className="mkt-statement-text mo-wh"
      data-moment="word-highlight"
      data-moment-mounted={mounted ? '' : undefined}
    >
      {out}
    </p>
  )
}
