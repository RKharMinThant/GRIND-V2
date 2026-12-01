// Dev-only design preview: every screen with demo data, no login and no network.
//   /preview?screen=home|history|progress|calendar|body|settings|settings-gemini|auth|oauth-consent
//           |sheet-log|sheet-lift|sheet-lift-edit|sheet-lift-progress|sheet-detail
//           |grindage|grindage-new|sheet-rest|sheet-calendar   (sheet-grindage = grindage)
//           |instrument   (hero primitives: ArcGauge, Ring, CountUp)
//           |nutrition|nutrition-setup|nutrition-over|nutrition-bonus   (Home food card states)
//           |food|food-empty|food-setup|food-bonus|food-over|food-loading   (Food tab states)
//           |chart-kit   (chart kit gallery: TimeChart, DataCard, MetricChartPanel)
//           |share-gallery|share-sheet (&kind=workout|workout-nophoto|pr|week|age)
//           |sheet-meal-review|sheet-meal-quick|sheet-targets
//           |add-search|add-portion|add-saved|add-scan-denied|food-copy|food-panel   (add food; panel at ≥1024px)
//           history (Train/Log) | calendar (Train/Calendar) | lifts (Train/Lifts)
//           trends (&range=4w|3m|6m|1y|all) | trends-loading   Trends page
//           metric (&id=nutrition.calories|strength.volume|body.weight|consistency.sessions|health.sleep|…)   metric detail page
//           lift (&id=demo-lift-1…8)   lift detail page   (sheet-lift-progress = lift)
//           progress = trends | body = Fitbit details page | grindage|grindage-new = GRIND Age page
//   home (&verdict=done|train-hard|train|go-easy|rest|ramping|streak|new)   Today's call; done = fixtures as they are
//   home&resume=1   Today with the "Resume workout" banner   (&resume=stale for an old unfinished draft)
//   session   live workout mid-session, rest timer running | session-summary   finish screen with 2 PRs
//   quicklog   one-screen log with a template and its lifts open | templates   templates sheet (&edit=1 opens the editor)
//   Wide layouts: open at a window ≥1024px for the sidebar, two-column Food and dialog sheets.
//   &theme=light|dark   (default dark)
// Mounted only when import.meta.env.DEV (see main.tsx), so production builds drop it.

import { useEffect, useMemo, useState } from 'react'
import { AnimatedPage } from '../components/AnimatedPage'
import { AuthScreen } from '../components/AuthScreen'
import { BodyView } from '../components/BodyView'
import { CalendarSheet } from '../components/CalendarSheet'
import { Dashboard } from '../components/Dashboard'
import { FoodPage } from '../components/FoodPage'
import { GrindAgePage } from '../components/GrindAgePage'
import { LiftEditorSheet } from '../components/LiftEditorSheet'
import { LiftPage } from '../components/LiftPage'
import { MetricPage } from '../components/MetricPage'
import { DetailPage } from '../components/DetailPage'
import { LogDetail } from '../components/LogDetail'
import { LogFormSheet } from '../components/LogFormSheet'
import { QuickLogSheet } from '../components/QuickLogSheet'
import { SessionHost } from '../components/session/SessionHost'
import { StartChooserSheet } from '../components/session/StartChooserSheet'
import { TemplatesSheet } from '../components/TemplatesSheet'
import type { SessionDraft } from '../lib/session'
import { LogMealSheet } from '../components/LogMealSheet'
import { OAuthConsent } from '../components/OAuthConsent'
import { TrainPage, type TrainSegment } from '../components/TrainPage'
import { TrendsPage } from '../components/TrendsPage'
import { RestDaySheet } from '../components/RestDaySheet'
import { SettingsView } from '../components/SettingsView'
import { Shell, TAB_TITLES, type Tab } from '../components/Shell'
import { TargetsSheet } from '../components/TargetsSheet'
import { ArcGauge } from '../components/charts/ArcGauge'
import { Ring } from '../components/charts/Ring'
import { CountUp } from '../components/CountUp'
import { createMockProvider } from '../health/mockProvider'
import { useHealth } from '../health/useHealth'
import { useDetailNav, type Detail } from '../hooks/useDetailNav'
import { useToday } from '../hooks/useToday'
import { RANGES, type Metric, type RangeId } from '../lib/metrics'
import type { GrindAgeState } from '../hooks/useGrindAge'
import type { useMeals } from '../hooks/useMeals'
import { addDays, toLocalDateString } from '../lib/dates'
import { daysLeftInWeek } from '../lib/verdict'
import type { LiftHistoryPoint } from '../lib/overload'
import type { HealthState } from '../health/useHealth'
import { weekWindow } from '../lib/foodWeek'
import { dayTotals } from '../lib/nutrition'
import type { ThemePreference } from '../lib/theme'
import type { AgentGrant } from '../hooks/useAgentGrants'
import type { GeminiKeyStatus } from '../hooks/useGeminiKey'
import type { Log, Meal, MealSlot, TrackedLift, WorkoutTemplate } from '../types/database'
import * as fx from './fixtures'
import { demoDraft, demoFoodApi, demoPortionHit } from './foodFixtures'
import { FoodApiContext } from '../hooks/useFoodApi'
import { ChartKitGallery } from './ChartKitGallery'
import { useFixtureMetrics } from './useFixtureMetrics'
import { ShareGallery, ShareSheetPreview } from './ShareGallery'

