import { useEffect, useState, type ReactNode } from 'react'
import type { ThemePreference } from '../lib/theme'
import { Logo } from './brand/Logo'

export type Tab = 'home' | 'train' | 'food' | 'trends' | 'settings'

type Props = {
  tab: Tab
  /** Unused since Me became a tab; kept so call sites don't change */
  displayName?: string
  /** Appearance now lives in Me → Appearance; these are accepted so call sites don't break. */
  themePreference?: ThemePreference
  resolvedTheme?: 'light' | 'dark'
  onThemeCycle?: () => void
  onTab: (t: Tab) => void
  /** Log workout */
  onNewLog: () => void
  /** Log meal */
  onLogMeal: () => void
  /** Avatar shortcut to the Me tab */
  /** Unused since Me became a tab */
  onOpenSettings?: () => void
  isAdmin?: boolean
  onAdminPanel?: () => void
  children: ReactNode
}

/** Shown centred in the top bar once the page has scrolled under it; also the Back label on detail pages */
export const TAB_TITLES: Record<Tab, string> = {
  home: 'Today',
  train: 'Train',
  food: 'Fuel',
  trends: 'Trends',
  settings: 'Me',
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

function IconProgress() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />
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

function IconPerson() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
    </svg>
  )
}

type NavItem = { tab: Tab; label: string; icon: ReactNode }

const NAV: NavItem[] = [
  { tab: 'home', label: 'Today', icon: <IconHome /> },
  { tab: 'train', label: 'Train', icon: <IconDumbbell /> },
  { tab: 'food', label: 'Fuel', icon: <IconFood /> },
  { tab: 'trends', label: 'Trends', icon: <IconProgress /> },
  { tab: 'settings', label: 'Me', icon: <IconPerson /> },
]

export function Shell({
  tab,
  onTab,
  onNewLog,
  onLogMeal,
  isAdmin,
  onAdminPanel,
  children,
}: Props) {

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
      {/* ≥1024px: the sidebar replaces the top bar and the dock */}
      <aside className="sidebar" aria-label="Sidebar">
        <div className="sidebar-brand">
          <Logo height={26} />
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
          {NAV.map((item) => (
            <button
              key={item.tab}
              type="button"
              className={`sidebar-row ${tab === item.tab ? 'active' : ''}`}
              onClick={() => onTab(item.tab)}
              aria-current={tab === item.tab ? 'page' : undefined}
            >
              <span className="sidebar-row-icon">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        {isAdmin && (
          <div className="sidebar-foot">
            <button type="button" className="sidebar-row" onClick={onAdminPanel}>
              <span className="sidebar-row-icon">
                <IconAdmin />
              </span>
              Admin panel
            </button>
          </div>
        )}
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
        </div>
      </header>

      <main className="app-main">{children}</main>

      {/* Tab bar: Today · Train · Fuel · Trends · Me */}
      <nav className="dock-bar" aria-label="Main">
        {NAV.map((item) => (
          <button
            key={item.tab}
            type="button"
            className={`dock-slot ${tab === item.tab ? 'active' : ''}`}
            onClick={() => onTab(item.tab)}
            aria-current={tab === item.tab ? 'page' : undefined}
          >
            <span className="dock-slot-icon">{item.icon}</span>
            <span className="dock-slot-label">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
