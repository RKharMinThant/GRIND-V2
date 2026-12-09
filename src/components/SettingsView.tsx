import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { toLocalDateString } from '../lib/dates'
import { relativeSync } from '../health/logic'
import { useAgentGrants, type AgentGrant } from '../hooks/useAgentGrants'
import { GEMINI_KEY_FORMAT_MESSAGE, looksLikeGeminiKey, useGeminiKey, type GeminiKeyStatus } from '../hooks/useGeminiKey'
import type { PushState } from '../hooks/usePush'
import type { HealthState } from '../health/useHealth'
import { SCAN_MESSAGES } from '../lib/mealScan'
import { buildExportJson, downloadText, exportFilename, logsToCsv } from '../lib/exportData'
import { fetchAllMeals } from '../lib/meals'
import type { NutritionPatch } from '../lib/nutritionUi'
import type { NotificationPrefs } from '../lib/push'
import type { DistanceUnit, WeekStart, WeightUnit } from '../lib/units'
import type { Log, Meal, TrackedLift } from '../types/database'
import { NotificationsCard } from './NotificationsCard'
import { ThemeSegment } from './ThemeControls'
import type { ThemePreference } from '../lib/theme'

export type ProfilePatch = NutritionPatch & {
  display_name?: string
  weekly_goal?: number
  daily_step_goal?: number
  distance_unit?: DistanceUnit
  weight_unit?: WeightUnit
  week_start?: WeekStart
  notification_prefs?: NotificationPrefs
  birth_date?: string | null
  sex?: 'male' | 'female'
}

type Props = {
  email: string
  displayName: string
  weeklyGoal: number
  dailyStepGoal: number
  distanceUnit: DistanceUnit
  weightUnit: WeightUnit
  weekStart: WeekStart
  notificationPrefs: NotificationPrefs
  birthDate: string | null
  sex: 'male' | 'female' | null
  push: PushState
  themePreference: ThemePreference
  onThemeChange: (pref: ThemePreference) => void
  onUpdateProfile: (patch: ProfilePatch) => Promise<void>
  health: HealthState
  logs: Log[]
  lifts: TrackedLift[]
  isAdmin?: boolean
  onAdminPanel?: () => void
  /** Design preview only: skips the grants fetch. Must be a stable reference. */
  agentGrants?: AgentGrant[]
  onSignOut: () => void
  /** Omit when Settings is a tab: no back button */
  onBack?: () => void
  /** Signed-in user, for the meal export. Omitted in the design preview. */
  userId?: string
  /** One line for the Food targets row, e.g. "160 g protein · 2,400 kcal" */
  foodTargetsSummary?: string
  onOpenTargets?: () => void
  /** Scroll to the Meal photo scanning group when opened (from the log meal sheet) */
  focusGemini?: boolean
  /** Design preview only: skips the key status fetch. Must be a stable reference. */
  geminiKeyOverride?: GeminiKeyStatus
}

const APP_VERSION = __APP_VERSION__

const MCP_URL = 'https://grind.andrewmarcello.me/mcp'