const SCREENS = [
  'home',
  'history',
  'progress',
  'trends',
  'trends-loading',
  'metric',
  'lift',
  'calendar',
  'lifts',
  'body',
  'settings',
  'settings-gemini',
  'settings-gemini-set',
  'auth',
  'oauth-consent',
  'sheet-log',
  'sheet-lift',
  'sheet-lift-edit',
  'sheet-lift-progress',
  'sheet-detail',
  'grindage',
  'grindage-new',
  'sheet-grindage',
  'sheet-rest',
  'sheet-calendar',
  'instrument',
  'nutrition',
  'nutrition-setup',
  'nutrition-over',
  'nutrition-bonus',
  'food',
  'food-empty',
  'food-setup',
  'food-bonus',
  'food-over',
  'food-loading',
  'sheet-meal-review',
  'sheet-meal-quick',
  'sheet-meal-nokey',
  'sheet-targets',
  'add-search',
  'add-portion',
  'add-saved',
  'add-scan-denied',
  'food-copy',
  'food-panel',
  'share-gallery',
  'chart-kit',
  'share-sheet',
  'session',
  'session-summary',
  'quicklog',
  'templates',
] as const
type Screen = (typeof SCREENS)[number]

const TAB_FOR_SCREEN: Partial<Record<Screen, Tab>> = {
  home: 'home',
  history: 'train',
  calendar: 'train',
  lifts: 'train',
  progress: 'trends',
  trends: 'trends',
  'trends-loading': 'trends',
  metric: 'trends',
  lift: 'trends',
  body: 'trends',
  settings: 'settings',
  'settings-gemini': 'settings',
  'settings-gemini-set': 'settings',
  'sheet-log': 'home',
  session: 'home',
  'session-summary': 'home',
  quicklog: 'home',
  templates: 'train',
  grindage: 'trends',
  'grindage-new': 'trends',
  'sheet-grindage': 'trends',
  'sheet-rest': 'home',
  'sheet-calendar': 'train',
  'sheet-detail': 'train',
  'sheet-lift': 'train',
  'sheet-lift-edit': 'train',
  'sheet-lift-progress': 'train',
  instrument: 'home',
  nutrition: 'home',
  'nutrition-setup': 'home',
  'nutrition-over': 'home',
  'nutrition-bonus': 'home',
  food: 'food',
  'food-empty': 'food',
  'food-setup': 'food',
  'food-bonus': 'food',
  'food-over': 'food',
  'food-loading': 'food',
  'sheet-meal-review': 'food',
  'sheet-meal-quick': 'food',
  'sheet-meal-nokey': 'food',
  'sheet-targets': 'home',
  'add-search': 'food',
  'add-portion': 'food',
  'add-saved': 'food',
  'add-scan-denied': 'food',
  'food-copy': 'food',
  'food-panel': 'food',
}

/** Segment a screen opens on (Train: log | calendar | lifts) */
const TRAIN_SEGMENT_FOR_SCREEN: Partial<Record<Screen, TrainSegment>> = {
  calendar: 'calendar',
  'sheet-calendar': 'calendar',
  lifts: 'lifts',
  'sheet-lift': 'lifts',
  'sheet-lift-edit': 'lifts',
  'sheet-lift-progress': 'lifts',
  templates: 'lifts',
}
/** Stable references: the key status hooks refetch when these change. */
const GEMINI_NONE: GeminiKeyStatus = { has_key: false, last4: null, updated_at: null }
const GEMINI_SET: GeminiKeyStatus = { has_key: true, last4: 'a3Fz', updated_at: new Date(Date.now() - 3 * 86_400_000).toISOString() }

/** Stable reference: SettingsView re-runs its grants load when this changes. */
const DEMO_GRANTS: AgentGrant[] = [
  { clientId: 'demo-chatgpt', name: 'ChatGPT', grantedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() },
  { clientId: 'demo-cursor', name: 'Cursor', grantedAt: new Date(Date.now() - 20 * 86_400_000).toISOString() },
]

const noop = () => {}
const NO_MEALS: Meal[] = []
const asyncNoop = async () => {}

