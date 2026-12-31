/** A desktop window can keep its page running even while minimized. */
export const windowShown = (): boolean => window.bridge?.shown?.now() ?? !document.hidden

export function onWindowShown(run: () => void): () => void {
  if (window.bridge?.shown) return window.bridge.shown.onChange(run)
  document.addEventListener('visibilitychange', run)
  return () => document.removeEventListener('visibilitychange', run)
}
