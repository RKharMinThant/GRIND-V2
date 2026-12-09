// Dev-only: every share card kind x style x size drawn from fixture data, plus the sheet.
import { useEffect, useMemo, useState } from 'react'
import { ShareCardSheet, type ShareTarget } from '../components/ShareCardSheet'
import { buildAgeCard, buildPrCard, buildWeekCard, buildWorkoutCard } from '../lib/share/cardData'
import type { DrawableImage } from '../lib/share/canvas'
import { renderCardPng } from '../lib/share/render'
import { CARD_SIZES, CARD_SIZE_IDS } from '../lib/share/sizes'
import type { CardData, CardOptions, CardStyle } from '../lib/share/types'
import * as fx from './fixtures'

/** A gradient "photo" with a few shapes, so cover-fit and the scrim have something to work on. */
function fixturePhoto(): DrawableImage {
  const c = document.createElement('canvas')
  c.width = 1200
  c.height = 1600
  const g = c.getContext('2d')!
  const bg = g.createLinearGradient(0, 0, 1200, 1600)
  bg.addColorStop(0, '#3a6ea5')
  bg.addColorStop(0.5, '#c9a66b')
  bg.addColorStop(1, '#2b2d42')
  g.fillStyle = bg
  g.fillRect(0, 0, 1200, 1600)
  g.fillStyle = 'rgba(255,255,255,0.35)'
  g.beginPath()
  g.arc(820, 520, 260, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = 'rgba(0,0,0,0.25)'
  g.fillRect(0, 1100, 1200, 500)
  return c
}

const SESSION = fx.logs.find((l) => l.workout !== 'Rest' && l.notes) ?? fx.logs[0]
const HEALTH_LOG = { ...SESSION, avg_hr: 138, calories_kcal: 612, max_hr: 171 }
const LONG_LOG = { ...HEALTH_LOG, workout: 'Upper Body Hypertrophy and Mobility Finisher' }
const lift = fx.lifts[0]
const liftHistory = fx.liftHistory.filter((h) => h.lift_id === lift.id)

const meals = fx.foodWeekMeals

function useCards(): { label: string; data: CardData; options?: CardOptions; photo?: boolean }[] {
  return useMemo(() => {
    const week = buildWeekCard({
      logs: fx.logs,
      date: new Date().toISOString().slice(0, 10),
      weekStart: fx.profile.weekStart,
      weeklyGoal: fx.profile.weeklyGoal,
      streak: fx.stats.current,
      history: fx.liftHistory,
      unit: 'kg',
      meals,
    })
    const out: { label: string; data: CardData; options?: CardOptions; photo?: boolean }[] = [
      { label: 'workout', data: buildWorkoutCard(HEALTH_LOG, fx.stats.current)!, photo: true },
      { label: 'workout long name, no health', data: buildWorkoutCard({ ...LONG_LOG, avg_hr: null, calories_kcal: null }, 1)!, photo: true },
      { label: 'pr', data: buildPrCard({ liftName: lift.exercise_name, history: liftHistory, unit: 'kg' })! },
      { label: 'week', data: week },
      { label: 'week, no food', data: week, options: { hideFood: true } },
      { label: 'age', data: buildAgeCard(fx.grindAgeData) },
      { label: 'age, real age hidden', data: buildAgeCard(fx.grindAgeData), options: { hideRealAge: true } },
    ]
    return out
  }, [])
}

function Cell({ data, options, style, sizeId, photo }: { data: CardData; options?: CardOptions; style: CardStyle; sizeId: keyof typeof CARD_SIZES; photo: DrawableImage | null }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let off = false
    let made: string | null = null
    void renderCardPng(CARD_SIZES[sizeId], style, data, options, photo).then((b) => {
      if (off) return
      made = URL.createObjectURL(b)
      setUrl(made)
    })
    return () => {
      off = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [data, options, style, sizeId, photo])
  const s = CARD_SIZES[sizeId]
  return (
    <div
      data-sticker={style === 'sticker'}
      className="share-preview"
      style={{ aspectRatio: `${s.width} / ${s.height}`, height: sizeId === 'story' ? 460 : sizeId === 'post' ? 368 : 294 }}
    >
      {url && <img src={url} alt="" className="share-img" />}
    </div>
  )
}

export function ShareGallery() {
  const cards = useCards()
  const photo = useMemo(fixturePhoto, [])
  const styles: { id: CardStyle; label: string; photo: boolean }[] = [
    { id: 'photo', label: 'photo', photo: true },
    { id: 'photo', label: 'no photo', photo: false },
    { id: 'sticker', label: 'sticker', photo: false },
  ]
  return (
    <div style={{ padding: 16, background: 'var(--bg)', color: 'var(--text)' }}>
      {cards.map((c) => (
        <section key={c.label} style={{ marginBottom: 40 }}>
          <h2 style={{ margin: '0 0 12px' }}>{c.label}</h2>
          {styles
            .filter((s) => !s.photo || c.photo)
            .map((st) => (
              <div key={st.label} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
                <b style={{ width: 72 }}>{st.label}</b>
                {CARD_SIZE_IDS.map((sz) => (
                  <Cell key={sz} data={c.data} options={c.options} style={st.id} sizeId={sz} photo={st.photo ? photo : null} />
                ))}
              </div>
            ))}
        </section>
      ))}
    </div>
  )
}

const noHistory = async () => fx.liftHistory
const noMeals = async () => meals

/** The sheet over a blank page. &kind=workout|workout-nophoto|pr|week|age */
export function ShareSheetPreview() {
  const kind = new URLSearchParams(window.location.search).get('kind') ?? 'workout'
  const [target, setTarget] = useState<ShareTarget | null>(() => {
    if (kind === 'pr') return { kind: 'pr', liftName: lift.exercise_name, history: liftHistory }
    if (kind === 'week') return { kind: 'week', date: new Date().toISOString().slice(0, 10) }
    if (kind === 'age') return { kind: 'age', data: fx.grindAgeData }
    return { kind: 'workout', log: kind === 'workout-nophoto' ? HEALTH_LOG : { ...HEALTH_LOG, photo_path: 'demo/photo.jpg' } }
  })
  return (
    <ShareCardSheet
      target={target}
      onClose={() => setTarget(null)}
      weightUnit="kg"
      weekStart={fx.profile.weekStart}
      weeklyGoal={fx.profile.weeklyGoal}
      streak={fx.stats.current}
      logs={fx.logs}
      fetchAllHistory={noHistory}
      fetchWeekMeals={noMeals}
      loadPhoto={async () => fixturePhoto()}
    />
  )
}
