import { join } from 'node:path'
import { BrowserWindow, globalShortcut, ipcMain, screen } from 'electron'
import { BRAND } from '@app/shared'

/** One or more of Ctrl, Alt and the Windows key, and one more key. Never a plain letter, because that would be gone from every program. */
export const isKey = (key: string): boolean => /^(?=.*(Control|Alt|Super)\+)((Control|Alt|Shift|Super)\+){1,3}(Space|[A-Z0-9]|F([1-9]|1\d|2[0-4]))$/.test(key) && new Set(key.split('+')).size === key.split('+').length
const WIDTH = 620, LOW = 68, HIGH = 560
interface QuickOptions {
  window: () => BrowserWindow | null
  show: () => void
  look: () => { ground: string; colours: Record<string, string> }
  /** Where the pages come from while the window is being developed. */
  from?: string
  open: (url: string) => void
}

/** A small window above every program for one question. The key is off until the user sets one, and it is given back when the app ends. */
export class Quick {
  #o: QuickOptions
  #key: string | null = null
  #small: BrowserWindow | null = null
  constructor(o: QuickOptions) {
    this.#o = o
    const main = (e: { sender: unknown }): boolean => e.sender === o.window()?.webContents, small = (e: { sender: unknown }): boolean => !!this.#small && e.sender === this.#small.webContents
    ipcMain.handle('quick-key', (e, key: unknown) => (main(e) && (key === null || typeof key === 'string') ? this.set(key) : 'This can only be set in the app.'))
    ipcMain.on('quick-fit', (e, height: unknown) => { if (small(e) && typeof height === 'number' && Number.isFinite(height)) this.#small!.setBounds({ ...this.#small!.getBounds(), width: WIDTH, height: Math.round(Math.min(HIGH, Math.max(LOW, height))) }) })
    ipcMain.on('quick-hide', (e) => { if (small(e)) this.#small!.hide() })
    ipcMain.on('quick-open', (e, id: unknown) => { if (!small(e) || typeof id !== 'string') return; this.#small!.hide(); o.show(); o.window()?.webContents.send('quick-open', id.slice(0, 100)) })
  }
  /** Says what is wrong, or nothing. The key from before stays when the new one can't be had. */
  set(key: string | null): string {
    if (key === this.#key) return ''
    if (key !== null) {
      if (!isKey(key)) return `Use Ctrl, Alt or the ${process.platform === 'win32' ? 'Windows' : 'Super'} key together with one more key.`
      let mine = false
      try { mine = globalShortcut.register(key, () => this.#toggle()) } catch { /* no such key here */ }
      if (!mine) return 'Another program uses this key already. Choose another one.'
    }
    if (this.#key) globalShortcut.unregister(this.#key)
    this.#key = key
    if (!key) this.#small?.destroy()
    return ''
  }
  end(): void { if (this.#key) globalShortcut.unregister(this.#key); this.#key = null; this.#small?.destroy() }
  wear(): void { const { ground, colours } = this.#o.look(); this.#small?.setBackgroundColor(ground); this.#small?.webContents.send('look', colours) }

  #toggle(): void {
    if (this.#small?.isVisible() && this.#small.isFocused()) { this.#small.hide(); return }
    if (this.#small) this.#place(); else this.#make()
  }
  /** On the screen where the mouse is, a little above the middle. */
  #place(): void {
    const w = this.#small!, { x, y, width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    if (!w.isVisible()) w.setPosition(Math.round(x + (width - WIDTH) / 2), Math.round(y + height * 0.22))
    w.show(); w.focus(); w.webContents.send('quick-shown')
  }
  #make(): void {
    const w = this.#small = new BrowserWindow({
      width: WIDTH, height: LOW, show: false, frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, backgroundColor: this.#o.look().ground, title: BRAND.name,
      webPreferences: { preload: join(import.meta.dirname, '../preload/quick.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    })
    w.webContents.setWindowOpenHandler(({ url }) => { this.#o.open(url); return { action: 'deny' } })
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('did-finish-load', () => this.wear())
    w.webContents.on('render-process-gone', () => w.destroy())
    w.once('ready-to-show', () => { if (this.#small === w) this.#place() })
    w.on('closed', () => { if (this.#small === w) this.#small = null })
    if (this.#o.from) void w.loadURL(`${this.#o.from}/quick.html`)
    else void w.loadFile(join(import.meta.dirname, '../renderer/quick.html'))
  }
}
