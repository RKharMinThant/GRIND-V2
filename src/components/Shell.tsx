import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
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
  /** Log workout */
  onNewLog: () => void
  /** Log meal */
  onLogMeal: () => void
  onOpenSettings: () => void
  isAdmin?: boolean
  onAdminPanel?: () => void
  /** Body tab takes Calendar's dock slot (Fitbit-enabled accounts) */
  showBody?: boolean
  /** Design preview only: start with the Log chooser open */
  defaultChooserOpen?: boolean
  children: ReactNode
}

/** Shown centred in the top bar once the page has scrolled under it */
const TAB_TITLES: Record<Tab, string> = {
  home: 'Summary',
  history: 'History',
  progress: 'Progress',
  calendar: 'History',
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

function IconFood() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M6 3v7a2 2 0 0 0 2 2v9M10 3v7M6 7h4M17 3c-2 1-3 3.5-3 6s1 3 3 3v9" />
    </svg>
  )
}

function IconGrindAge() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M4.5 17a8 8 0 1 1 15 0M12 17l3.5-4.5" />
    </svg>
  )
}

function IconAdmin() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  )
}

function IconDumbbell() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11" />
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

type NavItem = { tab: Tab; label: string; icon: ReactNode; active: boolean }

export function Shell({
  tab,
  displayName,
  onTab,
  onNewLog,
  onLogMeal,
  onOpenSettings,
  isAdmin,
  onAdminPanel,
  showBody,
  defaultChooserOpen = false,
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

  // Log chooser: the centre dock button opens a small menu above it
  const [chooserOpen, setChooserOpen] = useState(defaultChooserOpen)
  const logWrapRef = useRef<HTMLDivElement>(null)
  const logBtnRef = useRef<HTMLButtonElement>(null)
  const chooserRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!chooserOpen) return
    const onDown = (e: PointerEvent) => {
      if (!logWrapRef.current?.contains(e.target as Node)) setChooserOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      setChooserOpen(false)
      logBtnRef.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [chooserOpen])

  // Opened from the keyboard or a tap: put focus on the first choice
  useEffect(() => {
    if (chooserOpen && !defaultChooserOpen) chooserRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [chooserOpen, defaultChooserOpen])

  const onChooserKeys = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = [...(chooserRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
    e.preventDefault()
    items[next]?.focus()
  }

  const choose = (fn: () => void) => () => {
    setChooserOpen(false)
    fn()
  }

  const historyActive = tab === 'history' || tab === 'calendar'

  const nav: NavItem[] = [
    { tab: 'home', label: 'Summary', icon: <IconHome />, active: tab === 'home' },
    { tab: 'food', label: 'Food', icon: <IconFood />, active: tab === 'food' },
    { tab: 'history', label: 'History', icon: <IconHistory />, active: historyActive },
    { tab: 'progress', label: 'Progress', icon: <IconProgress />, active: tab === 'progress' },
    ...(showBody ? [{ tab: 'body' as Tab, label: 'Body', icon: <IconBody />, active: tab === 'body' }] : []),
    { tab: 'grind-age', label: 'GRIND Age', icon: <IconGrindAge />, active: tab === 'grind-age' },
  ]

  return (
    <div className="app-shell" data-scrolled={scrolled ? 'true' : 'false'}>
      {/* ≥1024px: the sidebar replaces the top bar and the dock */}
      <aside className="sidebar" aria-label="Sidebar">
        <div className="sidebar-brand logo">
          GRIND<span>.</span>
        </div>

        <div className="sidebar-actions">
          <button type="button" className="sidebar-action sidebar-action--primary" onClick={onNewLog}>
            <IconDumbbell />
            Log workout
          </button>
          <button type="button" className="sidebar-action sidebar-action--tonal" onClick={onLogMeal}>
            <IconFood />
            Log meal
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Sections">
          {nav.map((item) => (
            <button
              key={item.tab}
              type="button"
              className={`sidebar-row ${item.active ? 'active' : ''}`}
              onClick={() => onTab(item.tab)}
              aria-current={item.active ? 'page' : undefined}
            >
              <span className="sidebar-row-icon">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          {isAdmin && (
            <button type="button" className="sidebar-row" onClick={onAdminPanel}>
              <span className="sidebar-row-icon">
                <IconAdmin />
              </span>
              Admin panel
            </button>
          )}
          <button
            type="button"
            className={`sidebar-row sidebar-row--user ${tab === 'settings' ? 'active' : ''}`}
            onClick={onOpenSettings}
            aria-current={tab === 'settings' ? 'page' : undefined}
            aria-label={`Settings, ${displayName || 'you'}`}
          >
            <span className="avatar sidebar-avatar" aria-hidden>
              {initial}
            </span>
            <span className="sidebar-user-name">{displayName || 'Settings'}</span>
            <span className="sidebar-user-hint" aria-hidden>
              Settings
            </span>
          </button>
        </div>
      </aside>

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

      {/* iOS tab bar: Summary · Food · Log · Progress · Calendar|Body */}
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
          <span className="dock-slot-label">Summary</span>
        </button>

        <button
          type="button"
          className={`dock-slot ${tab === 'food' ? 'active' : ''}`}
          onClick={() => onTab('food')}
          aria-current={tab === 'food' ? 'page' : undefined}
        >
          <span className="dock-slot-icon">
            <IconFood />
          </span>
          <span className="dock-slot-label">Food</span>
        </button>

        <div className="dock-log-wrap" ref={logWrapRef}>
          {chooserOpen && (
            <div
              ref={chooserRef}
              className="log-chooser"
              role="menu"
              aria-label="Log"
              onKeyDown={onChooserKeys}
            >
              <button type="button" role="menuitem" className="log-chooser-item" onClick={choose(onNewLog)}>
                <span className="log-chooser-icon">
                  <IconDumbbell />
                </span>
                <span className="log-chooser-text">
                  <span className="log-chooser-title">Log workout</span>
                  <span className="log-chooser-sub">Session or rest day</span>
                </span>
              </button>
              <button type="button" role="menuitem" className="log-chooser-item" onClick={choose(onLogMeal)}>
                <span className="log-chooser-icon">
                  <IconFood />
                </span>
                <span className="log-chooser-text">
                  <span className="log-chooser-title">Log meal</span>
                  <span className="log-chooser-sub">Scan a photo or add by hand</span>
                </span>
              </button>
            </div>
          )}
          <button
            ref={logBtnRef}
            type="button"
            className="dock-log"
            data-open={chooserOpen ? 'true' : 'false'}
            onClick={() => setChooserOpen((o) => !o)}
            title="Log"
            aria-label="Log"
            aria-haspopup="menu"
            aria-expanded={chooserOpen}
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
            className={`dock-slot ${historyActive ? 'active' : ''}`}
            onClick={() => onTab('calendar')}
            aria-current={historyActive ? 'page' : undefined}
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