function connectedLabel(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000)
  if (days <= 0) return 'Connected today'
  if (days === 1) return 'Connected yesterday'
  if (days < 7) return `Connected ${days} days ago`
  return `Connected ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

/** MCP endpoint + one row per agent the user has authorised. */
function ConnectedAgents({ override }: { override?: AgentGrant[] }) {
  const { grants, status, error, revokingId, refresh, revoke } = useAgentGrants(override)
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(MCP_URL)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      /* clipboard blocked: the URL is selectable in the row */
    }
  }

  return (
    <Group
      title="Connected agents"
      label="Connected agents"
      footer="Connect ChatGPT, Cursor, Claude or any MCP app: add a custom connector with this URL and sign in."
    >
      <div className="list-row">
        <span className="set-mcp-url" title={MCP_URL}>
          {MCP_URL}
        </span>
        <button type="button" className="set-inline-btn" onClick={() => void copyUrl()} aria-label="Copy connector URL">
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {status === 'loading' && (
        <div className="list-row set-skeleton-row" aria-busy="true" aria-label="Loading connected agents">
          <span className="set-skeleton" />
        </div>
      )}
      {status === 'ready' && grants.length === 0 && (
        <div className="list-row">
          <span className="list-row-label set-muted">No agents connected yet</span>
        </div>
      )}
      {status === 'ready' &&
        grants.map((g) => {
          const when = connectedLabel(g.grantedAt)
          return (
            <div className="list-row" key={g.clientId}>
              <span className="set-agent">
                <span className="set-agent-name">{g.name}</span>
                {when && <span className="set-row-note">{when}</span>}
              </span>
              <button
                type="button"
                className="set-inline-btn set-inline-btn--danger"
                disabled={revokingId === g.clientId}
                aria-label={`Disconnect ${g.name}`}
                onClick={() => {
                  if (window.confirm(`Disconnect ${g.name}? It will lose access to your GRIND data.`)) {
                    void revoke(g)
                  }
                }}
              >
                {revokingId === g.clientId ? 'Disconnecting…' : 'Disconnect'}
              </button>
            </div>
          )
        })}
      {(status === 'error' || (status === 'ready' && error)) && (
        <div className="list-row set-row-error" role="alert">
          <span className="list-row-label">{error ?? 'Could not load connected agents'}</span>
          <button type="button" className="set-inline-btn" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      )}
    </Group>
  )
}


function keyUpdatedLabel(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return `Updated ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

/** The user's own Gemini API key for meal photo scans. Write-only: it is never shown again. */
function GeminiKeyGroup({ override, focus }: { override?: GeminiKeyStatus; focus?: boolean }) {
  const { status, loading, error: statusError, save, remove, refresh } = useGeminiKey(override)
  const [draft, setDraft] = useState('')
  const [show, setShow] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const sectionRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (focus) sectionRef.current?.scrollIntoView({ block: 'start' })
  }, [focus])

  const hasKey = Boolean(status?.has_key)
  const editing = !hasKey || replacing

  async function submit() {
    const key = draft.trim()
    if (!key || busy) return
    if (!looksLikeGeminiKey(key)) {
      setResult({ ok: false, message: GEMINI_KEY_FORMAT_MESSAGE })
      return
    }
    setBusy(true)
    setResult(null)
    const outcome = await save(key)
    // The key must not outlive the request in state
    setDraft('')
    setShow(false)
    setBusy(false)
    if (!outcome.saved) {
      setResult({ ok: false, message: outcome.error ?? "Couldn't save the key. Try again." })
      return
    }
    setReplacing(false)
    setResult(
      outcome.error
        ? {
            ok: false,
            message:
              outcome.error === SCAN_MESSAGES.bad_key
                ? 'Key saved, but Gemini rejected it. Check you copied the whole key.'
                : `Key saved, but ${outcome.error.charAt(0).toLowerCase()}${outcome.error.slice(1)}`,
          }
        : { ok: true, message: 'Key saved and working' },
    )
  }

  async function onRemove() {
    if (!window.confirm('Remove your Gemini key? Photo scanning will stop until you add one again.')) return
    setBusy(true)
    setResult(null)
    const err = await remove()
    setBusy(false)
    setReplacing(false)
    if (err) setResult({ ok: false, message: err })
  }

  return (
    <section className="set-group" aria-label="Meal photo scanning" ref={sectionRef} id="meal-photo-scanning">
      <h2 className="set-group-title">Meal photo scanning</h2>
      <p className="set-footer set-gemini-intro">
        Photo scans use your own Google Gemini API key, which is free to create.{' '}
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
          Get a key
        </a>
      </p>
      <div className="list-group">
        {loading && !status ? (
          <div className="list-row set-skeleton-row" aria-busy="true" aria-label="Loading key status">
            <span className="set-skeleton" />
          </div>
        ) : !status ? (
          <div className="list-row set-row-error" role="alert">
            <span className="list-row-label">{statusError ? "Couldn't load your key status" : 'Key status unavailable'}</span>
            <button type="button" className="set-inline-btn" onClick={() => void refresh()}>
              Retry
            </button>
          </div>
        ) : editing ? (
          <>
            <label className="list-row set-field" htmlFor="setGeminiKey">
              <span className="list-row-label">API key</span>
              <input
                id="setGeminiKey"
                className={`set-input${show ? '' : ' set-input--secret'}`}
                type="text"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={120}
                placeholder="Paste your key"
                disabled={busy}
              />
              <button
                type="button"
                className="set-inline-btn"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? 'Hide key' : 'Show key'}
                aria-pressed={show}
              >
                {show ? 'Hide' : 'Show'}
              </button>
            </label>
            <button type="button" className="list-row set-action" onClick={() => void submit()} disabled={busy || !draft.trim()}>
              {busy ? 'Checking…' : 'Save and check key'}
            </button>
            {replacing && (
              <button
                type="button"
                className="list-row set-action"
                disabled={busy}
                onClick={() => {
                  setReplacing(false)
                  setDraft('')
                  setShow(false)
                }}
              >
                Cancel
              </button>
            )}
          </>
        ) : (
          <>
            <div className="list-row">
              <span className="list-row-label">
                Key ending in …{status?.last4 ?? ''}
                {keyUpdatedLabel(status?.updated_at ?? null) && (
                  <span className="set-row-note">{keyUpdatedLabel(status?.updated_at ?? null)}</span>
                )}
              </span>
              <span className="list-row-value">Active</span>
            </div>
            <button type="button" className="list-row set-action" onClick={() => setReplacing(true)} disabled={busy}>
              Replace
            </button>
            <button type="button" className="list-row set-action set-action--danger" onClick={() => void onRemove()} disabled={busy}>
              {busy ? 'Removing…' : 'Remove'}
            </button>
          </>
        )}
      </div>
      {result && (
        <p className={result.ok ? 'set-footer set-ok' : 'set-error'} role={result.ok ? 'status' : 'alert'}>
          {result.message}
        </p>
      )}
      <p className="set-footer">
        On Google&apos;s free tier, Google may use photos you scan to improve its products, and people may review them, so
        don&apos;t include faces or personal details. In the EU, UK or Switzerland you need a paid (billing-enabled) key.
        GRIND stores your key encrypted and never shows it again.
      </p>
    </section>
  )
}

