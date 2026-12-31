import '@fontsource-variable/inter/wght.css'
import './bar.css'
import type { DictateBridge } from '../../../../preload/dictate.ts'
import { stroke } from '../stroke.ts'

/** The bar while somebody dictates into another program: the same two strokes as in the app, moved by the voice. */
const bridge = (window as unknown as { dictate: DictateBridge }).dictate, at = (id: string): HTMLElement => document.getElementById(id)!, box = document.querySelector('.dictate')!
let state = 'idle', loud = 0, shown = 0, t = 0, last = 0, since = 0
const still = matchMedia('(prefers-reduced-motion: reduce)').matches
bridge.onLook((all) => { for (const [name, value] of Object.entries(all)) document.documentElement.style.setProperty(name, value) })
bridge.onLoud((l) => { loud = l })
bridge.onNow((now) => {
  if (now.state === 'listening' && state !== 'listening') since = Date.now()
  state = now.state; loud = 0; box.classList.toggle('problem', !!now.problem)
  at('says').textContent = now.problem ?? (state === 'writing' ? 'Writing' : '0:00')
})
let frame: number | undefined
const draw = (now: number): void => {
  const by = Math.min(60, now - last) / 1_000, want = state === 'writing' ? 0.18 : Math.min(1, loud)
  last = now; shown += (want - shown) * Math.min(1, by * (want > shown ? 16 : 5)); if (!still) t += by * (1 + shown * 1.6)
  at('second').setAttribute('d', stroke(t, shown, 1)); at('first').setAttribute('d', stroke(t, shown, 0))
  if (state === 'listening') { const s = Math.floor((Date.now() - since) / 1_000), text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (at('says').textContent !== text) at('says').textContent = text }
  frame = requestAnimationFrame(draw)
}
bridge.onShown((visible) => {
  if (visible && frame === undefined) { last = performance.now(); frame = requestAnimationFrame(draw) }
  if (!visible && frame !== undefined) { cancelAnimationFrame(frame); frame = undefined }
})
