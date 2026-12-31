import { create } from 'zustand'

/** So long nobody has to touch anything before the app says what happened meanwhile. */
export const LONG = 30 * 60_000
/** Since when nobody was here, or null when that is not long enough to be told about. */
export const awaySince = (last: number | null, now: number): number | null => (last !== null && last <= now && now - last >= LONG ? last : null)

const KEY = 'here-last'
/** `since`: when the user left, from the moment they are back until they have seen what happened. */
export const useGone = create<{ since: string | null }>(() => ({ since: null }))
export const seenAll = (): void => useGone.setState({ since: null })

/** Somebody is here when they touch something, not when the window is only open. */
export function watchHere(now: () => number = Date.now): void {
  const touch = (): void => {
    const at = now(), last = Number(localStorage.getItem(KEY)) || null, left = awaySince(last, at)
    // Who comes back twice without looking still sees all of it.
    if (left !== null) useGone.setState((s) => ({ since: s.since ?? new Date(left).toISOString() }))
    if (last === null || at < last || at - last > 15_000) localStorage.setItem(KEY, String(at))
  }
  for (const name of ['pointerdown', 'pointermove', 'keydown', 'focus']) addEventListener(name, touch, { capture: true, passive: true })
  if (document.visibilityState === 'visible' && document.hasFocus()) touch()
}
