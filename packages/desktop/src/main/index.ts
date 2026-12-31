import { realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, powerMonitor, powerSaveBlocker, screen, session, shell, systemPreferences, Tray, utilityProcess, WebContentsView, type UtilityProcess } from 'electron'
import { BRAND, type SidePlace, type ToSide } from '@app/shared'
import type { Bar, Screen, Work } from '@app/core'
import { dataFolder } from '@app/core/paths'
import { Awake } from './awake.ts'
import { firstIcon, movingIcon, tinted } from './icon.ts'
import { nameToPlayer } from './player.ts'
import { Dictate } from './dictate.ts'
import { Quick } from './quick.ts'
import { Rewrite } from './rewrite.ts'
import { Glance } from './glance.ts'
import { Perch } from './perch.ts'
import { beyond, quietly } from './quiet.ts'
import { rightClick } from './right.ts'
import { guard, Side } from './side.ts'
import { markOf, Note, takePlace, type Newcomer } from './takeover.ts'
import { speak, w } from './words.ts'

type Address = { port: number; key: string }
const dev = !app.isPackaged
const data = dev
  ? process.env.APP_DATA_DIR ?? join(app.getAppPath(), '..', '..', '.data')
  : dataFolder({ ...process.env, APP_DATA_DIR: undefined })
const quiet = quietly(process.env, app.isPackaged)
// Windows would stop drawing what nobody can see.
if (quiet) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.setName(BRAND.name)
if (!dev && process.platform === 'win32') app.setAppUserModelId(BRAND.id)
// Everything the app writes is in one folder: the window's own cache too.
app.setPath('userData', join(data, 'window'))
let window: BrowserWindow | null = null
let icon: ReturnType<typeof movingIcon> = { turn: () => {}, wear: () => {} }
/** The colours of the theme, as the page told them. They come a moment after the window. */
let look = { ground: '#000000', ink: '#ffffff', accent: '#d41836', colours: {} as Record<string, string> }
let core: UtilityProcess | null = null
let address: Promise<Address>
let quitting = false
let restarts: number[] = []

/** The AI can say what screen this is. Reading that changes nothing, and it goes only to the service. The system rounds the size of a zoomed screen, but dots always come in pairs. */
function tellScreens(): void {
  const main = screen.getPrimaryDisplay().id, dots = (n: number, scale: number): number => Math.round((n * scale) / 2) * 2
  core?.postMessage({ screens: screen.getAllDisplays().map((d) => ({ width: dots(d.size.width, d.scaleFactor), height: dots(d.size.height, d.scaleFactor), scale: d.scaleFactor, hz: d.displayFrequency, inside: d.internal, main: d.id === main })) satisfies Screen[] })
}

/** The pages beside the chat. They have a store of their own, and nothing in them can reach the window or the service. */
const PAGES = 'persist:side'
let closedPorts: number[] = []
/** The usual menu of the right mouse button. */
const byRight = { show: (items: Parameters<typeof Menu.buildFromTemplate>[0]): void => { if (window) Menu.buildFromTemplate(items).popup({ window }) }, copy: (text: string): void => { void clipboard.writeText(text) } }
const side = new Side({
  make: () => { const v = new WebContentsView({ webPreferences: { partition: PAGES, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false } }); rightClick(v.webContents, byRight); return v },
  window: () => window,
  tell: (m) => core?.postMessage({ side: m }),
  show: (pages) => window?.webContents.send('side-pages', pages),
  found: (what) => window?.webContents.send('side-found', what),
  seek: () => { if (!quiet) window?.webContents.focus(); window?.webContents.send('side-seek') },
  quiet: !!quiet,
  // Whoever looks at this copy from outside can read there what was done.
  ...(quiet ? { where: (seen, all) => writeFileSync(join(data, 'side.json'), JSON.stringify({ seen, all })) } : {}),
  forget: async () => { const s = session.fromPartition(PAGES); await s.clearStorageData(); await s.clearCache(); await s.clearAuthCache() },
})
const tellSide = (): void => side.there(!!window?.isVisible())

