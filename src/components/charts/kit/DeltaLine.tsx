import type { describeDelta } from './format'

/** The comparison line on a card or panel: glyph, change, baseline. No movement reads "— no change vs …". */
export function DeltaLine({ d }: { d: ReturnType<typeof describeDelta> }) {
  return (
    <span className={`dc-delta ${d.tone}`}>
      <span className="dc-glyph" aria-hidden>
        {d.glyph}
      </span>
      <span>{d.flat ? 'no change' : d.text}</span>
      <span className="dc-baseline">{d.baseline}</span>
    </span>
  )
}
