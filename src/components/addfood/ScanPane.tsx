import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useFoodApi } from '../../hooks/useFoodApi'
import { digitsOnly, isPlausibleBarcode } from '../../lib/addFood'
import { createCodeReader } from '../../lib/barcode'
import { FoodSearchError } from '../../lib/foods'
import type { NutrientHit } from '../../types/database'

type Props = {
  onFound: (hit: NutrientHit) => void
  /** Add by hand, with this barcode in the meal note */
  onManual: (barcode: string) => void
}

type Phase =
  | { kind: 'starting' }
  | { kind: 'scanning' }
  | { kind: 'blocked'; message: string }
  | { kind: 'looking'; code: string }
  | { kind: 'notfound'; code: string }
  | { kind: 'error'; message: string }

const SCAN_EVERY_MS = 220

function cameraProblem(e: unknown): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera access is off. Allow it in your browser settings to scan, or type the number below.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera found on this device. Type the number below instead.'
  if (name === 'NotReadableError') return 'The camera is busy in another app. Close it and try again, or type the number below.'
  return "Couldn't open the camera. Type the number below instead."
}

/** Point the camera at a barcode. Stops the camera the moment this unmounts. */
export function ScanPane({ onFound, onManual }: Props) {
  const api = useFoodApi()
  const codeId = useId()
  const video = useRef<HTMLVideoElement>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'starting' })
  const [attempt, setAttempt] = useState(0)
  const [typed, setTyped] = useState('')
  const lookupRun = useRef(0)

  const lookup = useCallback(
    async (code: string) => {
      const mine = ++lookupRun.current
      setPhase({ kind: 'looking', code })
      try {
        const hit = await api.lookupBarcode(code)
        if (mine === lookupRun.current) onFound(hit)
      } catch (e) {
        if (mine !== lookupRun.current) return
        if (e instanceof FoodSearchError && e.code === 'not_found') setPhase({ kind: 'notfound', code })
        else setPhase({ kind: 'error', message: e instanceof Error ? e.message : "Couldn't look that up. Try again." })
      }
    },
    [api, onFound],
  )

  useEffect(() => () => void (lookupRun.current += 1), [])

  // Switching apps or tabs: release the camera, and bring it back when the page is visible again
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden)
  useEffect(() => {
    const onVis = () => {
      setHidden(document.hidden)
      if (document.hidden) setPhase((p) => (p.kind === 'scanning' ? { kind: 'starting' } : p))
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // Camera and detection loop. Re-runs on "Scan again".
  const scanning = (phase.kind === 'starting' || phase.kind === 'scanning') && !hidden
  useEffect(() => {
    if (!scanning) return
    let cancelled = false
    let stream: MediaStream | null = null
    let timer = 0
    const stop = () => {
      window.clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      const el = video.current
      if (el) el.srcObject = null
      stream = null
    }
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('unsupported'), { name: 'NotFoundError' })
        const s = await api.openCamera()
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop())
          return
        }
        stream = s
        const el = video.current
        if (!el) return
        el.srcObject = s
        await el.play().catch(() => {})
        setPhase({ kind: 'scanning' })
        const reader = await createCodeReader()
        if (cancelled) return
        const tick = async () => {
          if (cancelled) return
          let code: string | null = null
          try {
            if (el.readyState >= 2) code = await reader.read(el)
          } catch {
            // A frame that can't be read is just skipped
          }
          if (cancelled) return
          if (code) {
            navigator.vibrate?.(30)
            stop()
            void lookup(code)
            return
          }
          timer = window.setTimeout(tick, SCAN_EVERY_MS)
        }
        void tick()
      } catch (e) {
        if (!cancelled) setPhase({ kind: 'blocked', message: cameraProblem(e) })
        stop()
      }
    })()
    return () => {
      cancelled = true
      stop()
    }
    // lookup is stable enough; re-running on it would restart the camera
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning, attempt, api])

  const typedOk = isPlausibleBarcode(typed)
  const showCamera = phase.kind === 'starting' || phase.kind === 'scanning' || phase.kind === 'looking'

  return (
    <div className="af-scan">
      {showCamera && (
        <div className="af-viewfinder" data-state={phase.kind}>
          <video ref={video} playsInline muted autoPlay aria-label="Camera view" />
          <span className="af-vf-corners" aria-hidden />
          {phase.kind === 'scanning' && <span className="af-vf-line" aria-hidden />}
          <p className="af-vf-caption t-footnote" role="status">
            {phase.kind === 'starting' && 'Starting the camera…'}
            {phase.kind === 'scanning' && 'Hold the barcode inside the frame'}
            {phase.kind === 'looking' && `Looking up ${phase.code}…`}
          </p>
        </div>
      )}

      {phase.kind === 'blocked' && (
        <div className="af-note af-note--camera" role="alert">
          <p className="t-headline">Camera unavailable</p>
          <p className="t-subhead">{phase.message}</p>
          <div className="af-note-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => (setPhase({ kind: 'starting' }), setAttempt((n) => n + 1))}>
              Try the camera again
            </button>
          </div>
        </div>
      )}

      {phase.kind === 'notfound' && (
        <div className="af-note" role="status">
          <p className="t-headline">Not in Open Food Facts yet</p>
          <p className="t-subhead">
            We couldn't find <span className="num">{phase.code}</span>. You can add it by hand and the code goes in the meal note.
          </p>
          <div className="af-note-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onManual(phase.code)}>
              Add by hand
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => (setPhase({ kind: 'starting' }), setAttempt((n) => n + 1))}>
              Scan another
            </button>
          </div>
        </div>
      )}

      {phase.kind === 'error' && (
        <div className="af-note af-note--error" role="alert">
          <p>{phase.message}</p>
          <div className="af-note-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => (setPhase({ kind: 'starting' }), setAttempt((n) => n + 1))}>
              Scan again
            </button>
          </div>
        </div>
      )}

      <form
        className="af-code-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (typedOk) void lookup(typed)
        }}
      >
        <div className="field">
          <label htmlFor={codeId}>{phase.kind === 'blocked' ? 'Barcode number' : 'Or type the barcode number'}</label>
          <div className="af-code-row">
            <input
              id={codeId}
              className="num"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              placeholder="e.g. 5000159484695"
              value={typed}
              onChange={(e) => setTyped(digitsOnly(e.target.value))}
            />
            <button type="submit" className="btn btn-ghost" disabled={!typedOk || phase.kind === 'looking'}>
              Look up
            </button>
          </div>
        </div>
        {typed.length > 0 && !typedOk && <p className="t-footnote af-quiet">Barcodes have 8, 12 or 13 digits.</p>}
      </form>
    </div>
  )
}
