import { useEffect, useState, type ReactNode } from 'react'
import type { ThemePreference } from '../lib/theme'

export type Tab = 'home' | 'history' | 'progress' | 'calendar' | 'body' | 'settings' | 'grind-age' | 'food'

type Props = {
  tab: Tab
  displayName: string
  /** Appearance now lives in Settings → Appearance; these are accepted so call sites don't break. */
  themePreference?: ThemePreference
  resolvedTheme?: 'light' | 'dark'
  onThemeCycle?: () => void
  onTab: (t: Tab) => void
  onNewLog: () => void
  onOpenSettings: () => void
  isAdmin?: boolean
  onAdminPanel?: () => void
  /** Body tab takes Calendar's dock slot (Fitbit-enabled accounts) */
  showBody?: boolean
  children: ReactNode
}

/** Shown centred in the top bar once the page has scrolled under it */
const TAB_TITLES: Record<Tab, string> = {
  home: 'Summary',
  history: 'History',
  progress: 'Progress',
  calendar: 'Calendar',
  body: 'Body',
  settings: 'Settings',
  'grind-age': 'GRIND Age',
  food: 'Food',
}

/** Scroll distance (px) after which the top bar picks up its material */
const SCROLL_THRESHOLD = 44

function IconHome() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5z" />
    </svg>
  )
}

function IconHistory() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
      <rect x="9" y="3" width="6" height="4" rx="1" />
      <path d="M9 12h6M9 16h4" />
    </svg>
  )
}

function IconProgress() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />
    </svg>
  )
}

function IconBody() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M3 12h4l2-6 4 12 2-6h6" />
    </svg>
  )
}

function IconCalendar() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 11h18" />
    </svg>
  )
}

function IconPlus() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

export function Shell({
  tab,
  displayName,
  onTab,
  onNewLog,
  onOpenSettings,
  isAdmin,
  onAdminPanel,
  showBody,
  children,
}: Props) {
  const initial = (displayName[0] || 'G').toUpperCase()

  // The top bar is clear at the top of the page and gains a material once the
  // page scrolls past it. setState bails out when the value is unchanged, so
  // this does not re-render on every scroll event.
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > SCROLL_THRESHOLD)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [tab])

  return (
    <div className="app-shell" data-scrolled={scrolled ? 'true' : 'false'}>
      <header className="topbar">
        <div className="topbar-title" aria-hidden={!scrolled}>
          {TAB_TITLES[tab]}
        </div>
        <div className="topbar-right">
          {isAdmin && (
            <button
              type="button"
              className="admin-topbar-btn"
              onClick={onAdminPanel}
              title="Admin Panel"
              aria-label="Open admin panel"
            >
              <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </button>
          )}
          <button
            type="button"
            className={`user-chip ${tab === 'settings' ? 'active' : ''}`}
            onClick={onOpenSettings}
            aria-label="Open settings"
            aria-current={tab === 'settings' ? 'page' : undefined}
          >
            <span className="avatar" aria-hidden>
              {initial}
            </span>
          </button>
        </div>
      </header>

      <main className="app-main">{children}</main>

      {/* iOS tab bar: Home · History · Log · Progress · Calendar|Body */}
      <nav className="dock-bar" aria-label="Main">
        <button
          type="button"
          className={`dock-slot ${tab === 'home' ? 'active' : ''}`}
          onClick={() => onTab('home')}
          aria-current={tab === 'home' ? 'page' : undefined}
        >
          <span className="dock-slot-icon">
            <IconHome />
          </span>
          <span className="dock-slot-label">Home</span>
        </button>

        <button
          type="button"
          className={`dock-slot ${tab === 'history' ? 'active' : ''}`}
          onClick={() => onTab('history')}
          aria-current={tab === 'history' ? 'page' : undefined}
        >
          <span className="dock-slot-icon">
            <IconHistory />
          </span>
          <span className="dock-slot-label">History</span>
        </button>

        <div className="dock-log-wrap">
          <button
            type="button"
            className="dock-log"
            onClick={onNewLog}
            title="Log session"
            aria-label="Log session"
          >
            <span className="dock-log-plus" aria-hidden>
              <IconPlus />
            </span>
          </button>
        </div>

        <button
          type="button"
          className={`dock-slot ${tab === 'progress' ? 'active' : ''}`}
          onClick={() => onTab('progress')}
          aria-current={tab === 'progress' ? 'page' : undefined}
        >
          <span className="dock-slot-icon">
            <IconProgress />
          </span>
          <span className="dock-slot-label">Progress</span>
        </button>

        {showBody ? (
          <button
            type="button"
            className={`dock-slot ${tab === 'body' ? 'active' : ''}`}
            onClick={() => onTab('body')}
            aria-current={tab === 'body' ? 'page' : undefined}
          >
            <span className="dock-slot-icon">
              <IconBody />
            </span>
            <span className="dock-slot-label">Body</span>
          </button>
        ) : (
          <button
            type="button"
            className={`dock-slot ${tab === 'calendar' ? 'active' : ''}`}
            onClick={() => onTab('calendar')}
            aria-current={tab === 'calendar' ? 'page' : undefined}
          >
            <span className="dock-slot-icon">
              <IconCalendar />
            </span>
            <span className="dock-slot-label">Calendar</span>
          </button>
        )}
      </nav>
    </div>
  )
}
