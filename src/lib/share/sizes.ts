/** Share card canvas sizes. Story keeps key content out of the strips Instagram covers with its own UI. */
export type CardSizeId = 'story' | 'post' | 'square'

export type CardSize = {
  id: CardSizeId
  label: string
  width: number
  height: number
  /** Distance from the top that key content stays below */
  safeTop: number
  /** Distance from the bottom that key content stays above */
  safeBottom: number
}

export const CARD_SIZES: Record<CardSizeId, CardSize> = {
  story: { id: 'story', label: 'Story', width: 1080, height: 1920, safeTop: 250, safeBottom: 340 },
  post: { id: 'post', label: 'Post', width: 1080, height: 1350, safeTop: 84, safeBottom: 84 },
  square: { id: 'square', label: 'Square', width: 1080, height: 1080, safeTop: 84, safeBottom: 84 },
}

export const CARD_SIZE_IDS: CardSizeId[] = ['story', 'post', 'square']

/** Side margin on every size */
export const SIDE_MARGIN = 72