const VERDICTS = ['done', 'train-hard', 'train', 'go-easy', 'rest', 'ramping', 'streak', 'new'] as const
type VerdictVariant = (typeof VERDICTS)[number]

/** Logs for a Today verdict variant, built from the fixtures so the other cards keep their data. */
function logsForVariant(variant: VerdictVariant): Log[] {
  const today = toLocalDateString()
  const without = (...back: number[]) => {
    const drop = new Set(back.map((n) => addDays(today, -n)))
    return fx.logs.filter((l) => !drop.has(l.log_date))
  }
  switch (variant) {
    case 'done':
      return fx.logs
    case 'new':
      return []
    case 'train-hard':
      return without(0, 1)
    case 'streak': {
      // Three training days in a row ending yesterday, nothing today
      const older = fx.logs.filter((l) => l.log_date < addDays(today, -3))
      const lastThree = [1, 2, 3].map((n) => {
        const date = addDays(today, -n)
        const base = fx.logs.find((l) => l.log_date === addDays(today, -(n === 3 ? 2 : n)))!
        return { ...base, id: `demo-streak-${n}`, log_date: date }
      })
      return [...lastThree, ...older]
    }
    default:
      return without(0)
  }
}

/** A heavy week against a lighter month: load ratio about 2x. */
function rampedHistory(): LiftHistoryPoint[] {
  const today = toLocalDateString()
  const pt = (back: number, weight: number): LiftHistoryPoint => ({
    id: `ramp-${back}`,
    lift_id: fx.lifts[0].id,
    sets_detail: [{ reps: 10, weight }, { reps: 10, weight }, { reps: 10, weight }],
    unit: 'kg',
    volume: weight * 30,
    recorded_at: new Date(`${addDays(today, -back)}T12:00:00`).toISOString(),
  })
  return [...[9, 12, 16, 19, 23, 26, 30].map((b) => pt(b, 50)), ...[0, 2, 4].map((b) => pt(b, 120))]
}

function readParams(): { screen: Screen; theme: 'light' | 'dark'; id: string | null; range: RangeId; verdict: VerdictVariant; resume: '' | '1' | 'stale'; edit: boolean } {
  const q = new URLSearchParams(window.location.search)
  const s = q.get('screen') as Screen | null
  const r = q.get('range')
  return {
    screen: s && (SCREENS as readonly string[]).includes(s) ? s : 'home',
    theme: q.get('theme') === 'light' ? 'light' : 'dark',
    id: q.get('id'),
    range: RANGES.some((x) => x.id === r) ? (r as RangeId) : '3m',
    verdict: (VERDICTS as readonly string[]).includes(q.get('verdict') ?? '') ? (q.get('verdict') as VerdictVariant) : 'done',
    resume: q.get('resume') === 'stale' ? 'stale' : q.get('resume') === '1' ? '1' : '',
    edit: q.get('edit') === '1',
  }
}

/** The detail page a screen opens on, if any */
function initialDetail(screen: Screen, id: string | null): Detail | null {
  switch (screen) {
    case 'body':
      return { kind: 'body' }
    case 'grindage':
    case 'grindage-new':
    case 'sheet-grindage':
      return { kind: 'grind-age' }
    case 'metric':
      return { kind: 'metric', id: id ?? 'nutrition.calories' }
    case 'lift':
    case 'sheet-lift-progress':
      return { kind: 'lift', liftId: id ?? fx.lifts[0].id }
    default:
      return null
  }
}

// Hero primitives on .instrument cards, for eyeballing in both themes
function InstrumentPreview() {
  return (
    <div style={{ display: 'grid', gap: 16, padding: 16, maxWidth: 420, margin: '0 auto' }}>
      <section className="card instrument" data-tone="danger">
        <p className="t-eyebrow t-tone">GRIND Age</p>
        <ArcGauge
          value={31.6}
          min={24}
          max={36}
          fillFrom={30}
          marker={{ value: 30, label: 'Real age' }}
          bands={[
            { from: 24, to: 30, tone: 'accent' },
            { from: 30, to: 36, tone: 'danger' },
          ]}
          endLabels={['Younger', 'Older']}
          tone="danger"
          label="31.6"
          sublabel="1.6 yrs older"
          eyebrow="Your age"
          countUp
          decimals={1}
          ariaLabel="GRIND Age 31.6, 1.6 years older than your real age of 30"
        />
      </section>

      <section className="card instrument">
        <p className="t-eyebrow t-tone">Pace of ageing</p>
        <ArcGauge
          sweep={180}
          value={0.8}
          min={-1}
          max={3}
          marker={{ value: 1, label: 'Calendar' }}
          tone="accent"
          label="0.8x"
          sublabel="Slower than the calendar"
          ariaLabel="Ageing at 0.8 times the calendar rate"
        />
      </section>

      <section className="card instrument" data-tone="heart">
        <p className="t-eyebrow t-tone">Recovery</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 24, marginTop: 12 }}>
          <Ring progress={0.78} size={140} tone="heart" display label="78" sublabel="%" ariaLabel="Recovery 78 percent" />
          <Ring progress={1.2} size={100} display label="12,450" sublabel="steps" ariaLabel="12,450 steps" />
        </div>
      </section>

      <section className="card instrument" data-tone="sleep">
        <p className="t-eyebrow t-tone" style={{ marginBottom: 8 }}>Sleep</p>
        <CountUp className="t-display t-display--xl" value={7.6} decimals={1} />
        <div className="t-display t-display--l">
          <CountUp value={12450} />
        </div>
        <div className="t-display t-display--m">
          <CountUp value={92} />
        </div>
      </section>
    </div>
  )
}

