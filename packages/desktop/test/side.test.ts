import { EventEmitter } from 'node:events'
import type { BrowserWindow, Session, WebContentsView } from 'electron'
import type { FromSide, SidePages } from '@app/shared'
import { beforeEach, describe, expect, it } from 'vitest'
import { guard, mayLoad, Side, typed } from '../src/main/side.ts'

/** A page that does nothing but remember what it was told. */
class FakeLine extends EventEmitter {
  on_ = false; sent: [string, unknown, string | undefined][] = []
  attach(): void { if (this.on_) throw new Error('already'); this.on_ = true }
  detach(): void { this.on_ = false; this.emit('detach', {}, 'target closed') }
  isAttached(): boolean { return this.on_ }
  async sendCommand(method: string, params: unknown, session?: string): Promise<unknown> { this.sent.push([method, params, session]); if (method === 'Bad') throw new Error('no such word'); return { did: method } }
}
class FakePage extends EventEmitter {
  debugger = new FakeLine(); url = ''; gone = false; opens: (d: { url: string }) => { action: string } = () => ({ action: 'allow' }); navigationHistory = { canGoBack: () => false, canGoForward: () => false, goBack: () => {}, goForward: () => {} }
  getURL(): string { return this.url } getTitle(): string { return `title of ${this.url}` } isDestroyed(): boolean { return this.gone } focus(): void {}
  async loadURL(url: string): Promise<void> { this.url = url; this.emit('did-navigate') }
  setWindowOpenHandler(f: typeof this.opens): void { this.opens = f }
  close(): void { if (!this.gone) { this.gone = true; this.emit('destroyed') } }
}
interface FakeView { webContents: FakePage; at: { x: number; y: number; width: number }; setBounds(b: { x: number; y: number; width: number }): void }

let views: FakeView[], told: FromSide[], seen: SidePages[], side: Side, forgotten: number
beforeEach(() => {
  views = []; told = []; seen = []; forgotten = 0
  const window = { getContentSize: () => [1_440, 900], webContents: { getZoomFactor: () => 1.5 }, contentView: { addChildView: () => {}, removeChildView: () => {} } } as unknown as BrowserWindow
  side = new Side({
    make: () => { const v: FakeView = { webContents: new FakePage(), at: { x: 0, y: 0, width: 0 }, setBounds(b) { v.at = b } }; views.push(v); return v as unknown as WebContentsView },
    window: () => window, tell: (m) => told.push(m), show: (p) => seen.push(p), forget: async () => { forgotten++ },
  })
})
const texts = (): { id?: number; method?: string; params?: Record<string, unknown>; sessionId?: string; result?: Record<string, unknown>; error?: { message: string } }[] => told.flatMap((m) => ('text' in m ? [JSON.parse(m.text) as object] : []))
let next = 1
const ask = async (method: string, params: object = {}, sessionId?: string, n = 1) => { const id = next++; side.hear({ n, text: JSON.stringify({ id, method, params, sessionId }) }); await new Promise((r) => { setTimeout(r, 5) }); return texts().find((t) => t.id === id) }
const begin = async (): Promise<void> => { side.hear({ open: 1 }); await ask('Target.setAutoAttach') }

