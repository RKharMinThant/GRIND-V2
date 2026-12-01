import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatedPage } from './components/AnimatedPage'
import { AuthScreen } from './components/AuthScreen'
import { BodyView } from './components/BodyView'
import { Dashboard } from './components/Dashboard'
import { FoodPage } from './components/FoodPage'
import { LiftEditorSheet } from './components/LiftEditorSheet'
import { DetailPage } from './components/DetailPage'
import { LogDetail } from './components/LogDetail'
import { LogFormSheet } from './components/LogFormSheet'
import { StartChooserSheet } from './components/session/StartChooserSheet'
import type { ShareTarget } from './components/ShareCardSheet'
import { LogMealSheet } from './components/LogMealSheet'
import { OAuthConsentRoute } from './components/OAuthConsent'
import { TrainPage, type TrainSegment } from './components/TrainPage'
import { GrindAgePage } from './components/GrindAgePage'
import { RestDaySheet } from './components/RestDaySheet'
import { SettingsView, type ProfilePatch } from './components/SettingsView'
import { Shell, TAB_TITLES, type Tab } from './components/Shell'
import { TargetsSheet } from './components/TargetsSheet'
import { Toast } from './components/Toast'
import type { HealthWorkout } from './health/types'
import { useHealth } from './health/useHealth'
import { useDetailNav } from './hooks/useDetailNav'
import { useGrindAge } from './hooks/useGrindAge'
import { useMetrics } from './hooks/useMetrics'
import { useRecentLiftHistory } from './hooks/useRecentLiftHistory'
import { useMeals, type AddMealInput } from './hooks/useMeals'
import { useNutritionTargets } from './hooks/useNutritionTargets'
import { useToday } from './hooks/useToday'
import { usePush } from './hooks/usePush'
import { useAuth } from './hooks/useAuth'
import { useLogs } from './hooks/useLogs'
import { useTheme } from './hooks/useTheme'
import { useTrackedLifts } from './hooks/useTrackedLifts'
import { useLiveSession } from './hooks/useLiveSession'
import { useTemplates } from './hooks/useTemplates'
import { friendlyDateShort, toLocalDateString } from './lib/dates'
import { weekWindow } from './lib/foodWeek'
import { fetchMeals } from './lib/meals'
import type { Metric, RangeId } from './lib/metrics'
import type { LiftHistoryPoint } from './lib/overload'
import { supabase } from './lib/supabase'
import { addLiftToDraft, createDraft, finishDraft, isStale, type LiftSave } from './lib/session'
import { pickNextTemplate } from './lib/templates'
import { nextWorkout } from './lib/verdict'
import { restDeepLinkDate } from './lib/push'
import { formatPrToast, type PrKind } from './lib/strength'
import { isRestLog, REST_WORKOUT, type Log, type LogInsert, type MealSlot, type TrackedLift, type WorkoutTemplate } from './types/database'
import { Logo } from './components/brand/Logo'

// Heavy, non-initial routes and sheets load on demand (and are warmed up when the browser is idle)
const importAdminPanel = () => import('./components/AdminPanel')
const importLiftPage = () => import('./components/LiftPage')
const importMetricPage = () => import('./components/MetricPage')
const importQuickLog = () => import('./components/QuickLogSheet')
const importSessionHost = () => import('./components/session/SessionHost')
const importTemplates = () => import('./components/TemplatesSheet')
const importTrendsPage = () => import('./components/TrendsPage')
const importShareCard = () => import('./components/ShareCardSheet')
const AdminPanel = lazy(() => importAdminPanel().then((m) => ({ default: m.AdminPanel })))
const LiftPage = lazy(() => importLiftPage().then((m) => ({ default: m.LiftPage })))
const MetricPage = lazy(() => importMetricPage().then((m) => ({ default: m.MetricPage })))
const QuickLogSheet = lazy(() => importQuickLog().then((m) => ({ default: m.QuickLogSheet })))
const SessionHost = lazy(() => importSessionHost().then((m) => ({ default: m.SessionHost })))
const TemplatesSheet = lazy(() => importTemplates().then((m) => ({ default: m.TemplatesSheet })))
const TrendsPage = lazy(() => importTrendsPage().then((m) => ({ default: m.TrendsPage })))
const ShareCardSheet = lazy(() => importShareCard().then((m) => ({ default: m.ShareCardSheet })))

/** Holds a page's place while its chunk loads, so the shell does not jump */
function PageFallback() {
  return (
    <div className="page" style={{ display: 'grid', placeItems: 'center', minHeight: '50vh' }} role="status" aria-label="Loading">
      <div className="spinner" />
    </div>
  )
}

