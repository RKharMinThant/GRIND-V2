import { Link } from 'react-router-dom'
import { ThemeIconButton } from '../components/ThemeControls'
import type { ResolvedTheme, ThemePreference } from '../lib/theme'
import { Logo } from '../components/brand/Logo'

type Props = {
  resolved: ResolvedTheme
  preference: ThemePreference
  onThemeCycle: () => void
  primaryLabel: string
}

export const NAV_LINKS = [
  ['#log', 'Log'],
  ['#progress', 'Progress'],
  ['#fuel', 'Fuel'],
  ['#privacy', 'Privacy'],
] as const

export function MarketingNav({ resolved, preference, onThemeCycle, primaryLabel }: Props) {
  return (
    <header className="nav mkt-nav">
      <div className="wrap mkt-wrap mkt-nav-inner">
        <a href="#top" className="mkt-logo" aria-label="GRIND, back to top">
          <Logo height={18} title="" />
        </a>
        <nav className="mkt-nav-links" aria-label="Sections">
          {NAV_LINKS.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
        <div className="mkt-nav-actions">
          <ThemeIconButton resolved={resolved} preference={preference} onCycle={onThemeCycle} />
          <Link to="/app" className="mkt-btn mkt-btn--primary mkt-btn--sm">
            {primaryLabel}
          </Link>
        </div>
      </div>
    </header>
  )
}