type NavSection = { id: string; label: string }

/** Desktop section list: every group stays in one scrolling column, this scrolls to and tracks them. */
function SettingsNav({ sections, active, onJump }: { sections: NavSection[]; active: string; onJump: (id: string) => void }) {
  return (
    <nav className="set-nav" aria-label="Me sections">
      {sections.map((sec) => (
        <a
          key={sec.id}
          href={`#${sec.id}`}
          className={`set-nav-row${active === sec.id ? ' active' : ''}`}
          aria-current={active === sec.id ? 'true' : undefined}
          onClick={(e) => {
            e.preventDefault()
            onJump(sec.id)
          }}
        >
          {sec.label}
        </a>
      ))}
    </nav>
  )
}

/** iOS group: footnote header above an inset grouped list, optional footnote below. */
function Group({
  title,
  label,
  footer,
  tight,
  children,
}: {
  title?: string
  label: string
  footer?: ReactNode
  /** Followed by its own action button, so the gap below is 16px instead of 32px */
  tight?: boolean
  children: ReactNode
}) {
  return (
    <section
      className={`set-group${tight ? ' set-group--tight' : ''}`}
      aria-label={label}
      id={title ? `set-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : undefined}
    >
      {title && <h2 className="set-group-title">{title}</h2>}
      <div className="list-group">{children}</div>
      {footer && <p className="set-footer">{footer}</p>}
    </section>
  )
}

function Segment<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="list-row">
      <span className="list-row-label">{label}</span>
      <div className="segmented" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            className={value === o.value ? 'active' : ''}
            onClick={() => onChange(o.value)}
            aria-pressed={value === o.value}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Full settings screen, opened from the profile chip. */
export function SettingsView({
  email,
  displayName,
  weeklyGoal,
  dailyStepGoal,
  distanceUnit,
  weightUnit,
  weekStart,
  notificationPrefs,
  birthDate,
  sex,
  push,
  themePreference,
  onThemeChange,
  onUpdateProfile,
  health,
  logs,
  lifts,
  isAdmin,
  onAdminPanel,
  agentGrants,
  onSignOut,
  onBack,
  userId,
  foodTargetsSummary,
  onOpenTargets,
  focusGemini,
  geminiKeyOverride,
}: Props) {
  const [name, setName] = useState(displayName)
  const [goal, setGoal] = useState(String(weeklyGoal))
  const [stepGoal, setStepGoal] = useState(String(dailyStepGoal))
  const [birth, setBirth] = useState(birthDate ?? '')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setName(displayName)
    setGoal(String(weeklyGoal))
    setStepGoal(String(dailyStepGoal))
    setBirth(birthDate ?? '')
  }, [displayName, weeklyGoal, dailyStepGoal, birthDate])

  const dirty =
    name !== displayName ||
    goal !== String(weeklyGoal) ||
    stepGoal !== String(dailyStepGoal) ||
    birth !== (birthDate ?? '')

  function saveProfile() {
    void save({
      display_name: name.trim() || displayName,
      weekly_goal: Math.min(14, Math.max(1, Number(goal) || 4)),
      daily_step_goal: Math.min(100000, Math.max(1000, Math.round((Number(stepGoal) || 10000) / 500) * 500)),
      ...(birth && birth !== (birthDate ?? '') ? { birth_date: birth } : {}),
    })
  }

  async function save(patch: ProfilePatch, quiet = false) {
    setSaving(true)
    setError(null)
    try {
      await onUpdateProfile(patch)
      if (!quiet) {
        setSaved(true)
        setTimeout(() => setSaved(false), 1600)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  const [exporting, setExporting] = useState(false)
  const [exportNote, setExportNote] = useState<string | null>(null)
  async function exportJson() {
    setExporting(true)
    setError(null)
    setExportNote(null)
    try {
      let meals: Meal[] = []
      if (userId) {
        try {
          meals = await fetchAllMeals(userId)
        } catch {
          // Sessions and lifts are still worth exporting
          setExportNote("Your meals couldn't be included this time. The file has your sessions and lifts. Try again to include them.")
        }
      }
      downloadText(exportFilename('json'), buildExportJson(logs, lifts, meals), 'application/json')
    } catch (e) {
      setError(e instanceof Error ? `Could not export: ${e.message}` : 'Could not export your data')
    } finally {
      setExporting(false)
    }
  }

  const connection = health.connection
  const status = connection?.status ?? 'disconnected'

  // Desktop: the section list follows what is rendered (Fitbit, Food targets and the agent
  // groups come and go) and highlights the group nearest the top while scrolling.
  const desktop = useIsDesktop()
  const mainRef = useRef<HTMLDivElement>(null)
  const [sections, setSections] = useState<NavSection[]>([])
  const [activeId, setActiveId] = useState('')
  const sectionKey = sections.map((sec) => sec.id).join('|')

  useEffect(() => {
    const root = mainRef.current
    if (!desktop || !root) return
    function collect() {
      const found = [...root!.querySelectorAll<HTMLElement>('.set-group[id]')].map((el) => ({
        id: el.id,
        label: el.querySelector('.set-group-title')?.textContent?.trim() || el.getAttribute('aria-label') || el.id,
      }))
      setSections((prev) => (prev.map((p) => p.id).join('|') === found.map((f) => f.id).join('|') ? prev : found))
    }
    collect()
    const mo = new MutationObserver(collect)
    mo.observe(root, { childList: true, subtree: true })
    return () => mo.disconnect()
  }, [desktop])

  useEffect(() => {
    if (!desktop || !sectionKey) return
    const ids = sectionKey.split('|')
    let frame = 0
    function update() {
      frame = 0
      let current = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= 140) current = id
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        current = ids[ids.length - 1]
      }
      setActiveId(current)
    }
    function onScroll() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [desktop, sectionKey])

  function jumpTo(id: string) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    setActiveId(id)
  }

  return (
    <div className="page settings-page">
      <div className="set-head">
        {onBack && (
          <button type="button" className="set-back" onClick={onBack} aria-label="Back">
            <svg viewBox="0 0 12 20" aria-hidden>
              <path d="M10 2 2 10l8 8" />
            </svg>
            Back
          </button>
        )}
        <div className="set-title-row">
          <h1 className="page-title">Me</h1>
          <button type="button" className="set-done" disabled={!dirty || saving} onClick={saveProfile}>
            {saving ? 'Saving…' : saved && !dirty ? 'Saved' : 'Done'}
          </button>
        </div>
      </div>

      {desktop && <SettingsNav sections={sections} active={activeId} onJump={jumpTo} />}

      <div
        className="set-main"
        ref={mainRef}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && dirty && !saving && e.target instanceof HTMLInputElement && e.target.closest('.set-group--tight')) {
            e.preventDefault()
            saveProfile()
          }
        }}
      >
        <div className="set-profile">
          <span className="set-avatar" aria-hidden>
            {(name.trim() || email || 'G').charAt(0).toUpperCase()}
          </span>
          <div className="set-profile-text">
            <span className="set-profile-name">{name.trim() || 'Athlete'}</span>
            <span className="set-profile-email">{email}</span>
          </div>
        </div>
        <Group
          title="Profile"
          label="Profile"
          tight
          footer="Used only to work out your GRIND Age."
        >
          <label className="list-row set-field" htmlFor="setName">
            <span className="list-row-label">Name</span>
            <input
              id="setName"
              className="set-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              autoComplete="nickname"
            />
          </label>
          <label className="list-row set-field" htmlFor="setGoal">
            <span className="list-row-label">Weekly goal</span>
            <input
              id="setGoal"
              className="set-input num-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={14}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
            />
          </label>
          <label className="list-row set-field" htmlFor="setSteps">
            <span className="list-row-label">Daily step goal</span>
            <input
              id="setSteps"
              className="set-input num-input"
              type="number"
              inputMode="numeric"
              min={1000}
              max={100000}
              step={500}
              value={stepGoal}
              onChange={(e) => setStepGoal(e.target.value)}
            />
          </label>
          <label className="list-row set-field" htmlFor="setBirth">
            <span className="list-row-label">Birth date</span>
            <input
              id="setBirth"
              className="set-input"
              type="date"
              min="1900-01-01"
              max={toLocalDateString()}
              value={birth}
              onChange={(e) => setBirth(e.target.value)}
            />
          </label>
          <Segment
            label="Sex"
            value={sex ?? ('' as 'male' | 'female' | '')}
            options={[
              { value: 'male' as const, label: 'Male' },
              { value: 'female' as const, label: 'Female' },
            ]}
            onChange={(v) => v && void save({ sex: v }, true)}
          />
        </Group>

        {error && (
          <p className="set-error" role="alert">
            {error}
          </p>
        )}
        {onOpenTargets && (
          <Group
            title="Food targets"
            label="Food targets"
            footer="A starting estimate from your height, weight, goal and activity. Sex and birth date are the ones above."
          >
            <button type="button" className="list-row list-row--nav" onClick={onOpenTargets}>
              <span className="list-row-label">Calories and protein</span>
              <span className="list-row-value">{foodTargetsSummary ?? 'Set up'}</span>
            </button>
          </Group>
        )}

        <GeminiKeyGroup override={geminiKeyOverride} focus={focusGemini} />

        <Group title="Appearance" label="Appearance">
          <div className="list-row set-row-control">
            <ThemeSegment preference={themePreference} onChange={onThemeChange} />
          </div>
        </Group>

        <Group
          title="Units & week"
          label="Units and week"
          footer="New lifts start in your chosen unit; existing lifts keep theirs."
        >
          <Segment
            label="Distance"
            value={distanceUnit}
            options={[
              { value: 'km' as DistanceUnit, label: 'km' },
              { value: 'mi' as DistanceUnit, label: 'miles' },
            ]}
            onChange={(v) => void save({ distance_unit: v }, true)}
          />
          <Segment
            label="Lift weight"
            value={weightUnit}
            options={[
              { value: 'kg' as WeightUnit, label: 'kg' },
              { value: 'lb' as WeightUnit, label: 'lb' },
            ]}
            onChange={(v) => void save({ weight_unit: v }, true)}
          />
          <Segment
            label="Week starts on"
            value={weekStart}
            options={[
              { value: 0 as WeekStart, label: 'Sunday' },
              { value: 1 as WeekStart, label: 'Monday' },
            ]}
            onChange={(v) => void save({ week_start: v }, true)}
          />
        </Group>

        {health.enabled && (
          <Group
            title="Fitbit"
            label="Fitbit"
            footer={
              status === 'connected'
                ? `Source: ${health.source === 'demo' ? 'demo data' : 'Google Health'}.`
                : 'Workouts, sleep, heart rate and steps.'
            }
          >
            <div className="list-row">
              <span className="list-row-label">
                Status
                {status === 'connected' && (
                  <span className="set-row-note">Synced {relativeSync(connection?.lastSyncedAt ?? null)}</span>
                )}
              </span>
              <span className="set-chip" data-status={status}>
                {status === 'connected' ? 'Connected' : status === 'expired' ? 'Expired' : 'Not connected'}
              </span>
            </div>
            {status === 'connected' ? (
              <>
                <button
                  type="button"
                  className="list-row set-action"
                  onClick={() => void health.sync()}
                  disabled={health.loading}
                >
                  {health.loading ? 'Syncing…' : 'Sync now'}
                </button>
                <button type="button" className="list-row set-action set-action--danger" onClick={() => void health.disconnect()}>
                  Disconnect
                </button>
              </>
            ) : (
              <button
                type="button"
                className="list-row set-action"
                onClick={() => void health.connect()}
                disabled={health.connecting || !connection}
              >
                {health.connecting ? 'Connecting…' : status === 'expired' ? 'Reconnect' : 'Connect Fitbit'}
              </button>
            )}
            {health.error && (
              <div className="list-row set-row-error">
                <span className="list-row-label">{health.error}</span>
                <button type="button" className="set-inline-btn" onClick={() => void health.sync()}>
                  Retry
                </button>
              </div>
            )}
          </Group>
        )}

        {/* onChange goes straight to the profile update so a failure surfaces on the switch itself */}
        <NotificationsCard
          push={push}
          prefs={notificationPrefs}
          fitbitConnected={status === 'connected'}
          onChange={(next) => onUpdateProfile({ notification_prefs: next })}
        />

        <ConnectedAgents override={agentGrants} />

        <Group
          title="Data"
          label="Data"
          footer={`${logs.length} session${logs.length === 1 ? '' : 's'} · ${lifts.length} lift${
            lifts.length === 1 ? '' : 's'
          }`}
        >
          <button
            type="button"
            className="list-row set-action"
            onClick={() => void exportJson()}
            disabled={exporting}
          >
            {exporting ? 'Preparing…' : 'Export JSON'}
          </button>
          {exportNote && (
            <div className="list-row set-row-error" role="status">
              <span className="list-row-label">{exportNote}</span>
            </div>
          )}
          <button
            type="button"
            className="list-row set-action"
            onClick={() => downloadText(exportFilename('csv'), logsToCsv(logs), 'text/csv')}
          >
            Sessions as CSV
          </button>
        </Group>

        <Group title="Account" label="Account">
          <div className="list-row">
            <span className="list-row-label">Signed in as</span>
            <span className="list-row-value set-email">{email}</span>
          </div>
          {isAdmin && onAdminPanel && (
            <button type="button" className="list-row list-row--nav" onClick={onAdminPanel}>
              <span className="list-row-label">Admin panel</span>
            </button>
          )}
        </Group>

        <Group label="Sign out">
          <button type="button" className="list-row set-action set-action--center set-action--danger" onClick={onSignOut}>
            Sign out
          </button>
        </Group>

        <p className="set-about t-caption">
          GRIND v{APP_VERSION} · <a href="/">grind marketing site</a>
        </p>
      </div>
    </div>
  )
}
