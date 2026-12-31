import { colours, groundOf, THEME, themeOf, type Theme } from '@app/shared'
import { tongue } from './lang.ts'
import { useApp } from './store.ts'

/** Puts the theme on the whole page. It is kept beside the page too, so the very first picture after a start has the right colours, long before the service answers. */
const KEPT = 'look', day = matchMedia('(prefers-color-scheme: light)')
let worn: Theme = THEME
const heard = new Set<() => void>()
/** For what is drawn by hand and can't use the variables: the terminal, the ring of a talk. */
export function onLook(run: () => void): () => void { heard.add(run); return () => { heard.delete(run) } }
/** One of the variables as it is now. */
export const colour = (name: string): string => { const root = document.documentElement; /* While colours blend, the computed one is still on its way. */ return (root.style.getPropertyValue(`--${name}`) || getComputedStyle(root).getPropertyValue(`--${name}`)).trim() }
/** The look that is on the page now. While a new one opens, the settings still hold the old one. */
export const wornNow = (): Theme => worn
/** Whether Windows is set to light. */
export const isDay = (): boolean => day.matches

// Only a colour that the page knows as one can go over into another. What is mixed from them follows by itself.
const PLAIN = Object.entries(colours(THEME)).filter(([, value]) => value.startsWith('#')), BLEND = PLAIN.map(([name]) => `${name} 0.45s ease`).join(', ')
for (const [name, value] of PLAIN) try { CSS.registerProperty({ name, syntax: '<color>', inherits: true, initialValue: value }) } catch { /* Known already, or an old engine: then it changes at once. */ }
let blends: ReturnType<typeof setTimeout> | undefined
/** `soft`: the old colours go over into the new ones. */
export function wear(theme: Theme, soft = false): void {
  worn = theme
  const root = document.documentElement, all = colours(theme, day.matches), light = groundOf(theme, day.matches).light
  // Each by its name: with "all" the engine leaves such colours out.
  if (soft) { root.style.transition = BLEND; clearTimeout(blends); blends = setTimeout(() => root.style.removeProperty('transition'), 600) }
  for (const [name, value] of Object.entries(all)) root.style.setProperty(name, value)
  root.style.colorScheme = light ? 'light' : 'dark'
  root.dataset.ground = light ? 'light' : 'dark'
  root.toggleAttribute('data-at-once', !theme.fades)
  try { localStorage.setItem(KEPT, JSON.stringify(theme)) } catch { /* Then the first picture is the usual one. */ }
  window.bridge.look({ colours: all, light, accent: all['--flame']!, language: tongue() })
  for (const run of heard) run()
}
export function followLook(): void {
  let kept: Partial<Theme> | null = null
  try { kept = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Partial<Theme> | null } catch { /* As it comes. */ }
  wear(themeOf(kept))
  day.addEventListener('change', () => wear(worn, true))
  // What drifts in the background stands still while the window isn't in use.
  const here = (): void => { document.documentElement.toggleAttribute('data-away', !document.hasFocus()) }
  addEventListener('focus', here); addEventListener('blur', here); here()
  useApp.subscribe((now, before) => { if (now.settings && now.settings.theme !== before.settings?.theme) { const next = themeOf(now.settings.theme); if (JSON.stringify(next) !== JSON.stringify(worn)) wear(next, !!before.settings) } })
}