function startCore(): Promise<Address> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(join(import.meta.dirname, 'core.js'), [], {
      serviceName: `${BRAND.name} service`,
      stdio: 'inherit',
      env: {
        ...process.env,
        APP_DATA_DIR: data,
        APP_DEV: dev ? '1' : '0',
        APP_PACKED_APP: dev ? '' : app.getAppPath(),
      } as Record<string, string>,
    })
    core = child
    child.once('spawn', () => { tellScreens(); tellSide() })
    child.on('message', (m: { ready: boolean; error?: string; work?: Work; stay?: boolean; bar?: Bar; side?: ToSide } & Address) => {
      if (m.side) return side.hear(m.side)
      if (m.bar) return showBar(m.bar)
      if (m.work) return stayAwake(m.work)
      if (m.stay !== undefined) return stayOpen(m.stay)
      if (m.ready) { closedPorts = [m.port]; resolve({ port: m.port, key: m.key }) }
      else reject(new Error(m.error))
    })
    child.once('exit', () => {
      core = null
      side.let()
      stayAwake({ busy: false, screen: 'never' })
      showBar(null)
      reject(new Error('The background service stopped.'))
      if (quitting) return
      // Start it again, but give up when it keeps falling over.
      const now = Date.now()
      restarts = [...restarts.filter((t) => now - t < 60_000), now]
      if (restarts.length <= 3) { address = startCore(); address.catch(() => {}); address.then(() => window?.webContents.send('service-restarted'), () => {}) }
    })
  })
}

const awake = new Awake(powerSaveBlocker, () => powerMonitor.isOnBatteryPower())
function stayAwake(work: Work): void {
  const was = awake.busy
  awake.set(work)
  if (was && !work.busy && leaveWhenDone) app.quit()
}

/** With this on, closing the window only puts it away: schedules and the phone go on. The logo next to the clock brings it back, or ends the app. */
let stays = false
let tray: Tray | null = null
/** What somebody says to open a talk, while the microphone waits for it. The sign beside the clock is there as long as it does, whatever else is set. */
let waitsFor: string | null = null
function stayOpen(on: boolean): void {
  if (quiet) return
  stays = on
  if (!on && window && !window.isVisible() && !window.isMinimized()) showWindow()
  sign()
}
function sign(): void {
  if (quiet) return
  if (!stays && waitsFor === null) { tray?.destroy(); tray = null; return }
  if (tray) { tellTray(tray); return }
  tray = new Tray(trayIcon())
  tellTray(tray)
  tray.on('click', showWindow)
}
const trayIcon = (): Electron.NativeImage => tinted(nativeImage.createFromPath(firstIcon()).resize({ width: process.platform === 'win32' ? 32 : 20, height: process.platform === 'win32' ? 32 : 20, quality: 'best' }), look.accent)
/** Whatever isn't part of the page takes the theme too: the frame with its three buttons, the icons in the taskbar and beside the clock, the bar over other windows. */
let quick: Quick | null = null, dictate: Dictate | null = null, rewrite: Rewrite | null = null, glance: Glance | null = null, perch: Perch | null = null
function wear(told: unknown): void {
  const { colours, accent, language } = (told ?? {}) as { colours?: Record<string, unknown>; accent?: unknown; language?: unknown }, isHex = (x: unknown): x is string => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)
  if (speak(language) && tray) tellTray(tray)
  if (!colours || !isHex(colours['--ground']) || !isHex(colours['--ink']) || !isHex(accent)) return
  look = { ground: colours['--ground'], ink: colours['--ink'], accent, colours: Object.fromEntries(Object.entries(colours).filter((x): x is [string, string] => /^--[a-z\d-]+$/.test(x[0]) && typeof x[1] === 'string')) }
  window?.setBackgroundColor(look.ground)
  if (process.platform !== 'darwin') window?.setTitleBarOverlay({ color: '#00000000', symbolColor: look.ink, height: 44 })
  icon.wear(accent)
  quick?.wear()
  perch?.wear()
  tray?.setImage(trayIcon())
  bar?.webContents.send('look', look.colours)
}
function tellTray(t: Tray): void {
  t.setToolTip(waitsFor === null ? BRAND.name : w('{0}: the microphone is open and waits for “{1}”', BRAND.name, waitsFor))
  t.setContextMenu(Menu.buildFromTemplate([
    { label: w('Open {0}', BRAND.name), click: showWindow }, ...(waitsFor === null ? [] : [{ label: w('Stop listening for the name'), click: () => window?.webContents.send('name-stop') }]), { label: w('Quit'), click: () => app.quit() },
  ]))
}
function showWindow(): void {
  if (!window) return createWindow()
  if (quiet) return window.showInactive()
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

/** Another build was started and wants this one's place. It gets it at once when nothing is at work here, and otherwise the user says when. */
const note = new Note(join(data, 'window'))
let leaveWhenDone = false
let asking = false
async function makeRoom(next: Newcomer): Promise<void> {
  if (!awake.busy) return app.quit()
  if (asking || leaveWhenDone) return
  asking = true
  const mine = { pid: process.pid, mark }
  // The other one waits for the answer.
  note.write({ ...mine, stays: -next.pid })
  showWindow()
  const options = { type: 'question' as const, title: BRAND.name, message: w('Another version was started'), detail: w('It takes the place of this one. The AI is still working here.'), buttons: [w('When the work is done'), w('Now, and stop the work'), w('Stay with this one')], defaultId: 0, cancelId: 2, noLink: true }
  const { response } = await (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options))
  asking = false
  if (response === 2) return note.write({ ...mine, stays: next.pid })
  if (response === 1 || !awake.busy) return app.quit()
  leaveWhenDone = true
}

