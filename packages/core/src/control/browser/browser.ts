import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import type { Readable, Writable } from 'node:stream'
import { message } from '../../util/text.ts'
import { Trouble } from '../types.ts'
import type { FoundBrowser } from './find.ts'
import { Link, pipes } from './link.ts'
import { Page, siteOf } from './page.ts'
import type { SideDoor } from './side.ts'

interface TargetInfo { targetId: string; type: string; title: string; url: string; openerId?: string }
interface BrowserOptions {
  /** A folder of its own, so the user's tabs, sign-ins and history stay out of reach. */
  folder: string
  program: () => FoundBrowser | null
  /** The browser beside the chat, when the app has a window. */
  side?: SideDoor
  /** Without a window. Only for tests. */
  headless?: boolean
  onChange?: () => void
  /** How long it may take to end by itself. On a busy computer that is many seconds, and ending it by force in the middle leaves its helpers holding files of the profile for even longer. */
  politeMs?: number
}
const MOST_TABS = 15
const within = (p: Promise<unknown>, ms: number): Promise<boolean> => new Promise((r) => { const t = setTimeout(() => r(false), ms); void p.then(() => { clearTimeout(t); r(true) }) })
const goneOf = (child: ChildProcess): Promise<void> => new Promise((r) => { if (child.exitCode !== null || child.signalCode !== null || !child.pid) r(); else child.once('exit', () => r()) })
/** The last resort: ends the browser at once, and waits until it is really gone. Its helpers end by themselves after it. */
async function end(child: ChildProcess): Promise<void> {
  const gone = goneOf(child)
  child.kill('SIGKILL')
  await within(gone, 10_000)
}

/**
 * The AI's own browser. With the app's window open its pages lie beside the chat. Otherwise, and when the user wants it, it is
 * the user's installed Chrome or Edge, started with an empty profile in the app's folder.
 * Chrome doesn't let programs control the everyday profile, and that is good: whatever goes wrong here can't reach the user's own tabs.
 */
