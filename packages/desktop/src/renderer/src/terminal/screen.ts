import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal as Xterm, type ITheme } from '@xterm/xterm'
import { client } from '../lib/client.ts'
import { colour as c, onLook } from '../lib/look.ts'

export const FONT = { size: 13, line: 1.35 }
const mac = navigator.platform.startsWith('Mac')
export const LINK_KEY = mac ? 'Command' : 'Ctrl'

/** The ground, the words and the cursor come from the theme. The others are the colours every program in a terminal counts on. */
function theme(): ITheme {
  const [black, white, text, faint, crimson, red] = [c('ground'), c('ink'), c('text'), c('faint'), c('accent'), c('accent-text')]
  return {
    background: black, foreground: text, cursor: crimson, cursorAccent: c('on'), selectionBackground: crimson, selectionForeground: c('on'), selectionInactiveBackground: `${crimson}99`,
    black: '#1c1c20', red, green: '#4fbf7a', yellow: '#d9a441', blue: '#5b9bea', magenta: '#c07ae0', cyan: '#3fb8c4', white: text,
    brightBlack: faint, brightRed: red, brightGreen: '#74d99a', brightYellow: '#f0c36a', brightBlue: '#86b8f5', brightMagenta: '#d79df0', brightCyan: '#6fd3dd', brightWhite: white,
  }
}

export interface Screen { show(): void; focus(): void; /** What is marked, or else all that stands in it. */ words(): { text: string; marked: boolean }; end(): void }

/** Draws one terminal of the service into an element. `hover` gets the address of a link under the pointer. */
export function draw(id: string, into: HTMLElement, hover: (url: string | null) => void): Screen {
  const fit = new FitAddon()
  // The window's own handler decides what may leave it. A link needs a key too: its text comes from any program and may look like something else.
  const follow = (e: MouseEvent, url: string): void => { if (mac ? e.metaKey : e.ctrlKey) window.open(url, '_blank', 'noreferrer') }
  const links = { activate: follow, hover: (_: MouseEvent, url: string) => hover(url), leave: () => hover(null) }
  const term = new Xterm({
    fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono'), fontSize: FONT.size, lineHeight: FONT.line, theme: theme(), minimumContrastRatio: 4.5,
    cursorBlink: !matchMedia('(prefers-reduced-motion: reduce)').matches, scrollback: 10_000, linkHandler: links, ...(navigator.userAgent.includes('Windows') ? { windowsPty: { backend: 'conpty' as const } } : {}),
  })
  term.loadAddon(fit)
  term.loadAddon(new WebLinksAddon(follow, { hover: links.hover, leave: links.leave }))
  term.attachCustomKeyEventHandler((e) => {
    if (mac || !e.ctrlKey || e.altKey) return true
    // Copy when something is chosen, otherwise Ctrl+C stops the program as always. The browser does the copying and pasting itself.
    if (e.code === 'KeyC' && (term.hasSelection() || e.shiftKey)) { if (e.type === 'keydown' && e.shiftKey) { e.preventDefault(); document.execCommand('copy') } return false }
    return e.code !== 'KeyV'
  })

  let ended = false
  let ready = false
  let wanted = false
  let frame = 0
  const show = (): void => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => { if (!ended && into.clientWidth > 40 && into.clientHeight > 20) fit.fit() })
  }
  // Pieces that come before the answer to `read` are already part of it.
  const stopOutput = client.on('terminal.output', (o) => { if (ready && o.id === id) term.write(o.data) })
  const quiet = (): void => {} // the service says so itself when a terminal is gone
  term.onResize(({ cols, rows }) => { client.ask('terminals.resize', { id, columns: cols, rows }).catch(quiet) })
  const sizes = new ResizeObserver(show), looks = onLook(() => { term.options.theme = theme() })

  // The width of a letter is measured once, so the font has to be there first.
  void document.fonts.load(`${FONT.size}px 'JetBrains Mono Variable'`).catch(quiet).then(async () => {
    if (ended) return
    term.open(into)
    if (wanted) term.focus()
    sizes.observe(into)
    show()
    const { data } = await client.ask('terminals.read', { id })
    if (ended) return
    ready = true
    // Old output may hold questions to the terminal. They were answered long ago, so nothing may be typed until it's drawn.
    term.write(data, () => { if (!ended) term.onData((text) => { client.ask('terminals.write', { id, data: text }).catch(quiet) }) })
  }).catch(quiet)

  const words: Screen['words'] = () => { if (term.hasSelection()) return { text: term.getSelection(), marked: true }; const b = term.buffer.active; return { marked: false, text: Array.from({ length: b.length }, (_, i) => { const l = b.getLine(i); return `${l?.isWrapped ? '' : '\n'}${l?.translateToString(true) ?? ''}` }).join('') } }
  return { show, words, focus: () => { wanted = true; term.focus() }, end: () => { ended = true; cancelAnimationFrame(frame); sizes.disconnect(); looks(); stopOutput(); hover(null); term.dispose() } }
}

/** About how many letters fit, for the start of a terminal. It gets the exact size as soon as it's drawn. */
export function guess(width: number, height: number): { columns: number; rows: number } {
  return { columns: Math.max(20, Math.floor(width / (FONT.size * 0.6))), rows: Math.max(5, Math.floor(height / (FONT.size * 1.32 * FONT.line))) }
}
