import { useCallback, useEffect, useState } from 'react'
import { AdminPanel } from './components/AdminPanel'
import { AnimatedPage } from './components/AnimatedPage'
import { AuthScreen } from './components/AuthScreen'
import { BodyView } from './components/BodyView'
import { Dashboard } from './components/Dashboard'
import { FoodPage } from './components/FoodPage'
import { LiftEditorSheet } from './components/LiftEditorSheet'
import { LiftProgressSheet } from './components/LiftProgressSheet'
import { LogDetail } from './components/LogDetail'
import { LogFormSheet } from './components/LogFormSheet'
import { ShareCardSheet, type ShareTarget } from './components/ShareCardSheet'
import { LogMealSheet } from './components/LogMealSheet'
import { OAuthConsentRoute } from './components/OAuthConsent'
import { HistoryPage } from './components/HistoryPage'
import { ProgressView } from './components/ProgressView'
import { GrindAgePage } from './components/GrindAgePage'
import { RestDaySheet } from './components/RestDaySheet'
import { SettingsView, type ProfilePatch } from './components/SettingsView'
import { Shell, type Tab } from './components/Shell'
import { TargetsSheet } from './components/TargetsSheet'
import { Toast } from './components/Toast'
import type { HealthWorkout } from './health/types'
import { useHealth } from './health/useHealth'
import { useGrindAge } from './hooks/useGrindAge'
import { useMeals, type AddMealInput } from './hooks/useMeals'
import { useNutritionTargets } from './hooks/useNutritionTargets'
import { useToday } from './hooks/useToday'
import { usePush } from './hooks/usePush'
import { useAuth } from './hooks/useAuth'
import { useLogs } from './hooks/useLogs'
import { useTheme } from './hooks/useTheme'
import { useTrackedLifts } from './hooks/useTrackedLifts'
import { friendlyDateShort, toLocalDateString } from './lib/dates'
import { weekWindow } from './lib/foodWeek'
import { fetchMeals } from './lib/meals'
import type { LiftHistoryPoint } from './lib/overload'
import { supabase } from './lib/supabase'
import { restDeepLinkDate } from './lib/push'
import { formatPrToast, type PrKind } from './lib/strength'
import { isRestLog, REST_WORKOUT, type Log, type LogInsert, type MealSlot, type TrackedLift } from './types/database'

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

  const [tab, setTab] = useState<Tab>('home')
  const [formOpen, setFormOpen] = useState(false)
  const [formDate, setFormDate] = useState<string | undefined>()
  const [editing, setEditing] = useState<Log | null>(null)
  const [attachWorkout, setAttachWorkout] = useState<HealthWorkout | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [liftSheet, setLiftSheet] = useState<LiftSheetState>(null)
  const [progressLift, setProgressLift] = useState<TrackedLift | null>(null)
  const [toast, setToast] = useState<{
    msg: string
    variant: 'ok' | 'error'
    action?: { label: string; onClick: () => void }
  } | null>(null)
  const [shareCard, setShareCard] = useState<ShareTarget | null>(null)
  const [adminPanelOpen, setAdminPanelOpen] = useState(false)
  const [settingsFrom, setSettingsFrom] = useState<Tab>('home')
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
  /** Tab the GRIND Age page was opened from. Kept apart from settingsFrom so Settings → Back lands on the page. */
  const [grindAgeFrom, setGrindAgeFrom] = useState<Tab>('home')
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
    setSettingsFrom('home')
    setTab('settings')
    url.searchParams.delete('settings')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [])

  // Opened from the weekly report notification (/app?tab=progress)
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('tab') !== 'progress') return
    setTab('progress')
    url.searchParams.delete('tab')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [])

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
  }

  function openGeminiSettings() {
    setMealSheetOpen(false)
    setSettingsFrom(tab === 'settings' ? 'home' : tab)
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

  function openNew(date?: string) {
    setEditing(null)
    setAttachWorkout(null)
    setFormDate(date)
    setFormOpen(true)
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
    setFormOpen(true)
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

  function openDay(date: string) {
    const dayLogs = logs.filter((l) => l.log_date === date)
    if (dayLogs.length === 1) openDetail(dayLogs[0].id)
    else if (dayLogs.length > 1) {
      setTab('history')
      openDetail(dayLogs[0].id)
    }
  }

  if (authLoading) {
    return (
      <div className="boot-screen">
        <div className="logo" style={{ fontSize: '1.4rem' }}>
          GRIND<span>.</span>
        </div>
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
        onTab={setTab}
        onNewLog={() => openNew()}
        onLogMeal={() => openLogMeal()}
        onOpenSettings={() => {
          setSettingsFrom(tab === 'settings' ? 'home' : tab)
          setTab('settings')
        }}
        isAdmin={isAdmin}
        onAdminPanel={() => setAdminPanelOpen(true)}
        showBody={health.enabled}
      >
        {logsLoading && logs.length === 0 ? (
          <div className="page" style={{ display: 'grid', placeItems: 'center', minHeight: '50vh' }}>
            <div className="spinner" />
          </div>
        ) : (
          <AnimatedPage
            // History and Calendar are one page, so switching between them doesn't transition
            pageKey={tab === 'calendar' ? 'history' : tab}
            tabIndex={tab === 'home' ? 0 : tab === 'food' ? 1 : tab === 'progress' ? 2 : 3}
          >
            {tab === 'home' && (
              <Dashboard
                logs={logs}
                stats={stats}
                photoUrls={photoUrls}
                displayName={displayName}
                weeklyGoal={weeklyGoal}
                onOpenLog={openDetail}
                onLogToday={() => openNew()}
                onLogDate={(date) => openNew(date)}
                onOpenDay={openDay}
                onViewAll={() => setTab('history')}
                onRestDay={logRestDay}
                health={health}
                onLogWorkout={openFromWorkout}
                weekStart={weekStart}
                distanceUnit={distanceUnit}
                stepGoal={dailyStepGoal}
                onOpenBody={() => setTab('body')}
                grindAge={grindAge}
                onOpenGrindAge={() => {
                  setGrindAgeFrom('home')
                  setTab('grind-age')
                }}
                onOpenSettings={() => {
                  setSettingsFrom('home')
                  setTab('settings')
                }}
                nutrition={nutrition}
                foodTotals={homeMeals.totals}
                foodLoading={homeMeals.loading}
                foodError={homeMeals.error}
                onRetryFood={() => void homeMeals.refresh()}
                onOpenFood={openFood}
                onLogMeal={() => openLogMeal()}
                onSetupTargets={() => setTargetsOpen(true)}
              />
            )}
            {(tab === 'history' || tab === 'calendar') && (
              <HistoryPage
                view={tab === 'calendar' ? 'month' : 'list'}
                onView={(v) => setTab(v === 'month' ? 'calendar' : 'history')}
                logs={logs}
                photoUrls={photoUrls}
                onOpenLog={openDetail}
                onCreateForDate={(date) => openNew(date)}
              />
            )}
            {tab === 'progress' && (
              <ProgressView
                logs={logs}
                weeklyGoal={weeklyGoal}
                weekStart={weekStart}
                byMuscle={byMuscle}
                liftsLoading={liftsLoading}
                onOpenAdd={(group) => setLiftSheet({ mode: 'add', group })}
                fetchAllHistory={fetchAllHistory}
                onOpenLift={(lift) => setProgressLift(lift)}
                health={health}
                weightUnit={weightUnit}
                onShareWeek={() => setShareCard({ kind: 'week', date: toLocalDateString() })}
              />
            )}
            {tab === 'body' && (
              <BodyView health={health} stepGoal={dailyStepGoal} distanceUnit={distanceUnit} />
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
                onBack={() => {
                  setFocusGemini(false)
                  setTab(settingsFrom)
                }}
              />
            )}
            {tab === 'grind-age' && (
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
                onBack={() => setTab(grindAgeFrom)}
                onOpenSettings={() => {
                  setSettingsFrom('grind-age')
                  setTab('settings')
                }}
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

      <LiftProgressSheet
        lift={progressLift}
        fetchHistory={fetchHistory}
        onClose={() => setProgressLift(null)}
        onEdit={(lift) => {
          setProgressLift(null)
          setLiftSheet({ mode: 'edit', lift })
        }}
        onDelete={async (lift) => {
          await removeLift(lift.id)
          showToast('Lift removed')
          setProgressLift(null)
        }}
        onShare={(lift, history, targetId) =>
          setShareCard({ kind: 'pr', liftName: lift.exercise_name, history, targetId, unit: lift.unit })
        }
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
            // Keep progress sheet in sync if reopened
            setProgressLift(null)
          } else {
            await addLift(input)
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
                setProgressLift(null)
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

      <Toast
        message={toast?.msg ?? null}
        variant={toast?.variant}
        action={toast?.action}
        onDone={() => setToast(null)}
      />

      {/* Admin Panel — only for rkharmthant@gmail.com */}
      {isAdmin && adminPanelOpen && (
        <AdminPanel onClose={() => setAdminPanelOpen(false)} />
      )}
    </>
  )
}
