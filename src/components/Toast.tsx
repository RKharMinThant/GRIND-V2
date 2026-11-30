import { useEffect, useState } from 'react'

type Props = {
  message: string | null
  variant?: 'ok' | 'error'
  /** Optional button inside the capsule, e.g. "Share". Keeps the toast up longer. */
  action?: { label: string; onClick: () => void } | null
  onDone: () => void
}

/** Floating capsule that drops in from the top. */
export function Toast({ message, variant = 'ok', action, onDone }: Props) {
  // Keep the last message mounted while the capsule slides back out, so the
  // text doesn't vanish mid-animation.
  const [shown, setShown] = useState(message)
  const [shownAction, setShownAction] = useState(action)
  if (message && message !== shown) setShown(message)
  // The action (and its layout class) stays until the fade-out ends, so nothing reflows mid-fade
  if (message && action !== shownAction) setShownAction(action)

  useEffect(() => {
    if (!message) return
    const t = setTimeout(onDone, action ? 6000 : 2800)
    return () => clearTimeout(t)
  }, [message, action, onDone])

  return (
    <div
      className={`toast ${message ? 'show' : ''} ${variant === 'error' ? 'error' : ''} ${shownAction ? 'toast--action' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span>{message ?? shown}</span>
      {shownAction && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            shownAction.onClick()
            onDone()
          }}
          disabled={!message}
          tabIndex={message ? 0 : -1}
        >
          {shownAction.label}
        </button>
      )}
    </div>
  )
}