export class Browser {
  #o: BrowserOptions
  #child: ChildProcess | null = null
  #link: Link | null = null
  #starting: Promise<void> | null = null
  #pages = new Map<string, Page>()
  /** Lines to frames of other sites, and the tab each one belongs to. */
  #inner = new Map<string, Page>()
  #count = 0
  #opened: Page[] = []
  /** The user wants a window of its own, until that one is closed. Some sites refuse a sign-in inside another program. */
  outside = false
  constructor(options: BrowserOptions) { this.#o = options }

  get open(): boolean { return !!this.#link && !this.#link.closed }
  /** Its pages lie beside the chat, or would do so now. */
  get beside(): boolean { return this.open ? !this.#child : !!this.#o.side?.there && !this.outside }
  get used(): boolean { return !!this.#o.side?.there || existsSync(this.#o.folder) }
  pages(): Page[] { return [...this.#pages.values()] }
  page(id: string): Page | null { return this.pages().find((p) => p.id === id) ?? null }
  /** Tabs that opened by themselves since the last question. */
  opened(): Page[] { return this.#opened.splice(0).filter((p) => this.#pages.has(p.target)) }

  async start(): Promise<void> {
    if (this.open) return
    await (this.#starting ??= this.#start().finally(() => { this.#starting = null }))
  }
  async #start(): Promise<void> {
    if (!this.beside) return this.#startOutside()
    const link = new Link(this.#o.side!.wire())
    this.#take(link)
    try { await this.#begin(link) } catch {
      this.#o.side!.leave()
      link.close()
      throw new Trouble('The browser beside the chat didn\'t open. Try again.')
    }
    this.#opened = []
    this.#o.onChange?.()
  }
  #take(link: Link): void {
    link.onClose = () => { if (this.#link === link) { if (this.#child) this.outside = false; this.#link = null; this.#child = null; this.#pages.clear(); this.#inner.clear(); this.#o.onChange?.() } }
    this.#link = link
    this.#listen(link)
  }
  async #begin(link: Link): Promise<void> {
    await link.send('Browser.getVersion', {}, undefined, 30_000)
    // Files would land on the disk without anyone having looked at them.
    await link.send('Browser.setDownloadBehavior', { behavior: 'deny', eventsEnabled: true }).catch(() => {})
    await link.send('Target.setDiscoverTargets', { discover: true })
    await link.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })
    for (let i = 0; i < 100 && !this.#pages.size; i++) await new Promise((r) => { setTimeout(r, 50) })
  }
  async #startOutside(): Promise<void> {
    const found = this.#o.program()
    if (!found) throw new Trouble('No browser was found that the app can use. Install Chrome, Edge, Brave or Chromium.')
    await mkdir(this.#o.folder, { recursive: true })
    const args = ['--remote-debugging-pipe', `--user-data-dir=${this.#o.folder}`, '--no-first-run', '--no-default-browser-check', '--disable-background-mode',
      // Pages go on working while other windows cover them, so the user can do something else meanwhile.
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion', ...(this.#o.headless ? ['--headless=new', '--mute-audio'] : ['--window-size=1280,900']), 'about:blank']
    const child = spawn(found.program, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: false })
    const link = new Link(pipes(child.stdio[3] as Writable, child.stdio[4] as Readable))
    this.#child = child
    child.once('error', () => link.close())
    child.once('exit', () => link.close())
    this.#take(link)
    try { await this.#begin(link) } catch {
      link.close()
      await end(child)
      throw new Trouble(`${found.name} didn't start in a way the app can use. If a window of the AI's browser is still open from before, close it and try again.`)
    }
    this.#opened = []
    this.#o.onChange?.()
  }

  #listen(link: Link): void {
    link.on('Target.attachedToTarget', (p, parent) => {
      const { sessionId, targetInfo: t } = p as { sessionId: string; targetInfo: TargetInfo }
      const above = parent ? this.#bySession(parent) : undefined
      if (t.type === 'iframe' && above) { this.#inner.set(sessionId, above); void above.innerFrame(sessionId, t.targetId); return }
      if (t.type !== 'page' || this.#pages.has(t.targetId)) return
      const page = new Page(link, { id: `t${++this.#count}`, target: t.targetId, session: sessionId, url: t.url, title: t.title })
      this.#pages.set(t.targetId, page)
      if (t.openerId) this.#opened.push(page)
      void page.begin().catch(() => {})
      this.#o.onChange?.()
    })
    link.on('Target.detachedFromTarget', (p) => {
      const { sessionId } = p as { sessionId: string }
      this.#inner.get(sessionId)?.leftFrame(sessionId)
      this.#inner.delete(sessionId)
      for (const [id, page] of this.#pages) if (page.session === sessionId) this.#pages.delete(id)
    })
    // Only beside the chat: the line to one page broke, for example because its tools for developers were opened. It holds again, but what was heard so far is lost.
    link.on('Side.again', (p, session) => { const page = session ? this.#bySession(session) : undefined; if (!page) return; page.news.push('The line to this page was cut for a moment and holds again. Look at the page before you go on.'); void page.begin().catch(() => {}) })
    link.on('Target.targetInfoChanged', (p) => { const t = (p as { targetInfo: TargetInfo }).targetInfo; const page = this.#pages.get(t.targetId); if (page) { page.name = t.title; page.url = t.url } })
    link.on('Browser.downloadWillBegin', (p) => { const page = [...this.#pages.values()].at(-1); page?.news.push(`The page wanted to download "${String((p as { suggestedFilename?: string }).suggestedFilename ?? 'a file').slice(0, 120)}". Nothing was saved. If the user wants it, use download with this address: ${String((p as { url?: string }).url ?? '').slice(0, 600)}`) })
    for (const method of ['Network.requestWillBeSent', 'Network.loadingFinished', 'Network.loadingFailed', 'Page.frameStartedLoading', 'Page.frameStoppedLoading', 'Page.frameNavigated', 'Page.navigatedWithinDocument', 'Page.javascriptDialogOpening', 'Page.javascriptDialogClosed', 'Page.fileChooserOpened', 'Inspector.targetCrashed', 'Runtime.exceptionThrown', 'Runtime.consoleAPICalled', 'Log.entryAdded']) link.on(method, (p, session) => { if (session) this.#bySession(session)?.hear(method, p, session) })
  }
  #bySession(session: string): Page | undefined { return this.pages().find((p) => p.session === session) ?? this.#inner.get(session) }

  /** Opens an address in this tab, or in a new one. */
  async go(url: string, tab?: Page): Promise<Page> {
    await this.start()
    const link = this.#link!
    // The empty tab from the start is used first.
    const page = tab ?? this.pages().find((p) => p.url === 'about:blank') ?? await this.#fresh(link)
    await page.go(url)
    return page
  }
  /** Several addresses at once, each in a tab of its own. One that fails doesn't hold up the others. */
  async many(urls: string[]): Promise<{ page: Page; url: string; error?: string }[]> {
    await this.start()
    const empty = this.pages().find((p) => p.url === 'about:blank'), room = MOST_TABS - this.#pages.size + (empty ? 1 : 0)
    if (urls.length > room) throw new Trouble(`${room > 0 ? `There is only room for ${room} more ${room === 1 ? 'tab' : 'tabs'}` : 'There is no room for another tab'}, so none was opened. Close tabs that are no longer needed with close_tab first.`)
    const tabs: Page[] = []
    for (const [i] of urls.entries()) tabs.push(i === 0 && empty ? empty : await this.#fresh(this.#link!))
    return Promise.all(urls.map(async (url, i) => {
      const page = tabs[i]!
      try { await page.go(url) } catch (e) { return { page, url, error: message(e) } }
      // At first a tab is called like its address.
      const now = await this.#link?.send<{ targetInfo: TargetInfo }>('Target.getTargetInfo', { targetId: page.target }).catch(() => null)
      if (now) page.name = now.targetInfo.title
      return { page, url }
    }))
  }
  async shut(page: Page): Promise<void> {
    // The last tab would take the browser with it.
    if (this.#pages.size === 1) await this.#fresh(this.#link!)
    await this.#link!.send('Target.closeTarget', { targetId: page.target })
    for (let i = 0; i < 60 && this.#pages.has(page.target); i++) await new Promise((r) => { setTimeout(r, 50) })
    if (this.#pages.has(page.target)) throw new Trouble(`${page.id} asks whether it may close. Look at it.`)
  }
  async #fresh(link: Link): Promise<Page> {
    if (this.#pages.size >= MOST_TABS) throw new Trouble('There are too many tabs. Close one with close_tab, or open the address in one of them: name it with where.')
    const { targetId } = await link.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', background: true })
    for (let i = 0; i < 100; i++) { const p = this.#pages.get(targetId); if (p) { await p.begin(); return p } await new Promise((r) => { setTimeout(r, 50) }) }
    throw new Trouble('The new tab didn\'t open.')
  }
  /** Brings the window to the front, for the user. */
  async show(tab?: Page): Promise<void> {
    await this.start()
    const page = tab ?? this.pages().at(-1)
    if (page) await this.#link!.send('Page.bringToFront', {}, page.session)
  }
  async close(): Promise<void> {
    const child = this.#child, link = this.#link
    if (!link) return
    // The pages beside the chat stay for the user. Only the AI lets go of them.
    if (!child) { this.#o.side?.leave(); link.close(); return }
    const gone = goneOf(child)
    await link.send('Browser.close', {}, undefined, 2_000).catch(() => {})
    if (!await within(gone, this.#o.politeMs ?? 10_000)) await end(child)
    link.close()
  }
  /** Goes on in a browser with a window of its own, at this address. */
  async leaveSide(url: string | undefined): Promise<void> {
    if (!this.#o.program()) throw new Trouble('No browser was found that the app can use. Install Chrome, Edge, Brave or Chromium.')
    if (url !== undefined && siteOf(url).closed) throw new Trouble('Only web pages can be opened.')
    if (this.beside) await this.close()
    this.outside = true
    try { if (url === undefined) await this.show(); else await this.show(await this.go(url)) } catch (e) { if (!this.open) this.outside = false; throw e }
  }
  /** Deletes the profile with everything in it. It holds nothing that belongs to the user's own browser. */
  async forget(): Promise<void> {
    await this.close()
    if (this.#o.side?.there) await this.#o.side.forget()
    await rm(this.#o.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    this.#o.onChange?.()
  }
}
export { siteOf }
