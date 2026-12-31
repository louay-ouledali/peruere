import { join } from 'node:path'
import { BrowserWindow, clipboard, ClipboardItem, globalShortcut, ipcMain, screen } from 'electron'
import { chord, frontWindow, typeText } from '@app/core/typing'
import { isKey } from './quick.ts'

/** What the small window is about: the marked words, or why there are none. */
export interface Marked { text?: string; problem?: string }
interface RewriteOptions { window: () => BrowserWindow | null; from?: string; /** The colours of the app, so the small window wears the same. */ look?: () => { ground: string; colours: Record<string, string> } }
export interface Keys { front: () => Promise<{ handle: string; pid: number; kind: string } | null>; chord: (letter: 'c' | 'v') => Promise<boolean>; type: (text: string) => Promise<boolean> }
export interface Board {
  /** Remembers all of the clipboard and gives the way back. null: something in it can't be put back. */
  keep: () => Promise<(() => Promise<void>) | null>
  text: () => Promise<string>
  write: (text: string) => Promise<void>
  clear: () => Promise<void>
}
const WIDTH = 440, HEIGHT = 420
/** Windows of these kinds take Ctrl C as "stop what runs". */
const TERMINALS = /^(ConsoleWindowClass|CASCADIA_HOSTING_WINDOW_CLASS|mintty|PuTTY|VirtualConsoleClass|Alacritty|org\.wezfurlong\.wezterm)$/i
const wait = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })

/** Words to be typed, without signs that would act as keys in the other program. Lines and tabs stay. */
export const plainly = (text: string): string => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '')

/** The marked words of the program in front. The clipboard is as it was before, afterwards. */
export async function takeMarked(keys: Keys, board: Board, own: number, pause = wait): Promise<Marked & { handle?: string }> {
  const front = await keys.front()
  if (!front) return { problem: 'No window is in front.' }
  if (front.pid === own) return { problem: 'Inside this app, mark the words and ask in the chat.' }
  if (TERMINALS.test(front.kind)) return { problem: 'Not in a terminal: copying there would stop what runs.' }
  // What can't be put back stays where it is.
  const restore = await board.keep()
  if (!restore) return { problem: 'The clipboard holds something that would be lost. Copy some words first.' }
  await board.clear()
  let text = ''
  try {
    if (await keys.chord('c')) for (let i = 0; i < 16 && !text; i++) { await pause(25); text = await board.text() }
  } finally { await restore() }
  return text.trim() ? { text, handle: front.handle } : { problem: 'Mark some words first.' }
}

/** Puts the new words where the marked ones were, when that window is still in front. Else they wait in the clipboard. */
export async function putBack(keys: Keys, board: Board, handle: string, text: string, pause = wait): Promise<Marked> {
  const front = await keys.front()
  if (front?.handle === handle) {
    // Typed words lose their lines, so more than one line is pasted.
    if (!/[\r\n]/.test(text)) { if (await keys.type(text)) return {} } else {
      const restore = await board.keep()
      await board.write(text)
      if (await keys.chord('v')) { await pause(400); await restore?.(); return {} }
    }
  }
  await board.write(text)
  return { problem: 'It could not write there. Press Ctrl V, the words are copied.' }
}

const keys: Keys = { front: frontWindow, chord, type: typeText }
const board: Board = {
  keep: async () => {
    try {
      const all = await Promise.all((await clipboard.read()).map(async (item) => Object.fromEntries(await Promise.all(item.types.map(async (type) => [type, await item.getType(type)] as const)))))
      return async () => { if (all.length) await clipboard.write(all.map((x) => new ClipboardItem(x))); else clipboard.clear() }
    } catch { return null }
  },
  text: () => clipboard.readText(),
  write: (text) => clipboard.writeText(text),
  clear: async () => { clipboard.clear() },
}

