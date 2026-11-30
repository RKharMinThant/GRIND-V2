import { useEffect, useId, useRef, useState } from 'react'
import { MoreIcon } from './icons'

export type RowMenuItem = { label: string; onSelect: () => void; danger?: boolean }

/** A "···" button with a small popover of actions. Closes on outside press, Escape and selection. */
export function RowMenu({ label, items, className }: { label: string; items: RowMenuItem[]; className?: string }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Ours: don't let the sheet underneath close as well
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        root.current?.querySelector<HTMLButtonElement>('.rm-btn')?.focus()
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  return (
    <div className={`rm${className ? ` ${className}` : ''}`} ref={root}>
      <button
        type="button"
        className="btn-icon rm-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <MoreIcon />
      </button>
      {open && (
        <div className="rm-pop" role="menu" id={id}>
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={`rm-item${it.danger ? ' rm-item--danger' : ''}`}
              onClick={() => {
                setOpen(false)
                it.onSelect()
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
