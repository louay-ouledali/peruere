import type { BrowserWindow, Session, WebContents, WebContentsView } from 'electron'
import { localPlace, type FromSide, type Pointed, type SideFound, type SidePages, type SidePlace, type ToSide } from '@app/shared'
import { pointIn, stopIn } from './point.ts'

type Params = Record<string, unknown>
interface Held { id: string; view: WebContentsView; /** The one that opened it. */ from: string | null; loading: boolean; /** Its line broke once already. */ cut: boolean; /** What it asks with alert or confirm, and where the answer goes. */ asks: { kind: 'says' | 'asks'; text: string; answer: (yes: boolean) => void } | null; /** The small picture of its site, as data, and where it came from. */ sign?: { from: string; data: string } }

/** As in the AI's other browser. */
const MOST_TABS = 15
/** While nobody looks at the pages they still need a size, and it should be one that sites are made for. */
const UNSEEN = { width: 1_100, height: 800 }
const isWeb = (url: string): boolean => { try { return /^https?:$/.test(new URL(url).protocol) } catch { return false } }
/** What an address line means. Nothing but web addresses comes out of it. */
export function typed(text: string): string | null {
  const t = text.trim()
  if (!t || /\s/.test(t)) return null
  const url = /^https?:\/\//i.test(t) ? t : /^(localhost|\[[\da-f:.]+\]|(\d{1,3}\.){3}\d{1,3})(:\d+)?([/?#]|$)/i.test(t) ? `http://${t}` : /^[^/?#:@]+\.[^/?#:@]+(:\d+)?([/?#]|$)/.test(t) ? `https://${t}` : ''
  return URL.canParse(url) && isWeb(url) ? new URL(url).href : null
}
/** Words that are no address are looked for on the web, by the engine that keeps the least about whoever asks. */
export const searched = (text: string): string | null => { const t = text.trim(); return !t || /^[a-z][a-z\d+.-]*:/i.test(t) ? null : `https://duckduckgo.com/?q=${encodeURIComponent(t.slice(0, 400))}` }
/** The small picture of a site, only as a picture and only a small one, so the window never has to ask the web for it. */
const SIGN = 60_000
/**
 * Whether a page may ask for this address. The service listens on a port that is another one at every start, so everything on that number is refused, whatever the host is called:
 * a name can be made to point to this computer, and one can be sent on to it.
 */
export function mayLoad(url: string, closed: readonly number[]): boolean {
  let u: URL
  try { u = new URL(url) } catch { return false }
  if (/^(about|data|blob):$/.test(u.protocol)) return true
  return /^(https?|wss?):$/.test(u.protocol) && !(u.port && closed.includes(Number(u.port)))
}

/** The rules for everything these pages do. They have a store of their own, so the window's own pages aren't touched by this. */
export function guard(session: Session, o: { closed: () => number[]; download: (url: string, name: string, from: WebContents) => void }): void {
  session.setPermissionRequestHandler((_, __, allow) => allow(false))
  session.setPermissionCheckHandler(() => false)
  session.setDevicePermissionHandler(() => false)
  session.webRequest.onBeforeRequest((d, answer) => answer({ cancel: !mayLoad(d.url, o.closed()) }))
  session.on('will-download', (e, item, from) => { e.preventDefault(); o.download(item.getURL(), item.getFilename(), from) })
  // Sites hear which browser this is, and not which program it is part of.
  session.setUserAgent(session.getUserAgent().replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[\w.@-]+\/[\w.-]+/g, ''))
}

interface SideOptions {
  /** A new page: sandboxed, without a preload and without Node, in the store that `guard` was given. */
  make: () => WebContentsView
  window: () => BrowserWindow | null
  tell: (m: FromSide) => void
  show: (pages: SidePages) => void
  /** Words were found in a page. */
  found?: (what: SideFound) => void
  /** Ctrl F was pressed in a page that the user has the hand on. */
  seek?: () => void
  /** The window must not take the keyboard. */
  quiet?: boolean
  /** Where the pages lie after each change, and which one is seen. */
  where?: (seen: string | null, all: Record<string, SidePlace>) => void
  /** Deletes what the pages keep. */
  forget: () => Promise<void>
}