const TAB_ORDER: Record<Tab, number> = { home: 0, train: 1, food: 2, trends: 3, settings: 4 }

export default function DesignPreview() {
  const initial = useMemo(readParams, [])
  const { screen } = initial
  const [theme, setTheme] = useState<'light' | 'dark'>(initial.theme)
  const [tab, setTab] = useState<Tab>(TAB_FOR_SCREEN[screen] ?? 'home')
  const [trainSegment, setTrainSegment] = useState<TrainSegment>(TRAIN_SEGMENT_FOR_SCREEN[screen] ?? 'log')
  const [range, setRange] = useState<RangeId>(initial.range)

  // Sheet state seeded from the screen
  const [logOpen, setLogOpen] = useState(screen === 'sheet-log')
  /** The five-step form is only used to edit a log now */
  const [editLog, setEditLog] = useState<Log | null>(screen === 'sheet-log' ? fx.sampleLog : null)
  const [quickOpen, setQuickOpen] = useState(screen === 'quicklog')
  const [chooserOpen, setChooserOpen] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(screen === 'templates')
  const [tplList, setTplList] = useState<WorkoutTemplate[]>(fx.templates)
  const [draft, setDraft] = useState<SessionDraft | null>(() => {
    if (screen === 'session') return fx.previewSession()
    if (screen === 'session-summary') return fx.previewSummary()
    if (initial.resume === 'stale') {
      const d = fx.previewSession()
      const old = Date.now() - 26 * 3_600_000
      return { ...d, startedAt: old - 40 * 60_000, updatedAt: old, date: toLocalDateString(new Date(old)), rest: null }
    }
    return initial.resume === '1' ? fx.previewSession() : null
  })
  const [sessionOpen, setSessionOpen] = useState(screen === 'session' || screen === 'session-summary')
  const [liftSheet, setLiftSheet] = useState<'add' | 'edit' | null>(
    screen === 'sheet-lift' ? 'add' : screen === 'sheet-lift-edit' ? 'edit' : null,
  )
  const [editLift, setEditLift] = useState<TrackedLift | null>(screen === 'sheet-lift-edit' ? fx.lifts[0] : null)
  const [detail, setDetail] = useState<Log | null>(screen === 'sheet-detail' ? fx.sampleLog : null)
  const [restOpen, setRestOpen] = useState(screen === 'sheet-rest')
  const [calendarOpen, setCalendarOpen] = useState(screen === 'sheet-calendar')
  const [mealOpen, setMealOpen] = useState(
    screen === 'sheet-meal-review' ||
      screen === 'sheet-meal-quick' ||
      screen === 'sheet-meal-nokey' ||
      screen === 'add-search' ||
      screen === 'add-portion' ||
      screen === 'add-saved' ||
      screen === 'add-scan-denied',
  )
  const [targetsOpen, setTargetsOpen] = useState(screen === 'sheet-targets')
  const [foodDate, setFoodDate] = useState(toLocalDateString())
  const [mealSlot, setMealSlot] = useState<MealSlot | undefined>()

  const nutrition =
    screen === 'nutrition-setup' || screen === 'food-setup'
      ? fx.nutritionSetup
      : screen === 'nutrition-bonus' || screen === 'food-bonus'
        ? fx.nutritionBonus
        : screen === 'food-loading'
          ? { ...fx.nutritionNormal, loading: true }
          : fx.nutritionNormal
  const overScreen = screen === 'nutrition-over' || screen === 'food-over'
  const foodRange = weekWindow(toLocalDateString(), foodDate)
  const foodList = useMemo(
    () =>
      screen === 'food-empty'
        ? NO_MEALS
        : screen === 'food-copy'
          ? fx.foodPastMeals.filter((m) => m.eaten_on >= foodRange.from && m.eaten_on <= foodRange.to)
          : (overScreen ? fx.foodWeekMealsOver : fx.foodWeekMeals).filter((m) => m.eaten_on >= foodRange.from && m.eaten_on <= foodRange.to),
    [screen, overScreen, foodRange.from, foodRange.to],
  )
  const foodTotals = screen === 'nutrition-setup' ? dayTotals([]) : screen === 'nutrition-over' ? fx.foodTotalsOver : fx.foodTotalsNormal
  const foodApi = useMemo(() => demoFoodApi({ cameraDenied: screen === 'add-scan-denied' }), [screen])
  const mealsApi: Pick<
    ReturnType<typeof useMeals>,
    'meals' | 'loading' | 'error' | 'refresh' | 'updateItem' | 'deleteItem' | 'deleteMeal' | 'getMealPhotoUrl'
  > = useMemo(
    () => ({
      meals: foodList,
      loading: screen === 'food-loading',
      error: null,
      refresh: asyncNoop,
      updateItem: async () => fx.foodMeals[0].items[0],
      deleteItem: asyncNoop,
      deleteMeal: asyncNoop,
      getMealPhotoUrl: async () => fx.mealPhotoPlaceholder,
    }),
    [foodList, screen],
  )

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.style.colorScheme = theme
  }, [theme])

  // Demo provider with an in-memory store, forced connected. connectDelayMs 0 makes
  // connect() write synchronously, so the first health check already sees "connected".
  const [provider] = useState(() => {
    const store = new Map<string, string>()
    const storage = {
      get length() {
        return store.size
      },
      clear: () => store.clear(),
      getItem: (k: string) => store.get(k) ?? null,
      key: (i: number) => [...store.keys()][i] ?? null,
      removeItem: (k: string) => void store.delete(k),
      setItem: (k: string, v: string) => void store.set(k, v),
    } satisfies Storage
    const p = createMockProvider({ getLogs: () => fx.logs, storage, search: '', connectDelayMs: 0 })
    void p.connect()
    return p
  })
  const health = useHealth(true, fx.logs, false, fx.PREVIEW_USER_ID, { provider })
  const verdictVariant = initial.verdict
  const homeLogs = useMemo(() => logsForVariant(verdictVariant), [verdictVariant])
  const rampHistory = useMemo(rampedHistory, [])
  // Recovery overrides so each verdict kind can be reached whatever the demo tracker says
  const homeHealth: HealthState = useMemo(() => {
    const score = verdictVariant === 'rest' ? 18 : verdictVariant === 'go-easy' ? 32 : 74
    if (!health.readiness) return health
    return {
      ...health,
      readiness: { ...health.readiness, score, zone: score < 34 ? 'red' : score < 67 ? 'yellow' : 'green', status: 'ok' },
    }
  }, [health, verdictVariant])
  // Weekly goal that leaves room in the week, so 'train' is not overruled by the goal rule
  const homeGoal = useMemo(() => {
    if (verdictVariant !== 'train') return fx.profile.weeklyGoal
    const sessions = new Set(homeLogs.map((l) => l.log_date))
    let n = 0
    const start = addDays(toLocalDateString(), -((new Date().getDay() - fx.profile.weekStart + 7) % 7))
    for (let i = 0; i < 7; i++) if (sessions.has(addDays(start, i))) n += 1
    return n + Math.max(1, daysLeftInWeek(toLocalDateString(), fx.profile.weekStart) - 1)
  }, [verdictVariant, homeLogs])
  const startDetail = initialDetail(screen, initial.id)
  const nav = useDetailNav(tab, startDetail ? { detail: startDetail, tab } : undefined)
  const metrics = useFixtureMetrics(range, health, screen === 'trends-loading')
  const today = useToday()

  // Lets a screenshot script wait until demo health data has landed
  useEffect(() => {
    const root = document.documentElement
    if (health.isConnected && health.lastSyncAt > 0 && !health.loading) root.dataset.previewReady = 'true'
    return () => {
      delete root.dataset.previewReady
    }
  }, [health.isConnected, health.lastSyncAt, health.loading])

  const grindAge: GrindAgeState = useMemo(
    () => ({
      data: screen === 'grindage-new' ? fx.grindAgeNewData : fx.grindAgeData,
      loading: false,
      error: null,
      refresh: async () => true,
    }),
    [screen],
  )

  const themePreference: ThemePreference = theme
  const cycleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  const openSettings = () => setTab('settings')

  function openMetric(metric: Metric) {
    if (metric.id.startsWith('strength.e1rm.')) nav.open({ kind: 'lift', liftId: metric.id.slice('strength.e1rm.'.length) })
    else if (metric.id === 'health.grind-age') nav.open({ kind: 'grind-age' })
    else nav.open({ kind: 'metric', id: metric.id })
  }

  function renderDetail(d: Detail) {
    const backLabel = TAB_TITLES[nav.from ?? tab]
    switch (d.kind) {
      case 'metric':
        return (
          <MetricPage
            metric={metrics.byId(d.id)}
            loading={false}
            range={range}
            onRange={setRange}
            today={today}
            meals={metrics.meals}
            logs={fx.logs}
            weightUnit={fx.profile.weightUnit}
            backLabel={backLabel}
            onBack={nav.close}
            onOpenLog={(id) => setDetail(fx.logs.find((l) => l.id === id) ?? null)}
            onLogWeight={asyncNoop}
          />
        )
      case 'lift':
        return (
          <LiftPage
            lift={fx.lifts.find((l) => l.id === d.liftId)}
            history={metrics.liftHistory}
            loading={false}
            range={range}
            onRange={setRange}
            today={today}
            weekStart={fx.profile.weekStart}
            weightUnit={fx.profile.weightUnit}
            backLabel={backLabel}
            onBack={nav.close}
            onLogSession={(l) => {
              setEditLift(l)
              setLiftSheet('edit')
            }}
            onEdit={(l) => {
              setEditLift(l)
              setLiftSheet('edit')
            }}
          />
        )
      case 'body':
        return (
          <DetailPage title="Fitbit details" backLabel={backLabel} onBack={nav.close}>
            <BodyView health={health} stepGoal={fx.profile.dailyStepGoal} distanceUnit={fx.profile.distanceUnit} />
          </DetailPage>
        )
      case 'grind-age':
        return (
          <DetailPage title="GRIND Age" backLabel={backLabel} onBack={nav.close}>
            <GrindAgePage grindAge={grindAge} connected onOpenSettings={openSettings} />
          </DetailPage>
        )
    }
  }

  if (screen === 'instrument') return <InstrumentPreview />
  if (screen === 'share-gallery') return <ShareGallery />
  if (screen === 'chart-kit') return <ChartKitGallery />
  if (screen === 'share-sheet') return <ShareSheetPreview />

  if (screen === 'oauth-consent') {
    return (
      <OAuthConsent
        email={fx.profile.email}
        details={{
          clientName: 'ChatGPT',
          redirectUri: 'https://chatgpt.com/connector/oauth/abc123',
        }}
        onApprove={asyncNoop}
        onDeny={asyncNoop}
        onSignOut={noop}
      />
    )
  }

  if (screen === 'auth') {
    return (
      <AuthScreen
        onSignIn={asyncNoop}
        onSignUp={async (email) => ({ needsEmailConfirmation: false, email })}
        onResendConfirmation={asyncNoop}
        authError={null}
        clearError={noop}
        themePreference={themePreference}
        resolvedTheme={theme}
        onThemeCycle={cycleTheme}
      />
    )
  }

  return (
    <FoodApiContext.Provider value={foodApi}>
      <Shell
        tab={tab}
        displayName={fx.profile.displayName}
        themePreference={themePreference}
        resolvedTheme={theme}
        onThemeCycle={cycleTheme}
        onTab={setTab}
        onNewLog={() => setChooserOpen(true)}
        onLogMeal={() => {
          setMealSlot(undefined)
          setMealOpen(true)
        }}
        onOpenSettings={openSettings}
      >
        <div hidden={nav.detail != null} className={nav.returned ? 'detail-return' : undefined}>
        <AnimatedPage pageKey={tab} tabIndex={TAB_ORDER[tab]}>
          {tab === 'home' && (
            <Dashboard
              logs={homeLogs}
              stats={fx.stats}
              photoUrls={fx.photoUrls}
              displayName={fx.profile.displayName}
              weeklyGoal={homeGoal}
              onOpenLog={(id) => setDetail(fx.logs.find((l) => l.id === id) ?? null)}
              onLogToday={() => setChooserOpen(true)}
              onStartWorkout={() => {
                setDraft((d) => d ?? fx.previewSession())
                setSessionOpen(true)
              }}
              resume={
                draft && !sessionOpen
                  ? { draft, onResume: () => setSessionOpen(true), onDiscard: () => setDraft(null) }
                  : null
              }
              onViewAll={() => {
                setTrainSegment('log')
                setTab('train')
              }}
              onRestDay={asyncNoop}
              health={homeHealth}
              onLogWorkout={() => setQuickOpen(true)}
              weekStart={fx.profile.weekStart}
              distanceUnit={fx.profile.distanceUnit}
              stepGoal={fx.profile.dailyStepGoal}
              onOpenBody={() => nav.open({ kind: 'body' })}
              grindAge={grindAge}
              onOpenGrindAge={() => nav.open({ kind: 'grind-age' })}
              onOpenSettings={openSettings}
              nutrition={nutrition}
              foodTotals={foodTotals}
              onOpenFood={() => setTab('food')}
              onSetupTargets={() => setTargetsOpen(true)}
              weightUnit={fx.profile.weightUnit}
              onOpenWeight={() => nav.open({ kind: 'metric', id: 'body.weight' })}
              liftHistory={verdictVariant === 'ramping' ? rampHistory : fx.liftHistory}
            />
          )}
          {tab === 'food' && (
            <FoodPage
              date={foodDate}
              onDateChange={setFoodDate}
              range={foodRange}
              meals={mealsApi}
              nutrition={nutrition}
              onSaveMeal={asyncNoop}
              panelInit={screen === 'food-panel' ? { initialQuery: 'banana', initialDraft: demoDraft } : undefined}
              onLogMeal={(slot) => {
                setMealSlot(slot)
                setMealOpen(true)
              }}
              onOpenTargets={() => setTargetsOpen(true)}
              onNotify={noop}
            />
          )}
          {tab === 'train' && (
            <TrainPage
              segment={trainSegment}
              onSegment={setTrainSegment}
              logs={fx.logs}
              photoUrls={fx.photoUrls}
              onOpenLog={(id) => setDetail(fx.logs.find((l) => l.id === id) ?? null)}
              onCreateForDate={() => setQuickOpen(true)}
              onNewLog={() => setChooserOpen(true)}
              onOpenTemplates={() => setTemplatesOpen(true)}
              byMuscle={fx.byMuscle}
              liftsLoading={false}
              onOpenAdd={() => setLiftSheet('add')}
              onOpenLift={(lift) => nav.open({ kind: 'lift', liftId: lift.id })}
            />
          )}
          {tab === 'trends' && (
            <TrendsPage
              data={metrics}
              range={range}
              onRange={setRange}
              showHealth
              health={health}
              lifts={fx.lifts}
              weightUnit={fx.profile.weightUnit}
              onOpenMetric={openMetric}
              onOpenLift={(liftId) => nav.open({ kind: 'lift', liftId })}
              onAllLifts={() => {
                setTrainSegment('lifts')
                setTab('train')
              }}
              onOpenFitbit={() => nav.open({ kind: 'body' })}
              onShareWeek={noop}
            />
          )}
          {tab === 'settings' && (
            <SettingsView
              email={fx.profile.email}
              displayName={fx.profile.displayName}
              weeklyGoal={fx.profile.weeklyGoal}
              dailyStepGoal={fx.profile.dailyStepGoal}
              distanceUnit={fx.profile.distanceUnit}
              weightUnit={fx.profile.weightUnit}
              weekStart={fx.profile.weekStart}
              notificationPrefs={fx.profile.notificationPrefs}
              birthDate={fx.profile.birthDate}
              sex={fx.profile.sex}
              push={fx.pushState}
              themePreference={themePreference}
              onThemeChange={(pref) => {
                if (pref === 'light' || pref === 'dark') setTheme(pref)
              }}
              onUpdateProfile={asyncNoop}
              health={health}
              logs={fx.logs}
              lifts={fx.lifts}
              agentGrants={DEMO_GRANTS}
              geminiKeyOverride={screen === 'settings-gemini' ? GEMINI_NONE : GEMINI_SET}
              focusGemini={screen === 'settings-gemini' || screen === 'settings-gemini-set'}
              onSignOut={noop}
              foodTargetsSummary="160 g protein · 2,450 kcal"
              onOpenTargets={() => setTargetsOpen(true)}
            />
          )}
        </AnimatedPage>
        </div>
        {nav.detail && renderDetail(nav.detail)}
      </Shell>

      <RestDaySheet
        open={restOpen}
        date={toLocalDateString()}
        displayName={fx.profile.displayName}
        ready
        onConfirm={asyncNoop}
        onClose={() => setRestOpen(false)}
      />

      <CalendarSheet
        open={calendarOpen}
        logs={fx.logs}
        onClose={() => setCalendarOpen(false)}
        onOpenLog={(id) => setDetail(fx.logs.find((l) => l.id === id) ?? null)}
        onCreateForDate={() => setQuickOpen(true)}
      />

      <LogFormSheet
        open={logOpen}
        initial={editLog}
        logs={fx.logs}
        onClose={() => setLogOpen(false)}
        onSave={asyncNoop}
        healthWorkouts={health.isConnected ? health.workouts : undefined}
        healthSource={health.source}
        attachWorkout={null}
      />

      <QuickLogSheet
        open={quickOpen}
        logs={fx.logs}
        templates={fx.templates}
        lifts={fx.lifts}
        initialTemplateId={screen === 'quicklog' ? 'tpl-push' : undefined}
        previewOpen={screen === 'quicklog' ? { lifts: true } : undefined}
        onClose={() => setQuickOpen(false)}
        onSave={asyncNoop}
        onSaveLifts={asyncNoop}
        healthWorkouts={health.isConnected ? health.workouts : undefined}
        healthSource={health.source}
        attachWorkout={null}
      />

      <StartChooserSheet
        open={chooserOpen}
        nextName={fx.templates[0].name}
        nextLiftCount={fx.templates[0].items.length}
        resuming={draft != null}
        hasTemplates
        onLive={() => {
          setChooserOpen(false)
          setDraft((d) => d ?? fx.previewSession())
          setSessionOpen(true)
        }}
        onQuick={() => {
          setChooserOpen(false)
          setQuickOpen(true)
        }}
        onTemplates={() => {
          setChooserOpen(false)
          setTemplatesOpen(true)
        }}
        onClose={() => setChooserOpen(false)}
      />

      <TemplatesSheet
        open={templatesOpen}
        templates={tplList}
        lifts={fx.lifts}
        userId={fx.PREVIEW_USER_ID}
        memoryOnly={false}
        initialEditing={initial.edit ? fx.templates[0] : null}
        onStart={() => {
          setTemplatesOpen(false)
          setDraft((d) => d ?? fx.previewSession())
          setSessionOpen(true)
        }}
        onSave={async (t) => {
          setTplList((p) => (p.some((x) => x.id === t.id) ? p.map((x) => (x.id === t.id ? t : x)) : [...p, t]))
          return t
        }}
        onDelete={async (id) => setTplList((p) => p.filter((t) => t.id !== id))}
        onClose={() => setTemplatesOpen(false)}
      />

      {sessionOpen && (
        <SessionHost
          draft={draft}
          lifts={fx.lifts}
          weightUnit={fx.profile.weightUnit}
          fetchHistory={(id) => fx.fetchHistory(id, 1000)}
          onUpdate={(fn) => setDraft((d) => (d ? fn(d) : d))}
          onMinimize={() => setSessionOpen(false)}
          onDiscard={() => {
            setDraft(null)
            setSessionOpen(false)
          }}
          onSaveLog={async () => fx.sampleLog}
          onSaveLift={asyncNoop}
          onSaved={() => setDraft(null)}
          onShare={noop}
          onDone={() => setSessionOpen(false)}
        />
      )}

      <LogMealSheet
        open={mealOpen}
        defaultDate={foodDate}
        defaultSlot={mealSlot}
        onClose={() => setMealOpen(false)}
        onSave={async () => setMealOpen(false)}
        seed={screen === 'sheet-meal-review' ? { items: fx.scanItems, confidence: 'low', previewUrl: fx.mealPhotoPlaceholder } : undefined}
        startMode={
          screen === 'sheet-meal-quick'
            ? 'manual'
            : screen === 'add-saved'
              ? 'saved'
              : screen === 'add-scan-denied'
                ? 'scan'
                : undefined
        }
        startQuery={screen === 'add-search' ? 'banana' : undefined}
        startPortion={screen === 'add-portion' ? { kind: 'hit', hit: demoPortionHit, source: 'search' } : undefined}
        startDraft={screen === 'add-search' || screen === 'add-portion' ? demoDraft : undefined}
        geminiKeyOverride={screen === 'sheet-meal-nokey' ? GEMINI_NONE : GEMINI_SET}
        onOpenSettings={() => {
          setMealOpen(false)
          openSettings()
        }}
      />

      <TargetsSheet
        open={targetsOpen}
        onClose={() => setTargetsOpen(false)}
        profile={{
          sex: fx.profile.sex,
          birth_date: fx.profile.birthDate,
          height_cm: screen === 'sheet-targets' ? null : 180,
          nutrition_goal: screen === 'sheet-targets' ? null : 'maintain',
          activity_level: screen === 'sheet-targets' ? null : 'moderate',
        }}
        weightUnit={fx.profile.weightUnit}
        latestWeightKg={screen === 'sheet-targets' ? 80 : nutrition.latestWeightKg}
        fitbitConnected={false}
        onSave={asyncNoop}
        onLogWeight={asyncNoop}
      />

      <LiftEditorSheet
        open={liftSheet != null}
        mode={liftSheet ?? 'add'}
        defaultUnit={fx.profile.weightUnit}
        initialGroup={liftSheet === 'add' ? 'Chest' : undefined}
        lift={liftSheet === 'edit' ? (editLift ?? fx.lifts[0]) : null}
        onClose={() => setLiftSheet(null)}
        onSave={async () => setLiftSheet(null)}
        onDelete={liftSheet === 'edit' ? asyncNoop : undefined}
      />

      <LogDetail
        log={detail}
        onClose={() => setDetail(null)}
        onEdit={(log) => {
          setDetail(null)
          setEditLog(log)
          setLogOpen(true)
        }}
        onDelete={asyncNoop}
      />
    </FoodApiContext.Provider>
  )
}
