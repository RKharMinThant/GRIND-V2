import { fmtInt } from '../../lib/nutritionUi'
import type { FoodHit } from '../../types/database'

/** One search or barcode result. */
export function HitRow({ hit, onPick, busy = false }: { hit: FoodHit; onPick: (h: FoodHit) => void; busy?: boolean }) {
  const per = hit.per100g
  const serving = hit.serving
  const packaged = hit.origin === 'off'
  const label = `${hit.name}${hit.brand ? `, ${hit.brand}` : ''}`
  return (
    <button
      type="button"
      className="list-row list-row--nav af-hit"
      onClick={() => onPick(hit)}
      disabled={busy}
      aria-busy={busy}
      aria-label={per ? `${label}, ${fmtInt(per.kcal)} calories per 100 grams` : `${label}, tap for nutrition`}
    >
      <span className="af-hit-main">
        <span className="af-hit-name">{hit.name}</span>
        {hit.brand && <span className="t-footnote af-hit-brand">{hit.brand}</span>}
        <span className="t-footnote af-hit-nums num">
          {per ? (
            <>
              {fmtInt(per.kcal)} kcal / 100 g
              {serving && ` · ${fmtInt((per.kcal * serving.grams) / 100)} kcal / ${serving.label}`}
            </>
          ) : busy ? (
            'Getting nutrition…'
          ) : (
            'Tap for nutrition'
          )}
        </span>
      </span>
      <span className="af-badge" data-kind={packaged ? 'packaged' : 'generic'}>
        {packaged ? 'Packaged' : 'Generic'}
      </span>
    </button>
  )
}

export function HitSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="list-group af-skeleton" role="status" aria-busy="true">
      <span className="sr-only">Searching</span>
      {Array.from({ length: rows }, (_, i) => (
        <div className="list-row af-skel-row" key={i} aria-hidden>
          <span className="af-skel-lines">
            <span className="af-skel" style={{ width: `${62 - (i % 3) * 12}%` }} />
            <span className="af-skel af-skel--sm" style={{ width: `${40 + (i % 2) * 14}%` }} />
          </span>
        </div>
      ))}
    </div>
  )
}
