import '@fontsource-variable/inter/wght.css'
import './bar.css'
import './logo.css'
import { drawing } from './lib/mark.ts'
import type { BarBridge } from '../../preload/bar.ts'

/** The bar over other windows while the AI uses the computer. */
const bridge = (window as unknown as { bar: BarBridge }).bar
const at = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
let asks = false
at('ring').innerHTML = drawing('ring-small', 'r')
at('mark').innerHTML = drawing('mark', 'm')
bridge.onLook((all) => { for (const [name, value] of Object.entries(all)) document.documentElement.style.setProperty(name, value) })
bridge.onState((s) => {
  asks = s.asks
  const paused = s.state === 'paused'
  at('what').textContent = asks ? 'The AI has a question' : paused ? 'You have the mouse, so the AI waits' : s.doing || 'The AI is thinking'
  at('note').textContent = asks ? 'Nothing happens until you answer.' : paused ? 'It goes on when you say so.' : 'Esc twice stops it.'
  at('go').textContent = asks ? 'Answer' : 'Carry on'
  at('go').hidden = !asks && !paused
  at('logo').classList.toggle('on', !asks && !paused)
})
at('go').addEventListener('click', () => bridge.press(asks ? 'open' : 'resume'))
at('stop').addEventListener('click', () => bridge.press('stop'))