describe('what a page may ask for', () => {
  it('is the web, and never the port of the service, whatever the host is called', () => {
    for (const u of ['https://example.org/a', 'http://localhost:3000/', 'wss://example.org/x', 'data:text/plain,x', 'about:blank', 'blob:https://example.org/1']) expect(mayLoad(u, [5_123]), u).toBe(true)
    for (const u of ['http://127.0.0.1:5123/', 'http://localhost:5123/', 'http://[::1]:5123/', 'ws://127.0.0.1:5123', 'http://points-to-you.example:5123/', 'http://2130706433:5123/', 'file:///C:/Windows/win.ini', 'chrome://settings', 'ms-settings:privacy', 'nonsense']) expect(mayLoad(u, [5_123]), u).toBe(false)
  })
  it('gets no permission, no device and no download, and the site does not hear the name of the app', () => {
    const got: Record<string, (...a: never[]) => unknown> = {}, s = new EventEmitter() as EventEmitter & Record<string, unknown>, offered: string[] = []
    let agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) @app-desktop/0.1.0 Chrome/146.0.0.0 Electron/45.8.2 Safari/537.36'
    Object.assign(s, { setPermissionRequestHandler: (f: never) => { got.request = f }, setPermissionCheckHandler: (f: never) => { got.check = f }, setDevicePermissionHandler: (f: never) => { got.device = f }, webRequest: { onBeforeRequest: (f: never) => { got.before = f } }, getUserAgent: () => agent, setUserAgent: (a: string) => { agent = a } })
    guard(s as unknown as Session, { closed: () => [5_123], download: (url, name) => offered.push(`${url} ${name}`) })
    let allowed: unknown; (got.request as unknown as (a: unknown, b: string, c: (x: boolean) => void) => void)(null, 'media', (x) => { allowed = x }); expect([allowed, got.check!(), got.device!()]).toEqual([false, false, false])
    let answer: unknown; (got.before as unknown as (d: { url: string }, c: (x: unknown) => void) => void)({ url: 'http://x.example:5123/' }, (x) => { answer = x }); expect(answer).toEqual({ cancel: true })
    let stopped = false; s.emit('will-download', { preventDefault: () => { stopped = true } }, { getURL: () => 'https://a.example/x.exe', getFilename: () => 'x.exe' }, null); expect([stopped, offered]).toEqual([true, ['https://a.example/x.exe x.exe']])
    expect(agent).toBe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36')
  })
  it('is an address when somebody types one, and nothing else', () => {
    expect([typed('example.org'), typed(' https://example.org/a?b=c '), typed('localhost:3000'), typed('192.168.1.2/x')]).toEqual(['https://example.org/', 'https://example.org/a?b=c', 'http://localhost:3000/', 'http://192.168.1.2/x'])
    for (const t of ['javascript:alert(1)', 'file:///C:/x', 'data:text/html,x', 'two words', '', 'about:blank', 'chrome://settings', 'word']) expect(typed(t), t).toBeNull()
  })
})

