import type { CardData, CardOptions, CardStyle } from './types'

/**
 * Identity of one rendered PNG: everything that changes the pixels. A saved/shared/copied blob is
 * only valid while its key equals the key of what is on screen.
 */
export function renderKey(i: {
  data: CardData | null
  style: CardStyle
  size: string
  options: CardOptions
  /** Changes whenever a different photo is loaded; ignored unless the style is photo */
  photo: number
}): string {
  if (!i.data) return ''
  const o = i.options
  return JSON.stringify([i.data, i.style, i.size, !!o.hideHealth, !!o.hideFood, !!o.hideRealAge, i.style === 'photo' ? i.photo : 0])
}

/** True when `blobKey` describes exactly what is current and nothing is mid-render or errored. */
export function isShareReady(s: { blobKey: string | null; key: string; rendering: boolean; dataError: boolean; renderError: boolean }): boolean {
  return s.key !== '' && s.blobKey === s.key && !s.rendering && !s.dataError && !s.renderError
}
