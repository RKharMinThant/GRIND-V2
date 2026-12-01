import { useEffect, useRef, useState } from 'react'
import { cleanNumberInput, fmtNum, toNum } from '../../lib/session'

type Props = {
  /** Accessible name, e.g. "Set 2 weight, kg" */
  label: string
  value: string
  onChange: (v: string) => void
  step: number
  /** Decimal keypad for weights, integer keypad for reps */
  decimal?: boolean
  placeholder?: string
  id?: string
  /** Lower and upper bound for the buttons (the field itself is not clamped while typing) */
  min?: number
  max?: number
}

/** − [number] + with 44px targets. The field takes typed values; the buttons nudge by `step`. */
export function Stepper({ label, value, onChange, step, decimal = false, placeholder, id, min = 0, max = Infinity }: Props) {
  function nudge(dir: 1 | -1) {
    const next = Math.min(max, Math.max(min, toNum(value) + dir * step))
    onChange(next > 0 ? fmtNum(next) : '')
  }
  const unitFree = label.replace(/,.*$/, '')
  return (
    <div className="sstep">
      <button type="button" className="sstep-btn" aria-label={`Decrease ${unitFree}`} onClick={() => nudge(-1)}>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M6 12h12" />
        </svg>
      </button>
      <input
        id={id}
        className="sstep-input num"
        type="text"
        inputMode={decimal ? 'decimal' : 'numeric'}
        enterKeyHint="done"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label={label}
        placeholder={placeholder ?? '0'}
        value={value}
        onChange={(e) => onChange(cleanNumberInput(e.target.value, decimal))}
        onFocus={(e) => e.currentTarget.select()}
      />
      <button type="button" className="sstep-btn" aria-label={`Increase ${unitFree}`} onClick={() => nudge(1)}>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M12 6v12M6 12h12" />
        </svg>
      </button>
    </div>
  )
}

/** A whole-number field (sets, reps) that commits only valid values, so typing "1" on the way to "12" is fine. */
export function CountStepper({ label, value, min = 1, max = 99, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(String(value))
  }, [value])
  return (
    <div
      onFocus={() => {
        focused.current = true
      }}
      onBlur={() => {
        focused.current = false
        setText(String(value))
      }}
    >
      <Stepper
        label={label}
        value={text}
        step={1}
        min={min}
        max={max}
        onChange={(t) => {
          setText(t)
          const n = Number(t)
          if (t !== '' && n >= min && n <= max) onChange(n)
        }}
      />
    </div>
  )
}
