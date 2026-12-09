import frameSrc from '../assets/iphone-frame-portrait.png'
import type { ResolvedTheme } from '../lib/theme'

/** Screens captured from the real app (/preview fixtures) at 390 x 803, 2x, one per theme. */
export type ScreenId = 'home' | 'session' | 'trends' | 'food' | 'settings'

type Props = {
  screen: ScreenId
  theme: ResolvedTheme
  /** What the screen shows, for screen readers */
  alt: string
  /** The hero phone loads first; the rest wait until they are near */
  priority?: boolean
  className?: string
}

function StatusBar() {
  return (
    <div className="mkt-status" aria-hidden>
      <span className="mkt-status-time">9:41</span>
      <span className="mkt-status-icons">
        <svg viewBox="0 0 18 12" width="17" height="11">
          <rect x="0" y="8" width="3" height="4" rx="1" />
          <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
          <rect x="10" y="3" width="3" height="9" rx="1" />
          <rect x="15" y="0" width="3" height="12" rx="1" />
        </svg>
        <svg viewBox="0 0 16 12" width="15" height="11">
          <path d="M8 2.2c2.3 0 4.4.9 6 2.4l1.2-1.3A10.4 10.4 0 0 0 8 .4 10.4 10.4 0 0 0 .8 3.3L2 4.6a8.6 8.6 0 0 1 6-2.4Z" />
          <path d="M8 5.6c1.4 0 2.7.5 3.6 1.4l1.2-1.3A7 7 0 0 0 8 3.8a7 7 0 0 0-4.8 1.9L4.4 7A5.2 5.2 0 0 1 8 5.6Z" />
          <path d="M8 9.1c.5 0 1 .2 1.3.5L8 11 6.7 9.6c.3-.3.8-.5 1.3-.5Z" />
        </svg>
        <svg viewBox="0 0 27 12" width="25" height="11">
          <rect
            x="0.5"
            y="0.5"
            width="22"
            height="11"
            rx="3.5"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.4"
          />
          <rect x="2" y="2" width="19" height="8" rx="2" />
          <path d="M24.5 4v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2Z" fillOpacity="0.4" />
        </svg>
      </span>
    </div>
  )
}

/**
 * A real app screen inside the iPhone frame (src/assets/iphone-frame-portrait.png, 502 x 1036).
 * The frame is drawn over the screen by .mkt-device::after; the screen's insets are measured
 * from the PNG's transparent hole.
 */
export function PhoneScreen({ screen, theme, alt, priority = false, className = '' }: Props) {
  return (
    <div className={`mkt-device ${className}`.trim()} style={{ ['--frame' as string]: `url(${frameSrc})` }}>
      <div className="mkt-device-screen">
        <StatusBar />
        <img
          className="mkt-device-shot"
          src={`/marketing/${screen}-${theme}.webp`}
          alt={alt}
          width={780}
          height={1606}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          // React 19 passes fetchPriority through to the attribute
          fetchPriority={priority ? 'high' : 'auto'}
          draggable={false}
        />
      </div>
    </div>
  )
}