/** True from the first time `flag` is true: lazy sheets mount on first open and stay mounted for their exit animation */
function useEverTrue(flag: boolean): boolean {
  const [ever, setEver] = useState(flag)
  if (flag && !ever) setEver(true)
  return ever || flag
}

/** Tab order for the page transition direction */
const TAB_ORDER: Record<Tab, number> = { home: 0, train: 1, food: 2, trends: 3, settings: 4 }

type LiftSheetState =
  | { mode: 'add'; group?: string }
  | { mode: 'edit'; lift: TrackedLift }
  | null

export default function App() {
  const { preference, resolved, setPreference, toggleLightDark } = useTheme()

  const {
    user,
    displayName,
    weeklyGoal,
    dailyStepGoal,
    distanceUnit,
    weightUnit,
    weekStart,
    notificationPrefs,
    birthDate,
    sex,
    isAdmin,
    profile,
    loading: authLoading,
    authError,
    setAuthError,
    signIn,
    signUp,
    resendConfirmation,
    signOut,
    updateProfile,
  } = useAuth()

  const {
    logs,
    loading: logsLoading,
    stats,
    photoUrls,
    createLog,
    updateLog,
    removeLog,
  } = useLogs(user?.id)

  const {
    lifts,
    byMuscle,
    loading: liftsLoading,
    addLift,
    updateLift,
    removeLift,
    fetchHistory,
    fetchAllHistory,
  } = useTrackedLifts(user?.id)

  // Fitbit (Phase 1: mock data, admin only)
  const health = useHealth(isAdmin, logs, logsLoading, user?.id)

  const grindAge = useGrindAge(user?.id, health.isConnected)

  const nutrition = useNutritionTargets(user?.id, profile, health)

  // Web Push registration for this device (no-op until the user enables it)
  const push = usePush(Boolean(user))

  // Workout templates (degrade to history-derived ones until migration 026 is applied) and the live session
  const templates = useTemplates(user?.id, logs, lifts)
  const live = useLiveSession(user?.id)
  const nextRotation = useMemo(() => nextWorkout(logs), [logs])
  const nextTemplate = useMemo(() => pickNextTemplate(templates.templates, nextRotation), [templates.templates, nextRotation])

  const [tab, setTab] = useState<Tab>('home')

  // Warm the heavy chunks once the first screen is up, so opening them later does not wait on the network
  useEffect(() => {
    if (!user) return
    const warm = () => {
      void importTrendsPage()
      void importQuickLog()
      void importSessionHost()
      void importTemplates()
      void importMetricPage()
      void importLiftPage()
    }
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
    if (ric) {
      const id = ric(warm, { timeout: 4000 })
      return () => (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id)
    }
    const t = window.setTimeout(warm, 2500)
    return () => window.clearTimeout(t)
  }, [user])
  /** The five-step form, kept for editing an existing log */
  const [formOpen, setFormOpen] = useState(false)
  const [chooserOpen, setChooserOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [sessionOpen, setSessionOpen] = useState(false)
  const [formDate, setFormDate] = useState<string | undefined>()
  const [editing, setEditing] = useState<Log | null>(null)
  const [attachWorkout, setAttachWorkout] = useState<HealthWorkout | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [liftSheet, setLiftSheet] = useState<LiftSheetState>(null)
  const [toast, setToast] = useState<{
    msg: string
    variant: 'ok' | 'error'
    action?: { label: string; onClick: () => void }
  } | null>(null)
  const [shareCard, setShareCard] = useState<ShareTarget | null>(null)
  const quickMounted = useEverTrue(quickOpen)
  const templatesMounted = useEverTrue(templatesOpen)
  const shareMounted = useEverTrue(shareCard != null)
  const [adminPanelOpen, setAdminPanelOpen] = useState(false)
  /** Where Settings' Back button returns to. Null when Settings was reached through its tab (no Back). */
  const [settingsFrom, setSettingsFrom] = useState<Tab | null>(null)
  /** Selected segments for Train and Trends, kept for the session so each tab reopens where it was left */
  const [trainSegment, setTrainSegment] = useState<TrainSegment>('log')
  /** One time range for every Trends chart, kept for the session */
  const [trendsRange, setTrendsRange] = useState<RangeId>('3m')
  /** A deep link that opens a detail page once the account (and so Fitbit) is known */
  const [deepDetail, setDeepDetail] = useState<'body' | 'grind-age' | null>(null)
  /** Scroll Settings to the Gemini key group on open (from the log meal sheet) */
  const [focusGemini, setFocusGemini] = useState(false)
  /** The day the Food tab is showing */
  const [foodDate, setFoodDate] = useState(() => toLocalDateString())
  const [mealSheetOpen, setMealSheetOpen] = useState(false)
  // The focus request only lives while Settings is showing
  useEffect(() => {
    if (tab !== 'settings') setFocusGemini(false)
  }, [tab])
  /** Slot the meal sheet starts on when opened from a slot's "+" */
  const [mealSlot, setMealSlot] = useState<MealSlot | undefined>()
  const [targetsOpen, setTargetsOpen] = useState(false)
  /** Workout id from a notification deep link, held until health data arrives */
  const [pendingWorkoutId, setPendingWorkoutId] = useState<string | null>(null)
  /** Day to log from a "Rest day?" notification (/app?rest=YYYY-MM-DD) */
  const [restDate, setRestDate] = useState<string | null>(null)
  const [restOpen, setRestOpen] = useState(false)

  // Two queries: today for the Home card, and the Food page's 7-day window (only while that page is open)
  const today = useToday()
  const homeMeals = useMeals(user?.id, today, today)
  const foodRange = weekWindow(today, foodDate)
  const foodMeals = useMeals(user?.id, foodRange.from, foodRange.to, tab === 'food')
  const viewDate = tab === 'food' ? foodDate : today
  const activeMeals = tab === 'food' ? foodMeals : homeMeals

  // Detail pages (metric, lift, Fitbit, GRIND Age) replace the tab's content and own a history entry
  const nav = useDetailNav(tab)
  const metricsOn = useRef(false)
  if (tab === 'trends' || nav.detail?.kind === 'metric' || nav.detail?.kind === 'lift') metricsOn.current = true
  // Today's verdict reads its own small history window, so it never depends on Trends having been opened
  const recentHistory = useRecentLiftHistory(user?.id, 35, lifts)
  const metrics = useMetrics({
    userId: user?.id,
    range: trendsRange,
    logs,
    lifts,
    health,
    targets: nutrition.targets,
    weeklyGoal,
    dailyStepGoal,
    weekStart,
    weightUnit,
    enabled: metricsOn.current,
  })
  const todayHistory = metrics.liftHistory.length ? metrics.liftHistory : recentHistory

  // The Food page may have changed today's meals; re-read when Home comes back
  const refreshHomeMeals = homeMeals.refresh
  useEffect(() => {
    if (tab === 'home') void refreshHomeMeals()
  }, [tab, refreshHomeMeals])

  const showToast = useCallback(
    (msg: string, variant: 'ok' | 'error' = 'ok', action?: { label: string; onClick: () => void }) => {
      setToast({ msg, variant, action })
    },
    [],
  )

  const userId = user?.id
  const fetchWeekMeals = useCallback(
    (from: string, to: string) => (userId ? fetchMeals(userId, from, to) : Promise.resolve([])),
    [userId],
  )

  // Opened from a workout notification (/app?workout=<id>)
  useEffect(() => {
    const url = new URL(window.location.href)
    const id = url.searchParams.get('workout')
    if (!id) return
    setPendingWorkoutId(id)
    url.searchParams.delete('workout')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [])

  // Opened from a "Rest day?" notification (/app?rest=YYYY-MM-DD). The date comes from
  // the link, not the clock: the notification lands near midnight.
  useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('rest')) return
    const date = restDeepLinkDate(url.searchParams.get('rest'), toLocalDateString())
    url.searchParams.delete('rest')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    if (!date) return
    setRestDate(date)
    setRestOpen(true)
  }, [])

  // Opened from a notification that wants Settings (/app?settings=1)
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('settings') !== '1') return
    setSettingsFrom(null)
    setTab('settings')
    url.searchParams.delete('settings')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [])

  // Opened from a link that names a tab (/app?tab=train|food|trends|today). The weekly report
  // notification sends ?tab=progress; the pre-merge names (history, calendar, body, grind-age) still land well.
  useEffect(() => {
    const url = new URL(window.location.href)
    const name = url.searchParams.get('tab')
    if (!name) return
    switch (name) {
      case 'today':
      case 'home':
        setTab('home')
        break
      case 'train':
      case 'history':
        setTrainSegment('log')
        setTab('train')
        break
      case 'calendar':
        setTrainSegment('calendar')
        setTab('train')
        break
      case 'food':
      case 'fuel':
        setTab('food')
        break
      case 'trends':
      case 'progress':
        setTab('trends')
        break
      case 'body':
        setDeepDetail('body')
        break
      case 'grind-age':
        setDeepDetail('grind-age')
        break
      default:
        return
    }
    url.searchParams.delete('tab')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [])

  // ?tab=body opens the Fitbit page for Fitbit accounts and Trends for everyone else; ?tab=grind-age
  // opens GRIND Age. Neither pushes history: there is nothing inside the app to go back to.
  const openNavDetail = nav.open
  useEffect(() => {
    if (!deepDetail || authLoading) return
    setDeepDetail(null)
    setTab('trends')
    if (deepDetail === 'body' && !health.enabled) return
    openNavDetail({ kind: deepDetail }, 'trends', { push: false })
  }, [deepDetail, authLoading, health.enabled, openNavDetail])

  // Returning from Google's consent screen (/app?health=connected|error)
  useEffect(() => {
    const url = new URL(window.location.href)
    const result = url.searchParams.get('health')
    if (result !== 'connected' && result !== 'error') return
    showToast(
      result === 'connected' ? 'Fitbit connected' : "Couldn't connect Fitbit",
      result === 'connected' ? 'ok' : 'error',
    )
    url.searchParams.delete('health')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [showToast])

  const detailLog = detailId ? logs.find((l) => l.id === detailId) ?? null : null

  async function handleSave(data: LogInsert, photoFile: File | null, removePhoto: boolean) {
    if (editing) {
      await updateLog(editing.id, data, photoFile, removePhoto)
      showToast('Session updated')
      setEditing(null)
    } else {
      await createLog(data, photoFile)
      showToast('Session logged')
    }
  }

  function openFood() {
    setFoodDate(toLocalDateString())
    setTab('food')
  }

  function openLogMeal(slot?: MealSlot) {
    setMealSlot(slot)
    setMealSheetOpen(true)
  }

  async function saveProfile(patch: ProfilePatch) {
    await updateProfile(patch)
    // Age depends on both, so recompute rather than wait for next week
    if (patch.birth_date !== undefined || patch.sex !== undefined) void grindAge.refresh()
  }

  async function logWeight(kg: number) {
    const { error } = await supabase
      .from('body_measurements')
      .insert({ measured_on: toLocalDateString(), weight_kg: kg })
    if (error) throw error
    await nutrition.refreshWeight()
    void grindAge.refresh()
    void metrics.refresh()
  }

  function openGeminiSettings() {
    setMealSheetOpen(false)
    setSettingsFrom(tab === 'settings' ? null : tab)
    setFocusGemini(true)
    setTab('settings')
  }

  function refreshAllMeals() {
    void homeMeals.refresh()
    void foodMeals.refresh()
  }

  async function saveMeal(input: AddMealInput) {
    const { warning } = await activeMeals.addMeal(input)
    setMealSheetOpen(false)
    // Whatever happened to the photo or the re-read, the meal is saved: re-read both lists
    void homeMeals.refresh()
    void foodMeals.refresh()
    if (warning) showToast(warning)
    else showToast(input.eaten_on === viewDate ? 'Meal logged' : `Meal logged for ${friendlyDateShort(input.eaten_on)}`)
  }

  const foodTargetsSummary = nutrition.targets
    ? `${nutrition.targets.protein_g} g protein · ${nutrition.targets.kcal.toLocaleString()} kcal`
    : 'Not set up'

  /** New logs open the one-screen quick log. The five-step form is only for editing. */
  function openQuick(date?: string) {
    setEditing(null)
    setAttachWorkout(null)
    setFormDate(date)
    setQuickOpen(true)
  }

  async function saveQuick(data: LogInsert, photoFile: File | null) {
    await createLog(data, photoFile)
    showToast('Session logged')
  }

  /** Lift edits made on the quick log. The log is saved already, so failures are reported, not thrown. */
  async function saveQuickLifts(saves: LiftSave[], logDate: string) {
    // Local noon of the log date, so a back-dated log lands on its own day in the lift history
    const recordedAt = logDate === toLocalDateString() ? undefined : new Date(`${logDate}T12:00:00`).toISOString()
    const results = await Promise.allSettled(saves.map((s) => updateLift(s.liftId, s.input, { session: true, recordedAt, skipPrs: true })))
    const failed = saves.filter((_, i) => results[i].status === 'rejected').map((s) => s.name)
    if (failed.length) showToast(`Session logged. Could not update ${failed.join(', ')}`, 'error')
    void metrics.refresh()
  }

  function openLogChooser() {
    setChooserOpen(true)
  }

  /** Start a live workout. A workout already in progress is resumed, never overwritten. */
  function startLive(template: WorkoutTemplate | null) {
    setChooserOpen(false)
    setTemplatesOpen(false)
    if (live.draft) {
      setSessionOpen(true)
      return
    }
    live.start(createDraft({ now: Date.now(), date: toLocalDateString(), template, lifts }))
    if (template) templates.markUsed(template.id)
    setSessionOpen(true)
  }

  /** Today's primary action: the next-up template, or the quick log when there is none. */
  function startNextOrQuick() {
    if (live.draft || nextTemplate) startLive(nextTemplate)
    else openQuick()
  }

  /** LiftPage "Log session": a single-lift workout, or the lift added to the one in progress. */
  function startSingleLift(lift: TrackedLift) {
    if (live.draft) {
      live.update((d) => addLiftToDraft(d, lift, undefined, Date.now()))
    } else {
      live.start(createDraft({ now: Date.now(), date: toLocalDateString(), template: null, lifts: [lift], name: lift.exercise_name }))
    }
    setSessionOpen(true)
  }

  /** Resume from Today. A draft left over from an earlier day goes straight to its finish screen. */
  function resumeSession() {
    if (live.draft && isStale(live.draft, Date.now())) live.update((d) => finishDraft(d, Date.now()))
    setSessionOpen(true)
  }

  async function logRestDay(date?: string) {
    const logDate = date || toLocalDateString()
    const existing = logs.find((l) => l.log_date === logDate && isRestLog(l.workout))
    if (existing) {
      showToast('Rest already logged for that day')
      openDetail(existing.id)
      return
    }
    try {
      await createLog({
        log_date: logDate,
        workout: REST_WORKOUT,
        workout_type: null,
        focus_areas: null,
        duration: null,
        meal: null,
        notes: null,
        protein_g: null,
        creatine_g: null,
      })
      showToast('Rest day logged')
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not log rest day', 'error')
      throw e
    }
  }

  const openFromWorkout = useCallback((workout: HealthWorkout) => {
    setEditing(null)
    setFormDate(undefined)
    setAttachWorkout(workout)
    setQuickOpen(true)
  }, [])

  // A workout notification arrives before the Fitbit data is loaded, so hold the id
  // from the deep link and open the log sheet once that workout actually shows up.
  useEffect(() => {
    if (!pendingWorkoutId) return
    const match = health.workouts.find((w) => w.id === pendingWorkoutId)
    if (!match) return
    setPendingWorkoutId(null)
    openFromWorkout(match)
  }, [pendingWorkoutId, health.workouts, openFromWorkout])

  function openEdit(log: Log) {
    setDetailId(null)
    setAttachWorkout(null)
    setEditing(log)
    setFormDate(undefined)
    setFormOpen(true)
  }

  function openDetail(id: string) {
    setDetailId(id)
  }

  /** Trends card tapped: lifts and GRIND Age have their own pages, everything else the metric page */
  function openMetric(metric: Metric) {
    if (metric.id.startsWith('strength.e1rm.')) nav.open({ kind: 'lift', liftId: metric.id.slice('strength.e1rm.'.length) })
    else if (metric.id === 'health.grind-age') nav.open({ kind: 'grind-age' })
    else nav.open({ kind: 'metric', id: metric.id })
  }

  function renderDetail(d: NonNullable<typeof nav.detail>) {
    const backLabel = TAB_TITLES[nav.from ?? tab]
    switch (d.kind) {
      case 'metric':
        return (
          <MetricPage
            metric={metrics.byId(d.id)}
            loading={metrics.loading}
            error={metrics.error}
            onRetry={() => void metrics.refresh()}
            range={trendsRange}
            onRange={setTrendsRange}
            today={today}
            meals={metrics.meals}
            logs={logs}
            weightUnit={weightUnit}
            weekStart={weekStart}
            backLabel={backLabel}
            onBack={nav.close}
            onOpenLog={openDetail}
            onLogWeight={logWeight}
          />
        )
      case 'lift': {
        const lift = lifts.find((l) => l.id === d.liftId)
        return (
          <LiftPage
            lift={lift}
            history={metrics.liftHistory}
            loading={liftsLoading || metrics.loading}
            error={metrics.error}
            onRetry={() => void metrics.refresh()}
            range={trendsRange}
            onRange={setTrendsRange}
            today={today}
            weekStart={weekStart}
            weightUnit={weightUnit}
            backLabel={backLabel}
            onBack={nav.close}
            onLogSession={startSingleLift}
            onEdit={(l) => setLiftSheet({ mode: 'edit', lift: l })}
            onShare={(l, history, targetId) => setShareCard({ kind: 'pr', liftName: l.exercise_name, history, targetId, unit: l.unit })}
          />
        )
      }
      case 'body':
        return (
          <DetailPage title="Fitbit details" backLabel={backLabel} onBack={nav.close}>
            <BodyView health={health} stepGoal={dailyStepGoal} distanceUnit={distanceUnit} />
          </DetailPage>
        )
      case 'grind-age':
        return (
          <DetailPage title="GRIND Age" backLabel={backLabel} onBack={nav.close}>
            <GrindAgePage
              grindAge={{
                ...grindAge,
                // A weight logged on this page also moves the food targets
                refresh: async () => {
                  void nutrition.refreshWeight()
                  return grindAge.refresh()
                },
              }}
              connected={health.isConnected}
              onShare={(data) => setShareCard({ kind: 'age', data })}
              onOpenSettings={() => {
                setSettingsFrom(nav.from ?? tab)
                setTab('settings')
              }}
            />
          </DetailPage>
        )
    }
  }

  if (authLoading) {
    return (
      <div className="boot-screen">
        <Logo height={26} />
        <div className="spinner" />
      </div>
    )
  }

  if (!user) {
    return (
      <AuthScreen
        onSignIn={signIn}
        onSignUp={signUp}
        onResendConfirmation={resendConfirmation}
        authError={authError}
        clearError={() => setAuthError(null)}
        themePreference={preference}
        resolvedTheme={resolved}
        onThemeCycle={toggleLightDark}
      />
    )
  }

  // Supabase sends the user here with ?authorization_id=…; the query is left in place
  // so signing in or out comes straight back to this screen.
  if (window.location.pathname.replace(/\/+$/, '') === '/app/oauth/consent') {
    return <OAuthConsentRoute email={user.email ?? ''} onSignOut={() => void signOut()} />
  }

  return (
    <>
      <Shell
        tab={tab}
        displayName={displayName}
        themePreference={preference}
        resolvedTheme={resolved}
        onThemeCycle={toggleLightDark}
        onTab={(t) => {
          setSettingsFrom(null)
          setTab(t)
        }}
        onNewLog={openLogChooser}
        onLogMeal={() => openLogMeal()}
        onOpenSettings={() => {
          setSettingsFrom(null)
          setTab('settings')
        }}
        isAdmin={isAdmin}
        onAdminPanel={() => setAdminPanelOpen(true)}
      >
        {logsLoading && logs.length === 0 ? (
          <div className="page" style={{ display: 'grid', placeItems: 'center', minHeight: '50vh' }}>
            <div className="spinner" />
          </div>
        ) : (
          <>
            {/* The tab stays mounted (hidden) under a detail page so its state and scroll come back intact */}
            <div hidden={nav.detail != null} className={nav.returned ? 'detail-return' : undefined}>
          <AnimatedPage
            pageKey={tab}
            tabIndex={TAB_ORDER[tab]}
          >
            {tab === 'home' && (
              <Dashboard
                logs={logs}
                stats={stats}
                photoUrls={photoUrls}
                displayName={displayName}
                weeklyGoal={weeklyGoal}
                onOpenLog={openDetail}
                onLogToday={openLogChooser}
                onStartWorkout={startNextOrQuick}
                resume={
                  live.draft && !sessionOpen
                    ? { draft: live.draft, onResume: resumeSession, onDiscard: live.discard }
                    : null
                }
                onViewAll={() => {
                  setTrainSegment('log')
                  setTab('train')
                }}
                onRestDay={logRestDay}
                health={health}
                onLogWorkout={openFromWorkout}
                weekStart={weekStart}
                distanceUnit={distanceUnit}
                stepGoal={dailyStepGoal}
                onOpenBody={() => nav.open({ kind: 'body' })}
                grindAge={grindAge}
                onOpenGrindAge={() => nav.open({ kind: 'grind-age' })}
                onOpenSettings={() => {
                  setSettingsFrom(null)
                  setTab('settings')
                }}
                nutrition={nutrition}
                foodTotals={homeMeals.totals}
                foodLoading={homeMeals.loading}
                foodError={homeMeals.error}
                onRetryFood={() => void homeMeals.refresh()}
                onOpenFood={openFood}
                onSetupTargets={() => setTargetsOpen(true)}
                weightUnit={weightUnit}
                onOpenWeight={() => nav.open({ kind: 'metric', id: 'body.weight' })}
                liftHistory={todayHistory}
                nextWorkoutName={nextTemplate?.name ?? null}
              />
            )}
            {tab === 'train' && (
              <TrainPage
                segment={trainSegment}
                onSegment={setTrainSegment}
                logs={logs}
                photoUrls={photoUrls}
                onOpenLog={openDetail}
                onCreateForDate={(date) => openQuick(date)}
                onNewLog={openLogChooser}
                onOpenTemplates={() => setTemplatesOpen(true)}
                byMuscle={byMuscle}
                liftsLoading={liftsLoading}
                onOpenAdd={(group) => setLiftSheet({ mode: 'add', group })}
                onOpenLift={(lift) => nav.open({ kind: 'lift', liftId: lift.id })}
              />
            )}
            {tab === 'trends' && (
              <Suspense fallback={<PageFallback />}>
              <TrendsPage
                data={metrics}
                range={trendsRange}
                onRange={setTrendsRange}
                showHealth={health.enabled}
                health={health}
                lifts={lifts}
                weightUnit={weightUnit}
                onOpenMetric={openMetric}
                onOpenLift={(liftId) => nav.open({ kind: 'lift', liftId })}
                onAllLifts={() => {
                  setTrainSegment('lifts')
                  setTab('train')
                }}
                onOpenFitbit={() => nav.open({ kind: 'body' })}
                onShareWeek={() => setShareCard({ kind: 'week', date: toLocalDateString() })}
              />
              </Suspense>
            )}
            {tab === 'settings' && (
              <SettingsView
                email={user.email ?? ''}
                displayName={displayName}
                weeklyGoal={weeklyGoal}
                dailyStepGoal={dailyStepGoal}
                distanceUnit={distanceUnit}
                weightUnit={weightUnit}
                weekStart={weekStart}
                notificationPrefs={notificationPrefs}
                birthDate={birthDate}
                sex={sex}
                push={push}
                themePreference={preference}
                onThemeChange={setPreference}
                onUpdateProfile={saveProfile}
                userId={user.id}
                foodTargetsSummary={foodTargetsSummary}
                onOpenTargets={() => setTargetsOpen(true)}
                focusGemini={focusGemini}
                health={health}
                logs={logs}
                lifts={lifts}
                isAdmin={isAdmin}
                onAdminPanel={() => setAdminPanelOpen(true)}
                onSignOut={() => void signOut()}
                onBack={
                  settingsFrom
                    ? () => {
                        setFocusGemini(false)
                        setTab(settingsFrom)
                      }
                    : undefined
                }
              />
            )}
            {tab === 'food' && (
              <FoodPage
                date={foodDate}
                onDateChange={(d) => setFoodDate(d > today ? today : d)}
                range={foodRange}
                meals={foodMeals}
                nutrition={nutrition}
                onLogMeal={openLogMeal}
                onOpenTargets={() => setTargetsOpen(true)}
                onNotify={showToast}
                userId={user?.id}
                onSaveMeal={saveMeal}
                onOpenSettings={openGeminiSettings}
                sheetOpen={mealSheetOpen}
                onMealsChanged={refreshAllMeals}
              />
            )}
          </AnimatedPage>
            </div>
            {nav.detail && <Suspense fallback={<PageFallback />}>{renderDetail(nav.detail)}</Suspense>}
          </>
        )}
      </Shell>

      {/* Root-level sheets — same layer as Log, above dock / page transforms */}
      <RestDaySheet
        open={restOpen}
        date={restDate}
        displayName={displayName}
        ready={!logsLoading}
        onConfirm={logRestDay}
        onClose={() => setRestOpen(false)}
      />

      <LogFormSheet
        open={formOpen}
        initial={editing}
        defaultDate={formDate}
        existingPhotoUrl={editing ? photoUrls[editing.id] : undefined}
        logs={logs}
        onClose={() => {
          setFormOpen(false)
          setEditing(null)
          setFormDate(undefined)
          setAttachWorkout(null)
        }}
        onSave={handleSave}
        healthWorkouts={health.isConnected ? health.workouts : undefined}
        healthSource={health.source}
        attachWorkout={attachWorkout}
      />

      {quickMounted && (
        <Suspense fallback={null}>
        <QuickLogSheet
          open={quickOpen}
          defaultDate={formDate}
          logs={logs}
          templates={templates.templates}
          lifts={lifts}
          onClose={() => {
            setQuickOpen(false)
            setFormDate(undefined)
            setAttachWorkout(null)
          }}
          onSave={saveQuick}
          onSaveLifts={saveQuickLifts}
          healthWorkouts={health.isConnected ? health.workouts : undefined}
          healthSource={health.source}
          attachWorkout={attachWorkout}
        />
        </Suspense>
      )}

      <StartChooserSheet
        open={chooserOpen}
        nextName={nextTemplate?.name ?? null}
        nextLiftCount={nextTemplate?.items.length ?? 0}
        resuming={live.draft != null}
        hasTemplates={templates.templates.length > 0}
        onLive={() => startLive(nextTemplate)}
        onQuick={() => {
          setChooserOpen(false)
          openQuick()
        }}
        onTemplates={() => {
          setChooserOpen(false)
          setTemplatesOpen(true)
        }}
        onClose={() => setChooserOpen(false)}
      />

      {templatesMounted && (
        <Suspense fallback={null}>
        <TemplatesSheet
          open={templatesOpen}
          templates={templates.templates}
          lifts={lifts}
          userId={user.id}
          memoryOnly={templates.memoryOnly}
          onStart={startLive}
          onSave={templates.saveTemplate}
          onDelete={templates.deleteTemplate}
          onClose={() => setTemplatesOpen(false)}
        />
        </Suspense>
      )}

      {sessionOpen && (
        <Suspense fallback={null}>
        <SessionHost
          draft={live.draft}
          lifts={lifts}
          liftsLoading={liftsLoading}
          weightUnit={weightUnit}
          fetchHistory={(id) => fetchHistory(id, 1000)}
          onUpdate={live.update}
          onMinimize={() => setSessionOpen(false)}
          onDiscard={() => {
            live.discard()
            setSessionOpen(false)
          }}
          onSaveLog={(data, id) => createLog(data, null, { id })}
          onSaveLift={(id, input) => updateLift(id, input, { session: true, skipPrs: true })}
          onSaved={() => {
            live.discard()
            void metrics.refresh()
          }}
          onShare={(log) => setShareCard({ kind: 'workout', log })}
          onDone={() => setSessionOpen(false)}
        />
        </Suspense>
      )}

      <LogMealSheet
        open={mealSheetOpen}
        defaultDate={viewDate}
        defaultSlot={mealSlot}
        onClose={() => setMealSheetOpen(false)}
        onSave={saveMeal}
        onOpenSettings={openGeminiSettings}
      />

      <TargetsSheet
        open={targetsOpen}
        onClose={() => setTargetsOpen(false)}
        profile={profile}
        weightUnit={weightUnit}
        latestWeightKg={nutrition.latestWeightKg}
        fitbitConnected={health.isConnected}
        onSave={async (patch) => {
          await saveProfile(patch)
          showToast('Food targets saved')
        }}
        onLogWeight={logWeight}
      />

      <LiftEditorSheet
        open={liftSheet != null}
        mode={liftSheet?.mode ?? 'add'}
        defaultUnit={weightUnit}
        initialGroup={liftSheet?.mode === 'add' ? liftSheet.group : undefined}
        lift={liftSheet?.mode === 'edit' ? liftSheet.lift : null}
        onClose={() => setLiftSheet(null)}
        onSave={async (input) => {
          if (liftSheet?.mode === 'edit') {
            const prKinds = await updateLift(liftSheet.lift.id, input)
            void metrics.refresh()
            const prToast = formatPrToast(
              input.exercise_name.trim(),
              prKinds,
              input.sets_detail ?? [],
              input.unit === 'lb' ? 'lb' : 'kg',
            )
            const liftId = liftSheet.lift.id
            const liftName = input.exercise_name.trim()
            const prKind: PrKind | undefined = (['oneRepMax', 'heaviest', 'volume'] as const).find((k) => prKinds.includes(k))
            showToast(
              prToast ?? 'Lift updated',
              'ok',
              prToast
                ? {
                    label: 'Share',
                    onClick: () => {
                      const unit = input.unit
                      // A failed read opens the sheet on its "couldn't load" state rather than a spinner
                      void fetchHistory(liftId, 1000)
                        .catch((): LiftHistoryPoint[] => [])
                        .then((history) => setShareCard({ kind: 'pr', liftName, history, prKind, unit }))
                    },
                  }
                : undefined,
            )
            setLiftSheet(null)
          } else {
            await addLift(input)
            void metrics.refresh()
            showToast('Lift added')
            setLiftSheet(null)
          }
        }}
        onDelete={
          liftSheet?.mode === 'edit'
            ? async () => {
                await removeLift(liftSheet.lift.id)
                showToast('Lift removed')
                setLiftSheet(null)
                // The lift is gone, so its page has nothing left to show
                if (nav.detail?.kind === 'lift') nav.close()
              }
            : undefined
        }
      />

      <LogDetail
        log={detailLog}
        photoUrl={detailLog ? photoUrls[detailLog.id] : undefined}
        onClose={() => setDetailId(null)}
        onEdit={openEdit}
        onShare={(log) => setShareCard({ kind: 'workout', log })}
        onDelete={async (id) => {
          try {
            await removeLog(id)
            showToast('Entry deleted')
          } catch (e) {
            showToast(e instanceof Error ? e.message : 'Delete failed', 'error')
            throw e
          }
        }}
      />

      {shareMounted && (
        <Suspense fallback={null}>
        <ShareCardSheet
          target={shareCard}
          onClose={() => setShareCard(null)}
          weightUnit={weightUnit}
          weekStart={weekStart}
          weeklyGoal={weeklyGoal}
          streak={stats.current}
          logs={logs}
          fetchAllHistory={fetchAllHistory}
          fetchWeekMeals={fetchWeekMeals}
        />
        </Suspense>
      )}

      <Toast
        message={toast?.msg ?? null}
        variant={toast?.variant}
        action={toast?.action}
        onDone={() => setToast(null)}
      />

      {/* Admin Panel — only for rkharmthant@gmail.com */}
      {isAdmin && adminPanelOpen && (
        <Suspense fallback={null}>
          <AdminPanel onClose={() => setAdminPanelOpen(false)} />
        </Suspense>
      )}
    </>
  )
}
