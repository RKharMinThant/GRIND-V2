import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  BRAND_KICKER,
  BRAND_LINES,
  BRAND_PITCH,
  DEVELOPER_NAME,
  DEVELOPER_URL,
} from '../lib/brand'
import type { ThemePreference } from '../lib/theme'
import { isSupabaseConfigured } from '../lib/supabase'
import { ThemeIconButton } from './ThemeControls'
import { Logo } from './brand/Logo'

type SignUpResult = { needsEmailConfirmation: boolean; email: string }

type Props = {
  onSignIn: (email: string, password: string) => Promise<void>
  onSignUp: (email: string, password: string, displayName?: string, inviteCode?: string) => Promise<SignUpResult>
  onResendConfirmation: (email: string) => Promise<void>
  authError: string | null
  clearError: () => void
  themePreference: ThemePreference
  resolvedTheme: 'light' | 'dark'
  onThemeCycle: () => void
}

export function AuthScreen({
  onSignIn,
  onSignUp,
  onResendConfirmation,
  authError,
  clearError,
  themePreference,
  resolvedTheme,
  onThemeCycle,
}: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null)
  const [resendStatus, setResendStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')

  // Pre-fill invite code from URL ?invite= param and switch to register tab
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const code = params.get('invite')
    if (code) {
      setInviteCode(code.trim())
      setMode('register')
    }
  }, [])

  const error = localError || authError

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setLocalError(null)
    clearError()

    if (mode === 'register') {
      if (password.length < 6) {
        setLocalError('Password must be at least 6 characters')
        return
      }
      if (password !== confirm) {
        setLocalError('Passwords do not match')
        return
      }
    }

    setBusy(true)
    try {
      if (mode === 'login') {
        await onSignIn(email.trim(), password)
      } else {
        const result = await onSignUp(email.trim(), password, displayName.trim() || undefined, inviteCode.trim() || undefined)
        if (result.needsEmailConfirmation) {
          setConfirmEmail(result.email)
          setResendStatus('idle')
          setPassword('')
          setConfirm('')
        }
      }
    } catch {
      // surfaced via authError
    } finally {
      setBusy(false)
    }
  }

  function switchMode(next: 'login' | 'register') {
    setMode(next)
    setLocalError(null)
    clearError()
    setConfirmEmail(null)
    setResendStatus('idle')
    // Clear invite code only when switching away from register (not when arriving)
    if (next === 'login') setInviteCode('')
  }

  function goToSignIn() {
    setMode('login')
    setConfirmEmail(null)
    setResendStatus('idle')
    setLocalError(null)
    clearError()
  }

  async function handleResend() {
    if (!confirmEmail) return
    setResendStatus('sending')
    clearError()
    setLocalError(null)
    try {
      await onResendConfirmation(confirmEmail)
      setResendStatus('sent')
    } catch {
      setResendStatus('error')
    }
  }

  const PROOF_CHIPS = ['Streaks', 'Lifts', 'Proof', 'Recovery'] as const

  return (
    <div className="auth-screen">
      <aside className="auth-brand">
        <div className="auth-brand-top">
          <div className="auth-brand-mark">
            <Logo height={34} />
          </div>
          <p className="auth-brand-kicker">{BRAND_KICKER}</p>
        </div>

        <div className="auth-brand-mid">
          <div className="auth-brand-rule" aria-hidden />
          <div className="auth-brand-quote">
            <p className="auth-brand-headline">
              {BRAND_LINES.map((line, i) => (
                <span
                  key={line}
                  className={`auth-brand-line${i === BRAND_LINES.length - 1 ? ' auth-brand-line--accent' : ''}`}
                >
                  {line}
                </span>
              ))}
            </p>
            <span className="auth-brand-sub">{BRAND_PITCH}</span>
          </div>
          <ul className="auth-proof-chips" aria-label="What you can track">
            {PROOF_CHIPS.map((chip) => (
              <li key={chip}>{chip}</li>
            ))}
          </ul>
        </div>

        <div className="auth-brand-credit">
          <Link to="/" className="auth-brand-home-link">
            ← Marketing site
          </Link>
          <span>
            Developed by{' '}
            <a
              href={DEVELOPER_URL}
              className="auth-credit-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              {DEVELOPER_NAME}
            </a>
          </span>
        </div>
      </aside>

      <div className="auth-form-side">
        <div className="auth-form-wrap">
          <div className="theme-auth-row">
            <Link to="/" className="auth-site-link">
              <svg viewBox="0 0 12 20" aria-hidden>
                <path d="M10 2 2 10l8 8" />
              </svg>
              Site
            </Link>
            <ThemeIconButton
              resolved={resolvedTheme}
              preference={themePreference}
              onCycle={onThemeCycle}
            />
          </div>
          {!isSupabaseConfigured && (
            <div className="config-banner">
              Supabase is not configured. Copy <code>.env.example</code> to <code>.env.local</code> and add
              your project URL + anon key.
            </div>
          )}

          <div className="auth-card">
            <div className="auth-logo-mobile">
              <Logo height={28} />
            </div>
            <div className="auth-card-head">
              <h1 className="auth-card-title">{mode === 'login' ? 'Welcome back' : 'Create account'}</h1>
              <p className="auth-tag">
                {mode === 'login'
                  ? 'Sign in to continue your journal.'
                  : 'Start logging sessions, lifts, and recovery.'}
              </p>
            </div>

            {confirmEmail ? (
              <div className="confirm-panel" role="status">
                <div className="confirm-icon" aria-hidden>
                  <svg viewBox="0 0 24 24">
                    <rect x="3" y="5" width="18" height="14" rx="2.5" />
                    <path d="m4 7.5 8 6 8-6" />
                  </svg>
                </div>
                <h2 className="confirm-title">Confirm your email</h2>
                <p className="confirm-body">
                  We sent a confirmation link to <strong className="confirm-email">{confirmEmail}</strong>.
                </p>
                <ol className="confirm-steps">
                  <li>Open your inbox (check spam if needed)</li>
                  <li>Click the confirmation link from Supabase</li>
                  <li>Return here and sign in</li>
                </ol>
                {error && <div className="auth-error">{error}</div>}
                {resendStatus === 'sent' && (
                  <div className="confirm-success">Confirmation email resent. Check your inbox again.</div>
                )}
                <button type="button" className="btn btn-primary btn-full btn-lg" onClick={goToSignIn}>
                  I confirmed — sign in
                </button>
                <button
                  type="button"
                  className="auth-link"
                  onClick={() => void handleResend()}
                  disabled={resendStatus === 'sending'}
                >
                  {resendStatus === 'sending' ? 'Sending…' : 'Resend confirmation email'}
                </button>
                <p className="auth-switch">
                  Wrong address?{' '}
                  <button type="button" className="auth-link auth-link--inline" onClick={() => switchMode('register')}>
                    Create account again
                  </button>
                </p>
              </div>
            ) : (
              <>
                {error && <div className="auth-error">{error}</div>}

                {mode === 'register' && !inviteCode ? (
                  /* ── Invite gate: no form until a valid link is used ── */
                  <div className="invite-gate">
                    <div className="invite-gate-icon" aria-hidden>
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </div>
                    <h2 className="invite-gate-title">Invite only</h2>
                    <p className="invite-gate-body">
                      Registration is closed to the public. You need a personal invite link from the admin to create an account.
                    </p>
                    <button
                      type="button"
                      className="auth-link"
                      onClick={() => switchMode('login')}
                    >
                      Back to sign in
                    </button>
                  </div>
                ) : (
                  <form className="auth-form" onSubmit={handleSubmit}>
                    <div className="list-group">
                      {mode === 'register' && (
                        <label className="list-row auth-row" htmlFor="displayName">
                          <span className="auth-row-label">Name</span>
                          <input
                            id="displayName"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            placeholder="How you show up"
                            autoComplete="nickname"
                          />
                        </label>
                      )}

                      <label className="list-row auth-row" htmlFor="email">
                        <span className="auth-row-label">Email</span>
                        <input
                          id="email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@email.com"
                          autoComplete="email"
                          required
                        />
                      </label>

                      <label className="list-row auth-row" htmlFor="password">
                        <span className="auth-row-label">Password</span>
                        <input
                          id="password"
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={mode === 'register' ? 'min 6 characters' : 'Required'}
                          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                          required
                          minLength={6}
                        />
                      </label>

                      {mode === 'register' && (
                        <label className="list-row auth-row" htmlFor="confirm">
                          <span className="auth-row-label">Confirm</span>
                          <input
                            id="confirm"
                            type="password"
                            value={confirm}
                            onChange={(e) => setConfirm(e.target.value)}
                            placeholder="repeat password"
                            autoComplete="new-password"
                            required
                          />
                        </label>
                      )}
                    </div>

                    <button
                      type="submit"
                      className="btn btn-primary btn-full btn-lg"
                      disabled={busy}
                    >
                      {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
                    </button>
                  </form>
                )}

                {!(mode === 'register' && !inviteCode) && (
                  <p className="auth-switch">
                    {mode === 'login' ? 'Have an invite?' : 'Already have an account?'}{' '}
                    <button
                      type="button"
                      className="auth-link auth-link--inline"
                      onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                    >
                      {mode === 'login' ? 'Create account' : 'Sign in'}
                    </button>
                  </p>
                )}

                <div className="auth-footer">Private logs · photo proof · streaks that stick.</div>
                <div className="auth-credit-mobile">
                  Developed by{' '}
                  <a
                    href={DEVELOPER_URL}
                    className="auth-credit-link"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {DEVELOPER_NAME}
                  </a>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