/** A small bar over all other windows while the AI uses the computer. It never takes the keyboard away from the program below. */
let bar: BrowserWindow | null = null
let barState: Bar | null = null
function showBar(next: Bar | null = barState): void {
  if (quiet) return
  const asked = !barState?.asks && next?.asks
  barState = next && next.state !== 'idle' ? next : null
  if (asked && window && !window.isFocused()) window.flashFrame(true)
  // With the app in front, the session itself shows all of it.
  if (!barState || !window || window.isFocused()) { bar?.hide(); return }
  if (!bar) {
    const made = bar = new BrowserWindow({
      width: 560, height: 60, show: false, frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false, title: `${BRAND.name} at work`,
      webPreferences: { preload: join(import.meta.dirname, '../preload/bar.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    })
    made.setAlwaysOnTop(true, 'screen-saver')
    made.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    made.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    made.webContents.on('will-navigate', (e) => e.preventDefault())
    made.webContents.on('did-finish-load', () => { made.webContents.send('look', look.colours); if (barState) made.webContents.send('bar', barState) })
    made.on('closed', () => { bar = null })
    if (dev && process.env.ELECTRON_RENDERER_URL) void made.loadURL(`${process.env.ELECTRON_RENDERER_URL}/bar.html`)
    else void made.loadFile(join(import.meta.dirname, '../renderer/bar.html'))
  }
  if (!bar.isVisible()) { const { x, y, width } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; bar.setPosition(Math.round(x + (width - 560) / 2), y + 8) }
  bar.webContents.send('bar', barState)
  bar.showInactive()
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 940, minHeight: 620, show: false, backgroundColor: look.ground, title: BRAND.name, icon: firstIcon(), autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: look.ink, height: 44 },
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, ...(quiet ? { backgroundThrottling: false } : {}) },
    ...(quiet ? { focusable: false, skipTaskbar: true } : {}),
  })
  icon = movingIcon(window)
  icon.turn(true)
  window.once('ready-to-show', () => {
    if (!quiet) return window?.show()
    if (quiet === 'outside') { const { x, y } = beyond(screen.getAllDisplays().map((d) => d.bounds), 1440); window?.setPosition(x, y) }
    window?.showInactive()
  })
  window.on('close', (e) => { if (stays && !quitting) { e.preventDefault(); window?.hide() } })
  window.on('resize', () => side.fit())
  window.on('show', tellSide)
  window.on('hide', tellSide)
  const w = window
  const tellShown = (): void => w.webContents.send('window-shown', w.isVisible() && !w.isMinimized())
  w.on('show', tellShown); w.on('hide', tellShown); w.on('minimize', tellShown); w.on('restore', tellShown)
  w.webContents.on('did-finish-load', tellShown)
  window.on('closed', () => { side.end(); window = null; bar?.destroy(); quick?.end(); dictate?.end(); rewrite?.end(); glance?.end(); perch?.end() })
  window.on('focus', () => { window?.flashFrame(false); showBar() })
  window.on('blur', () => showBar())
  rightClick(window.webContents, byRight)
  // The window shows only the app. Links open in the user's own browser, and nothing but web addresses does.
  window.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: 'deny' } })
  window.webContents.on('will-navigate', (e, url) => { if (url !== window?.webContents.getURL()) { e.preventDefault(); openLink(url) } })
  if (dev && process.env.ELECTRON_RENDERER_URL) void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}