/** Help with words in any program. A key takes what is marked, a small window asks what shall happen, and the new words go back. */
export class Rewrite {
  #o: RewriteOptions
  #key: string | null = null
  #small: BrowserWindow | null = null
  #now: Marked = {}
  #handle: string | null = null
  #busy = false
  constructor(o: RewriteOptions) {
    this.#o = o
    const main = (e: { sender: unknown }): boolean => !!o.window() && e.sender === o.window()!.webContents
    const small = (e: { sender: unknown }): boolean => !!this.#small && e.sender === this.#small.webContents
    ipcMain.handle('rewrite-key', (e) => (main(e) ? this.#key : null))
    ipcMain.handle('rewrite-set-key', (e, key: unknown) => (main(e) && (key === null || typeof key === 'string') ? this.set(key) : 'This can only be set in the app.'))
    ipcMain.handle('rewrite-state', (e) => (small(e) ? this.#told() : {}))
    ipcMain.on('rewrite-take', (e, text: unknown) => { if (small(e) && typeof text === 'string') void this.put(plainly(text.slice(0, 40_000))) })
    ipcMain.on('rewrite-close', (e) => { if (small(e)) this.#small?.hide() })
  }
  /** Says what is wrong, or nothing. The key from before stays when the new one can't be had. */
  set(key: string | null): string {
    if (key === this.#key) return ''
    if (key !== null) {
      if (!isKey(key)) return `Use Ctrl, Alt or the ${process.platform === 'win32' ? 'Windows' : 'Super'} key together with one more key.`
      let mine = false
      try { mine = globalShortcut.register(key, () => { void this.press() }) } catch { /* no such key here */ }
      if (!mine) return 'Another program uses this key already. Choose another one.'
    }
    if (this.#key) globalShortcut.unregister(this.#key)
    this.#key = key
    return ''
  }
  end(): void { if (this.#key) globalShortcut.unregister(this.#key); this.#key = null; this.#small?.destroy() }

  async press(): Promise<void> {
    if (this.#busy) return
    this.#busy = true
    try {
      // Pressed while the small window is up: it goes away again.
      if (this.#small?.isVisible() && this.#small.isFocused()) { this.#small.hide(); return }
      const got = await takeMarked(keys, board, process.pid).catch((e: unknown) => { console.error('rewrite:', e); return { problem: 'It could not read what is marked.' } as Marked & { handle?: string } })
      const { handle, ...now } = got
      this.#handle = handle ?? null
      this.#now = now
      this.#show()
    } finally { this.#busy = false }
  }
  async put(text: string): Promise<void> {
    const handle = this.#handle
    if (!handle) return
    this.#handle = null
    // With the small window gone, Windows gives the program from before the keyboard again.
    this.#small?.hide()
    await wait(150)
    const done = await putBack(keys, board, handle, text).catch((e: unknown) => { console.error('rewrite:', e); void board.write(text); return { problem: 'It could not write there. Press Ctrl V, the words are copied.' } })
    if (done.problem) { this.#now = done; this.#show() }
  }
  #told(): Marked & { colours?: Record<string, string> } { const l = this.#o.look?.(); return { ...this.#now, ...(l ? { colours: l.colours } : {}) } }
  #show(): void {
    const tell = (): void => { const l = this.#o.look?.(); if (l) this.#small?.setBackgroundColor(l.ground); this.#small?.webContents.send('rewrite-state', this.#told()); this.#place() }
    if (this.#small) { tell(); return }
    const w = this.#small = new BrowserWindow({
      width: WIDTH, height: HEIGHT, show: false, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
      webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('render-process-gone', () => w.destroy())
    w.webContents.on('did-finish-load', tell)
    w.on('closed', () => { if (this.#small === w) this.#small = null })
    if (this.#o.from) void w.loadURL(`${this.#o.from}/rewrite.html`); else void w.loadFile(join(import.meta.dirname, '../renderer/rewrite.html'))
  }
  /** Near the mouse, inside the screen. */
  #place(): void {
    const at = screen.getCursorScreenPoint(), { x, y, width, height } = screen.getDisplayNearestPoint(at).workArea
    this.#small!.setPosition(Math.round(Math.min(Math.max(at.x - WIDTH / 2, x), x + width - WIDTH)), Math.round(Math.min(Math.max(at.y + 16, y), y + height - HEIGHT)))
    this.#small!.show()
  }
}
