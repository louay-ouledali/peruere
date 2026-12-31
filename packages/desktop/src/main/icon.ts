import { join } from 'node:path'
import { app, nativeImage, nativeTheme, screen, systemPreferences, type BrowserWindow, type NativeImage } from 'electron'
import { ALONE, Turn } from './turn.ts'

const CELL = 96, ACROSS = 8
/** The red the icons in resources are made with: Crimson as the logo wears it on black. source/logo/taskbar-2.mjs makes them. */
const OWN = '#d41836', OWN_RED = parseInt(OWN.slice(1, 3), 16)
const file = (name: string): string => join(app.getAppPath(), 'resources', name)
/** The icon a window starts with. On Windows it has no background. */
export const firstIcon = (): string => file(process.platform === 'win32' ? 'icon.ico' : 'icon.png')

/** The red of the logo in another colour. Only what is red changes, by how red it is, so the letter and every soft edge stay as they are. */
export function tinted(image: NativeImage, accent: string): NativeImage {
  if (accent === OWN) return image
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16)) as [number, number, number], { width, height } = image.getSize(), px = image.toBitmap()
  for (let i = 0; i < px.length; i += 4) {
    const red = px[i + 2]!, rest = Math.max(px[i]!, px[i + 1]!)
    if (red <= rest) continue
    const how = Math.min(1, Math.max(0, ((red - rest) / red - 0.22) / 0.4)), k = red / OWN_RED
    if (!how) continue
    px[i] = Math.min(255, px[i]! + (b * k - px[i]!) * how); px[i + 1] = Math.min(255, px[i + 1]! + (g * k - px[i + 1]!) * how); px[i + 2] = Math.min(255, red + (r * k - red) * how)
  }
  return nativeImage.createFromBitmap(px, { width, height })
}
/** The logo in the Windows taskbar. While something loads, its ring turns there as it does in the window. Gives back the switch for it, and one for its colour. */
export function movingIcon(window: BrowserWindow): { turn: (loading: boolean) => void; wear: (accent: string) => void } {
  if (process.platform !== 'win32') return { turn: () => {}, wear: () => {} }
  const turn = new Turn(systemPreferences.getAnimationSettings().prefersReducedMotion)
  let pictures: NativeImage[] = [], shown = -1, accent = OWN, timer: NodeJS.Timeout | null = null
  const draw = (): void => {
    const n = turn.at(Date.now())
    if (n !== shown) window.setIcon(pictures[shown = n]!)
    if (n === ALONE && timer) { clearInterval(timer); timer = null }
  }
  /** Cut to the size the taskbar draws, so Windows has nothing to blur. The letter is dark on a light taskbar. */
  const cut = (): void => {
    const sheet = tinted(nativeImage.createFromPath(file(nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? 'ring-on-dark.png' : 'ring-on-light.png')), accent), size = Math.round(24 * screen.getPrimaryDisplay().scaleFactor)
    pictures = Array.from({ length: ALONE + 1 }, (_, i) => sheet.crop({ x: (i % ACROSS) * CELL, y: Math.floor(i / ACROSS) * CELL, width: CELL, height: CELL }).resize({ width: size, height: size, quality: 'best' }))
    shown = -1
    draw()
  }
  cut()
  nativeTheme.on('updated', cut)
  screen.on('display-metrics-changed', cut)
  window.once('closed', () => { if (timer) clearInterval(timer); timer = null; nativeTheme.off('updated', cut); screen.off('display-metrics-changed', cut) })
  return { turn: (loading) => { if (window.isDestroyed()) return; turn.set(loading, Date.now()); timer ??= setInterval(draw, 50) }, wear: (next) => { if (window.isDestroyed() || next === accent) return; accent = next; cut() } }
}