/**
 * The pages beside the chat. The window owns them, and the service steers them with the same words it uses for Chrome.
 * What is meant for the browser as a whole is answered here. Everything for one page goes to that page as it is.
 */
export class Side {
  readonly #o: SideOptions
  #tabs = new Map<string, Held>()
  /** Frames of other sites have a line of their own. */
  #inner = new Map<string, string>()
  #count = 0
  #on: string | null = null
  #shown = 0
  #place: SidePlace | null = null
  #wire: number | null = null
  #taking = false
  constructor(options: SideOptions) { this.#o = options }

  pages(): SidePages {
    return { on: this.#on, shown: this.#shown, tabs: [...this.#tabs.values()].map(({ id, view: { webContents: w }, loading, asks, sign }) => ({ id, ...(sign?.data ? { sign: sign.data } : {}), title: w.getTitle(), url: w.getURL(), loading, back: w.navigationHistory.canGoBack(), forward: w.navigationHistory.canGoForward(), ...(asks ? { asks: { kind: asks.kind, text: asks.text } } : {}) })) }
  }
  #changed(): void { this.#o.show(this.pages()) }

  // What the user does

  open(text: string, id?: string): boolean {
    const url = typed(text) ?? searched(text)
    if (!url) return false
    const tab = (id && this.#tabs.get(id)) || this.#make()
    if (!tab) return false
    this.choose(tab.id)
    void tab.view.webContents.loadURL(url).catch(() => {}) // the page itself says what went wrong
    return true
  }
  fresh(): void { const tab = this.#make(); if (tab) this.choose(tab.id) }
  choose(id: string): void { if (!this.#tabs.has(id)) return; this.#on = id; this.#lay(); this.#changed() }
  back(id: string): void { this.#tabs.get(id)?.view.webContents.navigationHistory.goBack() }
  forward(id: string): void { this.#tabs.get(id)?.view.webContents.navigationHistory.goForward() }
  reload(id: string): void { const t = this.#tabs.get(id); if (t?.loading) t.view.webContents.stop(); else t?.view.webContents.reload() }
  /** Looks for words in a page. Without words the marks go away. */
  find(id: string, words: string, how: 'first' | 'next' | 'before'): void {
    const w = this.#tabs.get(id)?.view.webContents
    if (!w) return
    if (words.trim()) w.findInPage(words, { findNext: how === 'first', forward: how !== 'before' }); else { w.stopFindInPage('clearSelection'); this.#o.found?.({ id, at: 0, of: 0 }) }
  }
  /** The user points at something in a page. null: they left it, or the page went away meanwhile. */
  async point(id: string, picture: boolean): Promise<Pointed | null> {
    const w = this.#tabs.get(id)?.view.webContents
    if (!w) return null
    let end = (): void => {}
    // A page that goes on to another address never answers.
    const ended = new Promise<null>((r) => { end = () => r(null) }), over = ['did-navigate', 'destroyed', 'render-process-gone'], heard = w as unknown as NodeJS.EventEmitter
    for (const e of over) heard.once(e, end)
    try { return await pointIn(w, { picture, quiet: this.#o.quiet, ended }) } finally { for (const e of over) heard.off(e, end) }
  }
  leave(id: string): void { const w = this.#tabs.get(id)?.view.webContents; if (w) stopIn(w) }
  /** The user closes it, so the page isn't asked. */
  close(id: string): void { this.#tabs.get(id)?.view.webContents.close() }
  /** The user answers what the page asks. */
  answer(id: string, yes: boolean): void { const t = this.#tabs.get(id), a = t?.asks; if (!t || !a) return; t.asks = null; a.answer(yes); this.#changed() }
  /** The window has another size now. */
  fit(): void { this.#lay() }
  /** Where the page lies now. null: nobody looks at it, but it goes on. */
  place(place: SidePlace | null): void { this.#place = place; this.#lay() }

  /** A picture of the tab that shows this page of this computer, as it is now. Never of a page elsewhere. null: no tab shows it, or no picture came. */
  async picture(url: string): Promise<string | null> {
    const place = localPlace(url), tab = [...this.#tabs.values()].find((t) => place && localPlace(t.view.webContents.getURL()) === place)
    if (!tab || this.#taking) return null
    this.#taking = true
    this.#lay()
    let late: NodeJS.Timeout | undefined
    try {
      // A page that lay outside the window needs a moment until it has drawn.
      await new Promise((r) => setTimeout(r, 250))
      const image = await Promise.race([tab.view.webContents.capturePage(undefined, { stayHidden: true }), new Promise<null>((r) => { late = setTimeout(() => r(null), 3_000) })])
      if (!image || image.isEmpty()) return null
      const small = image.getSize().width > 1_200 ? image.resize({ width: 1_200 }) : image
      return `data:image/jpeg;base64,${small.toJPEG(85).toString('base64')}`
    } catch { return null } finally { clearTimeout(late); this.#taking = false; this.#lay() }
  }

  /**
   * Pages that nobody sees lie outside the window. One that has no dot left inside of it counts as hidden: it keeps its old size and stops drawing, and the AI couldn't use it.
   * So while there is a line to the service, one dot of them stays in the lowest corner on the right.
   */
  #lay(): void {
    const window = this.#o.window(), zoom = window?.webContents.getZoomFactor() ?? 1, [w = 0, h = 0] = window?.getContentSize() ?? [], all: Record<string, SidePlace> = {}
    const away = (this.#wire !== null || this.#taking) && w && h ?{ x: w - 1, y: h - 1 } : { x: -UNSEEN.width - 100, y: 0 }
    for (const [id, { view }] of this.#tabs) {
      const p = id === this.#on ? this.#place : null
      view.setBounds(all[id] = p ? { x: Math.round(p.x * zoom), y: Math.round(p.y * zoom), width: Math.round(p.width * zoom), height: Math.round(p.height * zoom) } : { ...away, ...UNSEEN })
    }
    this.#o.where?.(this.#place ? this.#on : null, all)
  }

  /** `ready` is false for a page that gets its line later. */
  #make(from: string | null = null, ready = true): Held | null {
    const window = this.#o.window()
    if (!window || this.#tabs.size >= MOST_TABS) return null
    const view = this.#o.make(), w = view.webContents, id = `v${++this.#count}`, tab: Held = { id, view, from, loading: false, cut: false, asks: null }
    this.#tabs.set(id, tab)
    this.#on ??= id
    window.contentView.addChildView(view)
    this.#lay()
    w.setWindowOpenHandler(({ url }) => { if (isWeb(url)) { const t = this.#make(id); if (t) { this.choose(t.id); void t.view.webContents.loadURL(url).catch(() => {}) } } return { action: 'deny' } })
    // A page can't lead anywhere else either: not to files, not to other programs of the computer.
    const stay = (e: { preventDefault(): void; url: string }): void => { if (!isWeb(e.url) && !/^(about:(blank|srcdoc)|blob:|data:)/.test(e.url)) e.preventDefault() }
    w.on('will-frame-navigate', stay)
    w.on('will-redirect', stay)
    const news = (): void => { this.#emit('Target.targetInfoChanged', { targetInfo: this.#info(tab) }); this.#changed() }
    w.on('page-title-updated', news)
    w.on('did-navigate', news)
    w.on('page-favicon-updated', (_, all) => void this.#sign(tab, all[0]))
    // Another site has another picture, and until that is here it has none.
    w.on('did-navigate', () => { try { if (tab.sign && new URL(tab.sign.from).origin !== new URL(w.getURL()).origin) { delete tab.sign; this.#changed() } } catch { delete tab.sign } })
    w.on('did-navigate-in-page', news)
    w.on('did-start-loading', () => { tab.loading = true; this.#changed() })
    w.on('did-stop-loading', () => { tab.loading = false; this.#changed() })
    w.on('found-in-page', (_, r) => { if (r.finalUpdate) this.#o.found?.({ id, at: r.activeMatchOrdinal, of: r.matches }) })
    // The keys belong to the page. This one is asked for beside it, but only by a hand that is really there: the AI can press keys in a page too.
    w.on('before-input-event', (e, k) => { if (k.type === 'keyDown' && k.control && !k.shift && !k.alt && k.key.toLowerCase() === 'f' && w.isFocused()) { e.preventDefault(); this.#o.seek?.() } })
    w.on('render-process-gone', () => this.#emit('Inspector.targetCrashed', {}, id))
    w.once('destroyed', () => this.#gone(tab))
    // Electron would open a box of the system over the app for these. Here the question stands beside the chat, and whoever answers first counts: the user there, or the AI through its line.
    const boxes = w as unknown as NodeJS.EventEmitter
    boxes.removeAllListeners('-run-dialog')
    boxes.on('-run-dialog', (info: { dialogType?: string; messageText?: string }, answer: (yes: boolean, text: string) => void) => {
      if (info.dialogType !== 'alert' && info.dialogType !== 'confirm') return answer(false, '')
      tab.asks = { kind: info.dialogType === 'alert' ? 'says' : 'asks', text: String(info.messageText ?? '').slice(0, 1_000), answer: (yes) => answer(yes, '') }
      this.#changed()
    })
    boxes.on('-cancel-dialogs', () => { if (tab.asks) { tab.asks = null; this.#changed() } })
    if (ready && this.#wire !== null) this.#attach(tab)
    this.#changed()
    return tab
  }
  async #sign(tab: Held, from: string | undefined): Promise<void> {
    if (!from || !isWeb(from) || tab.sign?.from === from) return
    tab.sign = { from, data: tab.sign?.data ?? '' }
    try {
      // Through the store of these pages, so the same rules count as for the page itself.
      const r = await tab.view.webContents.session.fetch(from, { signal: AbortSignal.timeout(8_000) }), type = (r.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase(), told = Number(r.headers.get('content-length') ?? 0)
      if (!r.ok || told > SIGN || !/^image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp|svg\+xml)$/.test(type)) return
      const data = Buffer.from(await r.arrayBuffer())
      if (!data.length || data.length > SIGN || tab.sign?.from !== from || !this.#tabs.has(tab.id)) return
      tab.sign = { from, data: `data:${type};base64,${data.toString('base64')}` }
      this.#changed()
    } catch { /* a site without a picture is fine too */ }
  }
  #gone(tab: Held): void {
    if (!this.#tabs.delete(tab.id)) return
    for (const [inner, of] of this.#inner) if (of === tab.id) this.#inner.delete(inner)
    try { this.#o.window()?.contentView.removeChildView(tab.view) } catch { /* the window is closing too */ }
    if (this.#on === tab.id) this.#on = (tab.from && this.#tabs.has(tab.from) ? tab.from : [...this.#tabs.keys()].at(-1)) ?? null
    this.#emit('Target.detachedFromTarget', { sessionId: tab.id, targetId: tab.id })
    this.#lay()
    this.#changed()
  }

  // The line to the service

  hear(m: ToSide): void {
    if ('open' in m) { this.#let(); this.#wire = m.open; this.#lay(); return }
    if ('forget' in m) { this.#forget(m.forget); return }
    if (m.n !== this.#wire) return
    if ('end' in m) { this.#let(); return }
    let asked: { id: number; method: string; params?: Params; sessionId?: string }
    try { asked = JSON.parse(m.text) as typeof asked } catch { return }
    const { id, method, params = {}, sessionId } = asked, answer = (what: object): void => { if (this.#wire === m.n) this.#o.tell({ n: m.n, text: JSON.stringify({ id, ...what }) }) }
    this.#do(method, params, sessionId).then((result) => answer({ result: result ?? {} }), (e: unknown) => answer({ error: { message: e instanceof Error ? e.message : String(e) } }))
  }
  /** The window is there, or it is gone or put away. */
  there(on: boolean): void { this.#o.tell({ there: on }) }
  /** The window closes, and its pages with it. */
  end(): void {
    const n = this.#wire
    this.#wire = null
    for (const t of [...this.#tabs.values()]) { this.#tabs.delete(t.id); if (!t.view.webContents.isDestroyed()) t.view.webContents.close() }
    this.#inner.clear()
    this.#on = null
    this.there(false)
    if (n !== null) this.#o.tell({ n, gone: true })
  }
  /** The service stopped, or lets go. The pages stay. */
  let(): void { this.#let() }
  #let(): void {
    this.#wire = null
    this.#inner.clear()
    for (const { view } of this.#tabs.values()) { const d = view.webContents.debugger; d.removeAllListeners('detach'); if (d.isAttached()) d.detach() }
    this.#lay()
  }
  #forget(n: number): void {
    for (const t of [...this.#tabs.values()]) t.view.webContents.close()
    this.#o.forget().then(() => this.#o.tell({ forgot: n }), (e: unknown) => this.#o.tell({ forgot: n, why: e instanceof Error ? e.message : String(e) }))
  }

  #emit(method: string, params: Params, session?: string): void { if (this.#wire !== null) this.#o.tell({ n: this.#wire, text: JSON.stringify({ method, params, ...(session ? { sessionId: session } : {}) }) }) }
  #info(t: Held): Params { const w = t.view.webContents; return { targetId: t.id, type: 'page', title: w.getTitle(), url: w.getURL() || 'about:blank', ...(t.from ? { openerId: t.from } : {}) } }
  /** The page has one line, and it carries the name of its tab. */
  #attach(tab: Held, again = false): void {
    const d = tab.view.webContents.debugger
    try { d.attach('1.3') } catch { return }
    d.removeAllListeners('message')
    d.removeAllListeners('detach')
    d.on('message', (_, method: string, params: Params, from: string) => {
      if (method === 'Target.attachedToTarget') this.#inner.set(params.sessionId as string, tab.id)
      if (method === 'Target.detachedFromTarget') this.#inner.delete(params.sessionId as string)
      this.#emit(method, params, from || tab.id)
    })
    d.on('detach', () => {
      if (this.#wire === null || !this.#tabs.has(tab.id) || tab.view.webContents.isDestroyed()) return
      // Once is an accident. After that the page stays for the user, but the AI has lost it.
      if (!tab.cut) { tab.cut = true; setImmediate(() => { if (this.#wire !== null && this.#tabs.has(tab.id) && !tab.view.webContents.isDestroyed()) this.#attach(tab, true) }) } else this.#emit('Target.detachedFromTarget', { sessionId: tab.id, targetId: tab.id })
    })
    if (again) this.#emit('Side.again', {}, tab.id)
    else this.#emit('Target.attachedToTarget', { sessionId: tab.id, targetInfo: this.#info(tab), waitingForDebugger: false })
  }

  async #do(method: string, params: Params, session: string | undefined): Promise<unknown> {
    if (session === undefined) {
      const tab = this.#tabs.get(String(params.targetId))
      switch (method) {
        case 'Browser.getVersion': case 'Browser.setDownloadBehavior': case 'Target.setDiscoverTargets': case 'Target.detachFromTarget': return {}
        case 'Target.setAutoAttach': if (this.#tabs.size) for (const t of this.#tabs.values()) this.#attach(t); else await this.#blank(); return {}
        case 'Target.createTarget': return { targetId: (await this.#blank()).id }
        case 'Target.getTargetInfo': if (tab) return { targetInfo: this.#info(tab) }; break
        // A second line to the same page isn't possible here, so the first one is used.
        case 'Target.attachToTarget': if (tab) return { sessionId: tab.id }; break
        case 'Target.closeTarget': if (tab) { tab.view.webContents.close({ waitForBeforeUnload: true }); return { success: true } } break
      }
      throw new Error('This isn\'t possible beside the chat')
    }
    const tab = this.#tabs.get(this.#inner.get(session) ?? session)
    if (!tab) throw new Error('This tab is no longer there')
    if (method === 'Page.navigate' && !isWeb(String(params.url))) throw new Error('Only web pages can be opened')
    if (method === 'Page.navigate' || method === 'Page.bringToFront') { this.#shown++; this.choose(tab.id) }
    if (method === 'Page.bringToFront') { if (!this.#o.quiet) tab.view.webContents.focus(); return {} }
    return tab.view.webContents.debugger.sendCommand(method, params, session === tab.id ? undefined : session)
  }
  /** An empty page. The line works only once something was loaded. */
  async #blank(): Promise<Held> {
    const tab = this.#make(null, false)
    if (!tab) throw new Error('There is no room for another tab')
    await tab.view.webContents.loadURL('about:blank')
    if (this.#wire !== null && this.#tabs.has(tab.id)) this.#attach(tab)
    return tab
  }
  /** A file that a page wanted to save. */
  download(url: string, name: string): void { this.#emit('Browser.downloadWillBegin', { url, suggestedFilename: name }) }
}