describe('the pages beside the chat', () => {
  it('speak the language of a browser: an empty tab at the start, and every word goes to its own page', async () => {
    await begin()
    expect(texts().find((t) => t.method === 'Target.attachedToTarget')?.params).toMatchObject({ sessionId: 'v1', targetInfo: { targetId: 'v1', type: 'page', url: 'about:blank' } })
    expect(await ask('Page.enable', { a: 1 }, 'v1')).toMatchObject({ result: { did: 'Page.enable' } }); expect(views[0]!.webContents.debugger.sent.at(-1)).toEqual(['Page.enable', { a: 1 }, undefined])
    expect(await ask('Bad', {}, 'v1')).toMatchObject({ error: { message: 'no such word' } }); expect((await ask('Page.enable', {}, 'v9'))!.error).toBeTruthy(); expect((await ask('Target.exposeDevToolsProtocol'))!.error).toBeTruthy()
    // A frame of another site has a line of its own inside the page.
    const d = views[0]!.webContents.debugger; d.emit('message', {}, 'Target.attachedToTarget', { sessionId: 'inner', targetInfo: { type: 'iframe' } }, ''); expect(texts().at(-1)).toMatchObject({ sessionId: 'v1' })
    await ask('DOM.enable', {}, 'inner'); expect(d.sent.at(-1)).toEqual(['DOM.enable', {}, 'inner'])
    expect((await ask('Target.createTarget'))!.result).toEqual({ targetId: 'v2' })
  })
  it('open only web pages, also when the service asks', async () => {
    await begin()
    for (const url of ['file:///C:/Users', 'javascript:alert(1)', 'data:text/html,x', 'chrome://gpu']) expect((await ask('Page.navigate', { url }, 'v1'))!.error, url).toBeTruthy()
    expect(views[0]!.webContents.debugger.sent).toEqual([]); const { shown } = side.pages(); await ask('Page.navigate', { url: 'https://example.org' }, 'v1'); expect(side.pages().shown).toBe(shown + 1)
  })
  it('make a tab of a pop-up, and nothing of one that is no web page', async () => {
    await begin(); const { opens } = views[0]!.webContents
    expect(opens({ url: 'https://example.org/pop' })).toEqual({ action: 'deny' }); expect(side.pages().tabs.map((t) => t.url)).toEqual(['about:blank', 'https://example.org/pop']); expect(texts().findLast((t) => t.method === 'Target.attachedToTarget')?.params).toMatchObject({ targetInfo: { openerId: 'v1' } })
    for (const url of ['file:///x', 'javascript:1', 'ms-settings:', 'about:blank']) expect(opens({ url })).toEqual({ action: 'deny' })
    expect(views).toHaveLength(2); for (let i = 0; i < 40; i++) opens({ url: 'https://example.org/more' }); expect(views).toHaveLength(15)
    for (const [event, url, stops] of [['will-frame-navigate', 'file:///x', 1], ['will-redirect', 'ms-settings:x', 1], ['will-frame-navigate', 'https://example.org', 0]] as const) { let n = 0; views[0]!.webContents.emit(event, { url, preventDefault: () => { n++ } }); expect(n, url).toBe(stops) }
  })
  it('lie where the window says, and outside of it when nobody looks', () => {
    side.open('example.org'); side.open('example.com'); side.place({ x: 100, y: 10, width: 400, height: 300 })
    expect(views[1]!.at).toEqual({ x: 150, y: 15, width: 600, height: 450 }); expect(views[0]!.at.x + views[0]!.at.width).toBeLessThan(0)
    side.choose('v1'); expect(views[0]!.at.x).toBe(150); side.place(null); for (const v of views) expect(v.at.x + v.at.width).toBeLessThan(0)
  })
  it('keep one dot in the corner of the window while the AI has a line, or they would stop drawing', async () => {
    side.open('example.org'); expect(views[0]!.at.x + views[0]!.at.width).toBeLessThan(0)
    side.hear({ open: 1 }); expect(views[0]!.at).toMatchObject({ x: 1_439, y: 899, width: 1_100 }); side.hear({ n: 1, end: true }); expect(views[0]!.at.x).toBeLessThan(0)
  })
  it('ask beside the chat, and never in a box of the system', () => {
    side.open('example.org'); const w = views[0]!.webContents, got: boolean[] = [], ask = (dialogType: string, messageText = 'Sure?') => w.emit('-run-dialog', { dialogType, messageText }, (yes: boolean) => got.push(yes))
    expect(w.listenerCount('-run-dialog')).toBe(1)
    ask('confirm'); expect(side.pages().tabs[0]!.asks).toEqual({ kind: 'asks', text: 'Sure?' }); expect(got).toEqual([]); side.answer('v1', true); side.answer('v1', false); expect(got).toEqual([true]); expect(side.pages().tabs[0]!.asks).toBeUndefined()
    ask('confirm'); side.answer('v1', false); ask('alert'); expect(side.pages().tabs[0]!.asks?.kind).toBe('says'); side.answer('v1', true); expect(got).toEqual([true, false, true])
    // The AI answered through its line.
    ask('confirm'); w.emit('-cancel-dialogs'); expect(side.pages().tabs[0]!.asks).toBeUndefined(); ask('prompt'); expect(got).toEqual([true, false, true, false])
  })
  it('hold the line once more after it broke, and give it up the second time', async () => {
    await begin(); const d = views[0]!.webContents.debugger, wait = () => new Promise((r) => { setTimeout(r, 10) })
    d.detach(); await wait(); expect(d.isAttached()).toBe(true); expect(texts().at(-1)).toMatchObject({ method: 'Side.again', sessionId: 'v1' })
    d.detach(); await wait(); expect(d.isAttached()).toBe(false); expect(texts().at(-1)).toMatchObject({ method: 'Target.detachedFromTarget', params: { sessionId: 'v1' } }); expect(side.pages().tabs).toHaveLength(1)
  })
  it('stay for the user when the service lets go, and hear nothing of an old line', async () => {
    await begin(); side.hear({ n: 1, end: true }); expect(views[0]!.webContents.debugger.isAttached()).toBe(false); expect(side.pages().tabs).toHaveLength(1)
    const n = told.length; await ask('Page.navigate', { url: 'https://example.org' }, 'v1'); expect(told).toHaveLength(n); expect(views[0]!.webContents.debugger.sent).toEqual([])
    side.hear({ open: 2 }); await ask('Target.setAutoAttach', {}, undefined, 2); expect(views).toHaveLength(1); expect(views[0]!.webContents.debugger.isAttached()).toBe(true)
  })
  it('go with the window, and forget when asked', async () => {
    await begin(); side.hear({ forget: 7 }); await new Promise((r) => { setTimeout(r, 5) }); expect([forgotten, side.pages().tabs.length]).toEqual([1, 0]); expect(told).toContainEqual({ forgot: 7 })
    side.open('example.org'); side.end(); expect(views.every((v) => v.webContents.gone)).toBe(true); expect(told.slice(-2)).toEqual([{ there: false }, { n: 1, gone: true }])
  })
})
