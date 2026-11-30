import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { verifyGeminiKey } from '../lib/mealScan'

export type GeminiKeyStatus = { has_key: boolean; last4: string | null; updated_at: string | null }

/** Gemini keys start with AIza. Mirrors set_gemini_key. */
export const GEMINI_KEY_FORMAT_MESSAGE = "That doesn't look like a Gemini API key. It starts with AIza."
export const looksLikeGeminiKey = (k: string): boolean => /^AIza[A-Za-z0-9_-]{26,76}$/.test(k.trim())

export type SaveKeyResult = {
  /** The key is stored (it stays stored even when the check fails) */
  saved: boolean
  /** Null when the key was checked and works */
  error: string | null
}

/**
 * The user's own Gemini key for meal photo scans. The key itself is write-only: the server
 * only ever tells us whether one is set, its last four characters and when it changed.
 * `override` skips the network (design preview, no session).
 */
export function useGeminiKey(override?: GeminiKeyStatus) {
  const [status, setStatus] = useState<GeminiKeyStatus | null>(override ?? null)
  const [loading, setLoading] = useState(!override)
  const [error, setError] = useState(false)

  const refresh = useCallback(async () => {
    if (override) {
      setStatus(override)
      setLoading(false)
      return
    }
    const { data, error: rpcError } = await supabase.rpc('gemini_key_status')
    const row = Array.isArray(data) ? data[0] : data
    if (!rpcError && row) {
      setStatus({ has_key: Boolean(row.has_key), last4: row.last4 ?? null, updated_at: row.updated_at ?? null })
      setError(false)
    } else {
      setError(true)
    }
    setLoading(false)
  }, [override])

  useEffect(() => {
    void refresh()
  }, [refresh])

  /** Stores the key, then makes one tiny Gemini call to check it. */
  const save = useCallback(
    async (key: string): Promise<SaveKeyResult> => {
      if (override) return { saved: true, error: null }
      const { error } = await supabase.rpc('set_gemini_key', { p_key: key })
      if (error) {
        return {
          saved: false,
          error: error.code === '22023' ? GEMINI_KEY_FORMAT_MESSAGE : "Couldn't save the key. Try again.",
        }
      }
      await refresh()
      return { saved: true, error: await verifyGeminiKey() }
    },
    [override, refresh],
  )

  const remove = useCallback(async (): Promise<string | null> => {
    if (override) return null
    const { error } = await supabase.rpc('clear_gemini_key')
    if (error) return "Couldn't remove the key. Try again."
    setStatus({ has_key: false, last4: null, updated_at: null })
    await refresh()
    return null
  }, [override, refresh])

  return { status, loading, error, save, remove, refresh }
}
