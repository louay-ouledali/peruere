import { join } from 'node:path'
import { BrowserWindow, clipboard, globalShortcut, ipcMain, screen } from 'electron'
import { typeText } from '@app/core/typing'
import { isKey } from './quick.ts'

/** What the page says about it. `problem` ends it with a word to the user. */
interface Dictating { state: 'listening' | 'writing' | 'idle'; problem?: string }
interface DictateOptions { window: () => BrowserWindow | null; look: () => { colours: Record<string, string> }; from?: string }
const WIDTH = 340, HEIGHT = 64, STAYS = 4_500

/**
 * Dictation in any program. A key begins it, the same key ends it, and the words are written where the cursor is.
 * The page listens, because it has the microphone and the models. The small bar only shows that it does, and never takes the cursor away.
 */
export class Dictate {
  #o: DictateOptions
  #key: string | null = null
  #bar: BrowserWindow | null = null
  #state: Dictating['state'] = 'idle'
  #shown: Dictating | null = null
  #gone: NodeJS.Timeout | undefined
  #watched = new WeakSet<object>()
  constructor(o: DictateOptions) {
    this.#o = o
    const main = (e: { sender: unknown }): boolean => !!o.window() && e.sender === o.window()!.webContents
    ipcMain.handle('dictate-key', (e, key: unknown) => (main(e) && (key === null || typeof key === 'string') ? this.set(key) : 'This can only be set in the app.'))
    ipcMain.on('dictate-now', (e, now: unknown) => { if (main(e) && now && typeof now === 'object') this.now(now as Dictating) })
    ipcMain.on('dictate-loud', (e, loud: unknown) => { if (main(e) && typeof loud === 'number') this.#bar?.webContents.send('loud', loud) })
    ipcMain.on('dictate-put', (e, words: unknown) => { if (main(e) && typeof words === 'string' && this.#state === 'writing') void this.#put(words.slice(0, 20_000)) })
  }
  /** Says what is wrong, or nothing. The key from before stays when the new one can't be had. */
  set(key: string | null): string {
    if (key === this.#key) return ''
    if (key !== null) {
      if (!isKey(key)) return `Use Ctrl, Alt or the ${process.platform === 'win32' ? 'Windows' : 'Super'} key together with one more key.`
      let mine = false
      try { mine = globalShortcut.register(key, () => this.#press()) } catch { /* no such key here */ }
      if (!mine) return 'Another program uses this key already. Choose another one.'
    }
    if (this.#key) globalShortcut.unregister(this.#key)
    this.#key = key
    return ''
  }
  end(): void { if (this.#key) globalShortcut.unregister(this.#key); this.#key = null; this.now({ state: 'idle' }); this.#bar?.destroy() }

  #tell(what: 'start' | 'finish' | 'drop'): void { this.#o.window()?.webContents.send('dictate', what) }
  #press(): void {
    if (this.#state === 'writing') return
    if (this.#state === 'listening') { this.#tell('finish'); return }
    this.#watch()
    this.#tell('start')
  }
  /** The page that listens can load anew or break. Then nobody listens any more, and Esc goes back to the other programs. */
  #watch(): void {
    const page = this.#o.window()?.webContents
    if (!page || this.#watched.has(page)) return
    this.#watched.add(page)
    const over = (): void => this.now({ state: 'idle' })
    page.on('render-process-gone', over); page.on('did-navigate', over); page.on('destroyed', over)
  }
  now({ state, problem }: Dictating): void {
    if (state === this.#state && !problem) return
    clearTimeout(this.#gone)
    // Esc belongs to every other program, so it is only taken while the microphone is on.
    if (state === 'listening') { try { globalShortcut.register('Escape', () => this.#tell('drop')) } catch { /* the key still ends it */ } } else if (this.#state === 'listening') globalShortcut.unregister('Escape')
    this.#state = state
    if (state !== 'idle' || problem) this.#show({ state, ...(problem ? { problem } : {}) }); else this.#hide()
    if (problem) this.#gone = setTimeout(() => this.#hide(), STAYS)
  }
  async #put(words: string): Promise<void> {
    const done = await typeText(words).catch((e: unknown) => { console.error('dictate:', e); return false })
    if (done) return this.now({ state: 'idle' })
    clipboard.writeText(words)
    // null: this system gives the app no way to type into other programs.
    this.now({ state: 'idle', problem: done === null ? 'The words are copied. Press Ctrl V to put them in.' : 'It could not write there. Press Ctrl V, the words are copied.' })
  }
  #hide(): void { this.#shown = null; this.#bar?.hide() }
  #show(now: Dictating): void {
    this.#shown = now
    if (this.#bar) { this.#place(); return }
    const w = this.#bar = new BrowserWindow({
      width: WIDTH, height: HEIGHT, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true,
      webPreferences: { preload: join(import.meta.dirname, '../preload/dictate.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    })
    w.setAlwaysOnTop(true, 'screen-saver'); w.setIgnoreMouseEvents(true)
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('render-process-gone', () => w.destroy())
    w.webContents.on('did-finish-load', () => { if (this.#shown) this.#place(); w.webContents.send('shown', w.isVisible()) })
    w.on('show', () => w.webContents.send('shown', true))
    w.on('hide', () => w.webContents.send('shown', false))
    w.on('closed', () => { if (this.#bar === w) this.#bar = null })
    if (this.#o.from) void w.loadURL(`${this.#o.from}/dictate.html`); else void w.loadFile(join(import.meta.dirname, '../renderer/dictate.html'))
  }
  /** Low on the screen where the mouse is, and in front without being chosen. */
  #place(): void {
    this.#bar!.webContents.send('look', this.#o.look().colours)
    this.#bar!.webContents.send('now', this.#shown)
    const { x, y, width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    this.#bar!.setPosition(Math.round(x + (width - WIDTH) / 2), y + height - HEIGHT - 18); this.#bar!.showInactive()
  }
}
