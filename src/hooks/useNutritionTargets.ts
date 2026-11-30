import { useCallback, useEffect, useMemo, useState } from 'react'
import { useBodySection } from '../health/useBodySection'
import type { HealthState } from '../health/useHealth'
import { burnBonus, resolveTargets, splitBurns, type BurnBonus, type MissingField, type Targets } from '../lib/nutrition'
import { supabase } from '../lib/supabase'
import { useToday } from './useToday'
import type { Profile } from '../types/database'

export type NutritionTargetsState = {
  /** null until every needed input is set (see `missing`) */
  targets: Targets | null
  mode: 'auto' | 'custom'
  /** Calories added to today's target for unusual Fitbit activity; 0 when off, unavailable or not earned */
  bonus: number
  /** Why the bonus is what it is (median, threshold, or a reason when 0) */
  burn: BurnBonus | null
  /** Profile columns still needed for auto targets; weight_kg means "add a body weight" */
  missing: MissingField[]
  latestWeightKg: number | null
  /** Weight or the Fitbit bonus is still loading; the targets may change when it lands */
  loading: boolean
  /** The weight couldn't be read, so targets can't be trusted (not the same as "no weight yet") */
  error: string | null
  /** Re-reads the latest body weight (call after the user logs one) */
  refreshWeight: () => Promise<void>
}

/**
 * Today's calorie and protein targets from the profile and the latest body weight, plus the burn
 * bonus when it is switched on and Fitbit is connected.
 */
export function useNutritionTargets(
  userId: string | undefined,
  profile: Profile | null,
  health: HealthState,
): NutritionTargetsState {
  const today = useToday()
  const [weight, setWeight] = useState<number | null>(null)
  const [weightLoading, setWeightLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [timedOut, setTimedOut] = useState(false)

  const refreshWeight = useCallback(async () => {
    if (!userId) {
      setWeight(null)
      setWeightLoading(false)
      return
    }
    const { data, error: err } = await supabase
      .from('body_measurements')
      .select('weight_kg')
      .eq('user_id', userId)
      .order('measured_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
    if (err) {
      // Keep any weight we already had; just say it couldn't be refreshed
      setError("Couldn't load your body weight")
    } else {
      setError(null)
      setWeight(data?.[0] ? Number(data[0].weight_kg) : null)
    }
    setWeightLoading(false)
  }, [userId])

  useEffect(() => {
    void refreshWeight()
  }, [refreshWeight])

  // A weight logged elsewhere (another screen, an agent) shows up when the app comes back
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshWeight()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refreshWeight])

  // Fitbit's last 30 days of daily totals; the section loads itself only when connected
  const activity = useBodySection(health, 'activity')
  const wantsBonus = profile?.burn_bonus_enabled !== false && health.isConnected

  // The bonus changes the calorie target, so hold the card until Fitbit has answered (or failed, or taken too long)
  const bonusPending = wantsBonus && !activity.data && !activity.error && !timedOut
  useEffect(() => {
    if (!bonusPending) return
    const t = window.setTimeout(() => setTimedOut(true), 8000)
    return () => window.clearTimeout(t)
  }, [bonusPending])

  const resolved = useMemo(
    () => (profile ? resolveTargets(profile, weight, today) : { targets: null, mode: 'auto' as const, missing: [] as MissingField[] }),
    [profile, weight, today],
  )

  const burn = useMemo<BurnBonus | null>(() => {
    if (!wantsBonus || !activity.data) return null
    const { todayKcal, past } = splitBurns(activity.data, today)
    return burnBonus(todayKcal, past)
  }, [wantsBonus, activity.data, today])

  return {
    targets: resolved.targets,
    mode: resolved.mode,
    bonus: burn?.bonus ?? 0,
    burn,
    missing: resolved.missing,
    latestWeightKg: weight,
    loading: weightLoading || bonusPending,
    error,
    refreshWeight,
  }
}
