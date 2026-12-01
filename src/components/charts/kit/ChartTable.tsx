import { useMemo } from 'react'
import type { Bucket, Marker, Series } from '../../../lib/metrics/types'
import { formatBucketDate, formatValue, toDay } from './format'

type Props = { series: Series[]; bucket: Bucket; markers?: Marker[]; locale?: string; id?: string }

/** Accessible data table equivalent of a chart. Newest first. */
export function ChartTable({ series, bucket, markers = [], locale, id }: Props) {
  const rows = useMemo(() => {
    const maps = series.map((s) => new Map(s.points.map((p) => [p.date, p.value] as const)))
    const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort((a, b) => b.localeCompare(a))
    return dates.map((d) => ({
      date: d,
      vals: maps.map((m) => m.get(d) ?? null),
      marks: markers.filter((mk) => toDay(mk.date) === toDay(d)).map((mk) => mk.label),
    }))
  }, [series, markers])
  const hasMarks = rows.some((r) => r.marks.length)

  return (
    <div className="tc-table-wrap" id={id} tabIndex={0} role="region" aria-label="Chart data table">
      <table className="tc-table">
        <thead>
          <tr>
            <th scope="col">{bucket === 'week' ? 'Week' : 'Date'}</th>
            {series.map((s) => (
              <th key={s.id} scope="col" className="num">
                {s.label}
                {s.unit ? ` (${s.unit})` : ''}
              </th>
            ))}
            {hasMarks && <th scope="col">Note</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.date}>
              <th scope="row">{formatBucketDate(r.date, bucket, locale).replace(/^Week of /, '')}</th>
              {r.vals.map((v, i) => (
                <td key={series[i].id} className="num">
                  {v == null ? '—' : formatValue(v, '', undefined, locale)}
                </td>
              ))}
              {hasMarks && <td>{r.marks.join(', ')}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