/** Only copies the service made for this, and only kinds that hold no programs. The page can't have anything else opened, whatever it asks. */
const OPENS = /^\.(pdf|docx|xlsx|pptx|csv|tsv|txt|md|markdown|log|srt|ics|html?|png|jpe?g|gif|webp|avif|bmp)$/i
function mayOpen(path: string): boolean {
  try { return OPENS.test(extname(path)) && realpathSync(dirname(dirname(path))) === realpathSync(join(data, 'opened')) && statSync(path).isFile() } catch { return false }
}
function openLink(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}

// While the window is being developed there is no finished build to tell apart.
const mark = dev && process.env.ELECTRON_RENDERER_URL ? 'dev' : markOf(join(import.meta.dirname, '..'))
// The setup starts the app with --leave to ask an open one to close, the way another version would. This one never opens then.
const leaving = process.argv.includes('--leave')
const newcomer: Newcomer = { mark: leaving ? 'leave' : mark, pid: process.pid }
const OLD = { old: `An older version of ${BRAND.name} is still open.\n\nClose its window, then press OK here. The new version opens after that.`, stuck: `${BRAND.name} is still open in another version, and it doesn’t close by itself.\n\nClose its window, then press OK here.` }
const lock = (): boolean => app.requestSingleInstanceLock(newcomer)
// Nothing is on the screen yet, so waiting here holds up nobody, and the folder of the window isn't touched before it is free.
const sleep = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) }
if (leaving) { lock(); app.exit() }
else if (!lock() && !takePlace(note, newcomer, { lock, sleep, ask: (text) => dialog.showErrorBox(BRAND.name, OLD[text]) })) app.exit()
else {
  note.write({ pid: process.pid, mark })
  app.on('will-quit', () => { quick?.end(); dictate?.end(); rewrite?.end(); glance?.end(); perch?.end(); note.remove() })
  app.on('second-instance', (_, __, ___, from) => { const next = from as Partial<Newcomer> | null; if (next?.mark && next.pid && next.mark !== mark) void makeRoom(next as Newcomer); else showWindow() })
  void app.whenReady().then(() => {
    // The only thing the page may ask for is sound from the microphone, and only our own window may ask.
    session.defaultSession.setPermissionRequestHandler((from, what, allow, details) => {
      const kinds = 'mediaTypes' in details ? details.mediaTypes ?? [] : []
      if (what !== 'media' || !window || from !== window.webContents || !details.isMainFrame || !kinds.length || kinds.some((k) => k !== 'audio')) return allow(false)
      if (process.platform !== 'darwin') return allow(true)
      systemPreferences.askForMediaAccess('microphone').then(allow, () => allow(false))
    })
    session.defaultSession.setPermissionCheckHandler((from, what, _, details) => what !== 'media' || (!!window && from === window.webContents && details.isMainFrame && details.mediaType === 'audio'))
    nameToPlayer(session.defaultSession)
    guard(session.fromPartition(PAGES), { closed: () => closedPorts, download: (url, name) => side.download(url, name) })
    // Otherwise the first certificate of this computer would be shown to whoever asks.
    app.on('select-client-certificate', (e, _, __, ___, choose) => { e.preventDefault(); choose() })
    const away = (is: boolean) => () => window?.webContents.send('name-away', is)
    for (const change of ['lock-screen', 'suspend'] as const) powerMonitor.on(change as 'suspend', away(true))
    for (const change of ['unlock-screen', 'resume'] as const) powerMonitor.on(change as 'resume', away(false))
    powerMonitor.on('on-battery', () => awake.look()); powerMonitor.on('on-ac', () => awake.look())
    address = startCore()
    address.catch(() => {})
    for (const change of ['display-added', 'display-removed', 'display-metrics-changed'] as const) screen.on(change as 'display-added', tellScreens)
    ipcMain.handle('service', () => address)
    ipcMain.on('loading', (e, on: unknown) => { if (window && e.sender === window.webContents) icon.turn(on === true) })
    ipcMain.on('look', (e, l: unknown) => { if (window && e.sender === window.webContents) wear(l) })
    const mine = (e: { sender: unknown }): boolean => !!window && e.sender === window.webContents
    ipcMain.on('name-sign', (e, phrase: unknown) => { if (!mine(e)) return; waitsFor = typeof phrase === 'string' ? phrase.slice(0, 60) : null; sign() })
    ipcMain.on('name-called', (e) => { if (mine(e)) showWindow() })
    ipcMain.handle('side-pages', (e) => (mine(e) ? side.pages() : null))
    ipcMain.handle('side-open', (e, text: unknown, id: unknown) => mine(e) && typeof text === 'string' && side.open(text.slice(0, 4_000), typeof id === 'string' ? id : undefined))
    ipcMain.on('side-place', (e, p: Partial<SidePlace> | null) => { if (mine(e)) side.place(p && [p.x, p.y, p.width, p.height].every((n) => typeof n === 'number' && Number.isFinite(n)) ? p as SidePlace : null) })
    ipcMain.handle('side-point', (e, id: unknown, picture: unknown) => (mine(e) && typeof id === 'string' ? side.point(id, picture === true) : null))
    ipcMain.handle('side-picture', (e, url: unknown) => (mine(e) && typeof url === 'string' ? side.picture(url.slice(0, 4_000)) : null))
    ipcMain.on('side-find', (e, id: unknown, words: unknown, how: unknown) => { if (mine(e) && typeof id === 'string' && typeof words === 'string' && (how === 'first' || how === 'next' || how === 'before')) side.find(id, words.slice(0, 200), how) })
    ipcMain.on('side-press', (e, what: unknown, id: unknown) => {
      if (!mine(e) || typeof id !== 'string') return
      if (what === 'fresh') side.fresh()
      else if (what === 'choose' || what === 'close' || what === 'back' || what === 'forward' || what === 'reload' || what === 'leave') side[what](id)
      else if (what === 'yes' || what === 'no') side.answer(id, what === 'yes')
    })
    ipcMain.on('bar', (e, press: unknown) => {
      if (!bar || e.sender !== bar.webContents) return
      if (press === 'open' && window) { showWindow() } else if (press === 'stop' || press === 'resume') core?.postMessage(press)
    })
    ipcMain.handle('pick', async (_, what: unknown) => {
      if (!window) return null
      const r = await dialog.showOpenDialog(window, what === 'model' ? { title: w('Choose a model file'), filters: [{ name: w('GGUF model'), extensions: ['gguf'] }], properties: ['openFile'] } : what === 'lora' || what === 'weights' ? { title: what === 'lora' ? w('Choose a LoRA') : w('Choose a model for pictures'), filters: [{ name: 'Picture weights', extensions: what === 'lora' ? ['safetensors', 'gguf'] : ['safetensors', 'sft', 'gguf'] }, ...(what === 'weights' ? [{ name: w('All files'), extensions: ['*'] }] : [])], properties: ['openFile'] } : what === 'picture-part' ? { title: 'Choose a part for the picture model', properties: ['openFile'] } : what === 'voice' ? { title: w('Choose a voice'), filters: [{ name: w('Voice'), extensions: ['bin', 'json'] }, { name: w('All files'), extensions: ['*'] }], properties: ['openFile'] } : what === 'document' ? { title: w('Choose a document'), properties: ['openFile'] } : what === 'whole' ? { title: w('Choose the file with everything'), filters: [{ name: w('Everything'), extensions: ['zip'] }], properties: ['openFile'] } : what === 'chats' ? { title: w('Choose a file with chats'), filters: [{ name: w('Chats'), extensions: ['zip', 'json'] }], properties: ['openFile'] } : what === 'bot' ? { title: w('Choose a bot'), filters: [{ name: 'Bot', extensions: ['md'] }], properties: ['openFile'] } : what === 'profile' ? { title: w('Choose a profile'), filters: [{ name: w('Profile'), extensions: ['json'] }], properties: ['openFile'] } : { title: w('Choose a folder'), properties: ['openDirectory'] })
      return r.canceled ? null : (r.filePaths[0] ?? null)
    })
    ipcMain.handle('save-as', async (e, name: unknown) => {
      if (!window || e.sender !== window.webContents || typeof name !== 'string') return null
      const plain = basename(name.replaceAll('\\', '/')).slice(0, 200) || 'file', end = extname(plain).slice(1)
      const r = await dialog.showSaveDialog(window, { title: w('Save a copy'), defaultPath: join(app.getPath('downloads'), plain), ...(end ? { filters: [{ name: end.toUpperCase(), extensions: [end] }] } : {}) })
      return r.canceled ? null : (r.filePath || null)
    })
    if (!quiet) quick = new Quick({ window: () => window, show: showWindow, look: () => look, open: openLink, ...(dev && process.env.ELECTRON_RENDERER_URL ? { from: process.env.ELECTRON_RENDERER_URL } : {}) })
    if (!quiet) glance = new Glance({ window: () => window, show: showWindow, look: () => look, ...(dev && process.env.ELECTRON_RENDERER_URL ? { from: process.env.ELECTRON_RENDERER_URL } : {}) })
    if (!quiet) rewrite = new Rewrite({ window: () => window, look: () => look, ...(dev && process.env.ELECTRON_RENDERER_URL ? { from: process.env.ELECTRON_RENDERER_URL } : {}) })
    if (!quiet) dictate = new Dictate({ window: () => window, look: () => look, ...(dev && process.env.ELECTRON_RENDERER_URL ? { from: process.env.ELECTRON_RENDERER_URL } : {}) })
    ipcMain.handle('open-file', async (e, path: unknown) => (!window || e.sender !== window.webContents || typeof path !== 'string' || !mayOpen(path) ? 'This file can\u2019t be opened from here. Save it instead.' : shell.openPath(path)))
    // Never in a copy that only shows itself: a test must not put anything on the screen.
    if (!quiet) perch = new Perch({ window: () => window, show: showWindow, look: () => look, file: join(app.getPath('userData'), 'perch.json'), ...(dev && process.env.ELECTRON_RENDERER_URL ? { from: process.env.ELECTRON_RENDERER_URL } : {}) })
    createWindow()
    // Once the app's own window is there, so what is pressed on the bot has somewhere to go.
    window!.once('ready-to-show', () => perch?.begin())
    app.on('activate', () => { if (!window) createWindow() })
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !stays) app.quit() })
  app.on('before-quit', (e) => {
    if (quitting) return
    quitting = true
    if (!core) return
    // Let the service stop the engine and close its log first.
    e.preventDefault()
    const child = core
    const done = (): void => { app.quit() }
    child.once('exit', done)
    child.postMessage('close')
    setTimeout(() => { child.kill(); done() }, 6_000)
  })
}
