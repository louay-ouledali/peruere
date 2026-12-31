import { join } from 'node:path'
import { BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen } from 'electron'
import { frontWindow } from '@app/core/typing'
import { isKey } from './quick.ts'

/** A picture of what is on the screen, or why there is none. Nothing of it is written to a disk. */
interface Glanced { picture?: string; title?: string; /** The whole screen, so that a piece of it can be drawn. */ region?: true; problem?: string }
interface GlanceOptions { window: () => BrowserWindow | null; from?: string; /** Brings the app to the front. */ show?: () => void; /** The colours of the app. */ look?: () => { ground: string; colours: Record<string, string> } }
export interface Shot { id: string; name: string; picture: string }
export interface Eyes {
  front: () => Promise<{ handle: string; pid: number } | null>
  shots: (of: 'window' | 'screen') => Promise<(Shot & { display?: string })[]>
}
const WIDTH = 460, HEIGHT = 520

/** The window that is in front, unless it is one of this app. */
export async function look(eyes: Eyes, own: number): Promise<Glanced> {
  const front = await eyes.front()
  if (!front) return { problem: 'No window is in front.' }
  if (front.pid === own) return { problem: 'This is a window of this app. Bring the other one to the front.' }
  const shot = (await eyes.shots('window')).find((s) => s.id.split(':')[1] === front.handle)
  return shot?.picture ? { picture: shot.picture, title: shot.name } : { problem: 'No picture of this window could be taken. Some windows do not allow it.' }
}

const eyes: Eyes = {
  front: frontWindow,
  shots: async (of) => {
    const at = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), size = { width: Math.round(Math.min(at.size.width * at.scaleFactor, 2560)), height: Math.round(Math.min(at.size.height * at.scaleFactor, 1600)) }
    const all = await desktopCapturer.getSources({ types: [of], thumbnailSize: size })
    const here = of === 'screen' ? all.filter((s) => s.display_id === String(at.id)) : all
    return (here.length ? here : all).map((s) => ({ id: s.id, name: s.name, picture: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL() }))
  },
}

/** Ask about what is on the screen. A key takes the picture, the small window asks about it in a chat. */
export class Glance {
  #o: GlanceOptions
  #key: string | null = null
  #small: BrowserWindow | null = null
  #now: Glanced = {}
  #busy = false
  constructor(o: GlanceOptions) {
    this.#o = o
    const main = (e: { sender: unknown }): boolean => !!o.window() && e.sender === o.window()!.webContents
    const small = (e: { sender: unknown }): boolean => !!this.#small && e.sender === this.#small.webContents
    ipcMain.handle('glance-key', (e) => (main(e) ? this.#key : null))
    ipcMain.handle('glance-set-key', (e, key: unknown) => (main(e) && (key === null || typeof key === 'string') ? this.set(key) : 'This can only be set in the app.'))
    ipcMain.handle('glance-state', (e) => (small(e) ? this.#told() : {}))
    ipcMain.on('glance-region', (e) => { if (small(e)) void this.#whole() })
    ipcMain.on('glance-open', (e, id: unknown) => { if (!small(e) || typeof id !== 'string') return; this.close(); o.show?.(); o.window()?.webContents.send('quick-open', id) })
    ipcMain.on('glance-close', (e) => { if (small(e)) this.close() })
  }
  /** Says what is wrong, or nothing. */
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
  /** The window goes, and the picture with it. */
  close(): void { this.#now = {}; this.#small?.destroy(); this.#small = null }
  end(): void { if (this.#key) globalShortcut.unregister(this.#key); this.#key = null; this.close() }

  async press(): Promise<void> {
    if (this.#busy) return
    this.#busy = true
    try {
      if (this.#small?.isVisible() && this.#small.isFocused()) { this.close(); return }
      this.#small?.hide()
      this.#now = await look(eyes, process.pid).catch((e: unknown) => { console.error('glance:', e); return { problem: 'No picture could be taken.' } })
      this.#show()
    } finally { this.#busy = false }
  }
  async #whole(): Promise<void> {
    this.#small?.hide()
    await new Promise((r) => { setTimeout(r, 200) })
    const shot = await eyes.shots('screen').then((s) => s[0], (e: unknown) => { console.error('glance:', e); return undefined })
    this.#now = shot?.picture ? { picture: shot.picture, title: 'The screen', region: true } : { problem: 'No picture could be taken.' }
    this.#show()
  }
  #told(): Glanced & { colours?: Record<string, string> } { const l = this.#o.look?.(); return { ...this.#now, ...(l ? { colours: l.colours } : {}) } }
  #show(): void {
    const tell = (): void => { const l = this.#o.look?.(); if (l) this.#small?.setBackgroundColor(l.ground); this.#small?.webContents.send('glance-state', this.#told()); this.#place() }
    if (this.#small) { tell(); return }
    const w = this.#small = new BrowserWindow({
      width: WIDTH, height: HEIGHT, show: false, frame: false, skipTaskbar: true, alwaysOnTop: true,
      webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('render-process-gone', () => w.destroy())
    w.webContents.on('did-finish-load', tell)
    w.on('closed', () => { if (this.#small === w) { this.#small = null; this.#now = {} } })
    if (this.#o.from) void w.loadURL(`${this.#o.from}/glance.html`); else void w.loadFile(join(import.meta.dirname, '../renderer/glance.html'))
  }
  #place(): void {
    const at = screen.getCursorScreenPoint(), { x, y, width, height } = screen.getDisplayNearestPoint(at).workArea
    this.#small!.setPosition(Math.round(Math.min(Math.max(at.x + 16, x), x + width - WIDTH)), Math.round(Math.min(Math.max(at.y + 16, y), y + height - HEIGHT)))
    this.#small!.show()
  }
}
