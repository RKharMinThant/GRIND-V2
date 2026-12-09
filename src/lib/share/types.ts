export type CardKind = 'workout' | 'pr' | 'week' | 'age'
/** Photo: the log photo behind the card (pure black without one). Sticker: transparent PNG. */
export type CardStyle = 'photo' | 'sticker'

export type Stat = { label: string; value: string; unit?: string }

export type WeekDay = { letter: string; trained: boolean; future: boolean }

export type WorkoutCardData = {
  kind: 'workout'
  title: string
  /** Focus areas and type, e.g. "Chest · Shoulders · Strength" */
  subtitle: string | null
  dateLabel: string
  duration: string | null
  avgHr: string | null
  calories: string | null
  protein: string | null
  creatine: string | null
  streak: number
}

export type PrCardData = {
  kind: 'pr'
  liftName: string
  /** Hero number, e.g. "140" */
  weight: string
  /** "KG" or "LB" */
  unit: string
  reps: string
  /** "+5 kg vs previous best", "First record" */
  chip: string
  dateLabel: string
}

export type WeekCardData = {
  kind: 'week'
  sessions: number
  goal: number
  rangeLabel: string
  /** The week holds today */
  current: boolean
  /** Monday-or-Sunday first, as the user's week starts */
  days: WeekDay[]
  /** Total logged training time, "4h 35m"; null when none logged */
  time: string | null
  /** null when the week is not the current one (a streak is only true today) */
  streak: number | null
  volume: string | null
  volumeUnit: string
  prs: number
  /** Average over days with food logged; null when none */
  protein: string | null
  kcal: string | null
}

export type AgeCardData = {
  kind: 'age'
  grindAge: string
  realAge: string
  /** "1.6" */
  gap: string
  direction: 'younger' | 'older' | 'same'
  /** The app's own ±0.5 year rule: accent = clearly younger, danger = clearly older, activity = level */
  tone: 'accent' | 'danger' | 'activity'
  /** "1.6 years younger" */
  gapLabel: string
  history: number[]
  dateLabel: string
}

export type CardData = WorkoutCardData | PrCardData | WeekCardData | AgeCardData

export type CardOptions = {
  /** Workout: leave out heart rate and calories */
  hideHealth?: boolean
  /** Week: leave out food averages */
  hideFood?: boolean
  /** GRIND Age: leave out real age, show only the difference */
  hideRealAge?: boolean
}
