/** A bot on the screen: its face above other programs. It never takes the focus, never takes a picture, and everything beside it goes through to the program below. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, globalShortcut, ipcMain, screen } from 'electron'
import { still, type Still } from '@app/core/still'
import { around, place, screenOf, snap, FACE, type Display, type Kept } from './perch-place.ts'

interface PerchOptions {
  window: () => BrowserWindow | null
  show: () => void
  look: () => { colours: Record<string, string> }
  /** Where the bot that is out, and its places, are remembered. */
  file: string
  from?: string
}
const BOT = /^[\w-]{1,80}$/

export class Perch {
  #o: PerchOptions
  #k: Kept = { out: null, screen: null, spots: {} }
  #small: BrowserWindow | null = null
  #still: Still | null = null
  #clock: NodeJS.Timeout | null = null
  #clicks: NodeJS.Timeout | null = null
  /** Clicks go past the window right now. */
  #through = true
  /** From the corner of the face to the mouse, while it is dragged. */
  #drag: { x: number; y: number } | null = null

  constructor(o: PerchOptions) {
    this.#o = o
    try { this.#k = { ...this.#k, ...JSON.parse(readFileSync(o.file, 'utf8')) as Partial<Kept> } } catch { /* never out yet */ }
    const main = (e: { sender: unknown }): boolean => !!o.window() && e.sender === o.window()!.webContents
    const small = (e: { sender: unknown }): boolean => !!this.#small && e.sender === this.#small.webContents
    ipcMain.handle('perch-out', (e, id: unknown) => { if (main(e) && typeof id === 'string' && BOT.test(id)) this.out(id) })
    ipcMain.handle('perch-back', (e) => { if (main(e)) this.back() })
    ipcMain.handle('perch-state', (e) => (main(e) ? this.#k.out : null))
    ipcMain.handle('perch-told', (e) => (small(e) ? this.#told() : null))
    ipcMain.on('perch-through', (e, on: unknown) => { if (small(e)) this.#pass(on !== false) })
    ipcMain.on('perch-drag', (e, what: unknown) => { if (small(e)) this.#dragged(what) })
    ipcMain.on('perch-opened', (e, on: unknown) => { if (small(e)) this.#opened(on === true) })
    ipcMain.on('perch-home', (e) => { if (small(e)) this.back() })
    ipcMain.on('perch-app', (e, to: unknown, id: unknown) => {
      if (!small(e)) return
      this.#close()
      o.show()
      if (typeof to === 'string' && this.#k.out) o.window()?.webContents.send('perch-go', { to: to.slice(0, 20), ...(typeof id === 'string' ? { id: id.slice(0, 100) } : {}) }, this.#k.out)
    })
  }

  /** After a start: out again only if it was out. */
  begin(): void { if (this.#k.out) this.#make() }
  out(botId: string): void {
    this.#k.out = botId
    this.#save()
    if (this.#small) this.#lay(); else this.#make()
    this.#tellApp()
  }
  back(): void {
    this.#k.out = null
    this.#save()
    this.#gone()
    this.#tellApp()
  }
  end(): void { this.#gone() }
  wear(): void { this.#tell() }

  #save(): void { try { writeFileSync(this.#o.file, JSON.stringify(this.#k)) } catch (e) { console.error('perch:', e) } }
  #screens(): Display[] {
    const first = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map((d) => ({ id: d.id, area: d.workArea })).sort((a, b) => Number(b.id === first) - Number(a.id === first))
  }
  #where(): ReturnType<typeof around> {
    const { screen: at, face } = place(this.#k, this.#screens())
    return around(face, at.area)
  }
  #told(): Record<string, unknown> { const w = this.#where(); return { botId: this.#k.out, face: w.face, side: w.side, up: w.up, height: w.window.height, colours: this.#o.look().colours } }
  #tell(): void { this.#small?.webContents.send('perch-now', this.#told()) }
  #tellApp(): void { this.#o.window()?.webContents.send('perch-is', this.#k.out) }
  #lay = (): void => { if (!this.#small) return; this.#small.setBounds(this.#where().window); this.#tell() }
  #pass(through: boolean): void { this.#through = through; this.#small?.setIgnoreMouseEvents(through, { forward: true }) }

  #dragged(what: unknown): void {
    const w = this.#small!, mouse = screen.getCursorScreenPoint()
    if (what === 'start') {
      const now = this.#where()
      this.#drag = { x: mouse.x - now.window.x - now.face.x, y: mouse.y - now.window.y - now.face.y }
      return
    }
    if (!this.#drag) return
    const face = { x: mouse.x - this.#drag.x, y: mouse.y - this.#drag.y }, at = screenOf({ x: face.x + FACE / 2, y: face.y + FACE / 2 }, this.#screens())
    if (what === 'move') { const now = this.#where(); w.setBounds({ ...now.window, x: face.x - now.face.x, y: face.y - now.face.y }); return }
    this.#drag = null
    this.#k.screen = at.id
    this.#k.spots[at.id] = snap(face, at.area)
    this.#save()
    this.#lay()
  }
  /** While something is open: Escape and a click elsewhere close it. The window has no focus, so both are asked from outside. */
  #opened(on: boolean): void {
    if (this.#clicks) clearInterval(this.#clicks)
    this.#clicks = null
    globalShortcut.unregister('Escape')
    if (!on) return
    try { globalShortcut.register('Escape', () => this.#close()) } catch { /* another program has it */ }
    this.#clicks = setInterval(() => { if (this.#through && this.#still?.pressed?.()) this.#close() }, 100)
  }
  #close(): void { this.#opened(false); this.#small?.webContents.send('perch-close') }
  #gone(): void {
    this.#opened(false)
    if (this.#clock) clearInterval(this.#clock)
    this.#clock = null
    for (const change of ['display-added', 'display-removed', 'display-metrics-changed'] as const) screen.removeListener(change as 'display-added', this.#lay)
    this.#small?.destroy()
    this.#small = null
  }
  #make(): void {
    const at = this.#where().window
    const w = this.#small = new BrowserWindow({
      ...at, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true,
      webPreferences: { preload: join(import.meta.dirname, '../preload/perch.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('render-process-gone', () => this.#gone())
    w.once('ready-to-show', () => { if (this.#small === w) { this.#pass(true); w.showInactive() } })
    w.on('closed', () => { if (this.#small === w) this.#small = null })
    for (const change of ['display-added', 'display-removed', 'display-metrics-changed'] as const) screen.on(change as 'display-added', this.#lay)
    void still().then((s) => { this.#still = s })
    // A game or a film over the whole screen has it for itself.
    this.#clock = setInterval(() => { if (!this.#small) return; const full = this.#still?.full() === true; if (full && this.#small.isVisible()) { this.#close(); this.#small.hide() } else if (!full && !this.#small.isVisible()) this.#small.showInactive() }, 1_000)
    this.#clock.unref()
    if (this.#o.from) void w.loadURL(`${this.#o.from}/perch.html`); else void w.loadFile(join(import.meta.dirname, '../renderer/perch.html'))
  }
}
