import { useSyncExternalStore } from 'react'

// How many bottom sheets / dialogs are mounted right now. Sheet.tsx bumps it; anything that
// should pause while a sheet is up (the inline camera, say) reads it.
let count = 0
const listeners = new Set<() => void>()

export function registerOpenSheet(): () => void {
  count += 1
  listeners.forEach((l) => l())
  let done = false
  return () => {
    if (done) return
    done = true
    count -= 1
    listeners.forEach((l) => l())
  }
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** True while any Sheet is open. */
export function useAnySheetOpen(): boolean {
  return useSyncExternalStore(subscribe, () => count > 0, () => false)
}
