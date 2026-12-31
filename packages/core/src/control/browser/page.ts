import { open } from 'node:fs/promises'
import type { Item } from '../outline.ts'
import { Trouble, type Owner, type Picture, type Spot, type Thing } from '../types.ts'
import { isOwn, PageFaults } from './faults.ts'
import type { Link } from './link.ts'

interface AX { nodeId: string; ignored: boolean; role?: { value: string }; name?: { value?: string }; value?: { value?: unknown }; properties?: { name: string; value: { value?: unknown } }[]; childIds?: string[]; parentId?: string; backendDOMNodeId?: number }
interface Known extends Thing { session: string; node: number; role: string; gone?: boolean }
interface Frame { frame: { id: string; url: string; loaderId: string }; childFrames?: Frame[] }
interface Got { resource: { success: boolean; netErrorName?: string; httpStatusCode?: number; stream?: string; headers?: Record<string, string> } }
interface Seen { click: Set<number>; pictures: Map<number, { url: string; large: boolean }> }
const nothingSeen = (): Seen => ({ click: new Set(), pictures: new Map() })
export interface Asking { type: string; message: string }

const KIND: Record<string, string> = {
  link: 'link', button: 'button', textbox: 'field', searchbox: 'search field', combobox: 'choice', checkbox: 'checkbox', radio: 'option', switch: 'switch', menuitem: 'menu item', menuitemcheckbox: 'menu item', menuitemradio: 'menu item',
  tab: 'tab', slider: 'slider', spinbutton: 'number field', option: 'option', treeitem: 'item', listbox: 'list', disclosuretriangle: 'button', popupbutton: 'button', togglebutton: 'button', colorwell: 'button', date: 'field', datetime: 'field', inputtime: 'field',
}
const FIELDS = new Set(['textbox', 'searchbox', 'spinbutton', 'combobox', 'date', 'datetime', 'inputtime'])
const PLACES: Record<string, string> = { navigation: 'navigation', main: 'main part', dialog: 'dialog', alertdialog: 'dialog', contentinfo: 'bottom of the page' }
/** They sit in a line of text and don't start a new one. */
const INLINE = new Set(['statictext', 'link', 'button', 'strong', 'emphasis', 'code', 'mark', 'subscript', 'superscript', 'time', 'insertion', 'deletion', 'abbr', 'labeltext'])
const CARD = /\b(cc-|card.?(number|no\b)|cvv|cvc|csc|security.?code|iban|kartennummer|num[eé]ro de carte|carte bancaire|n[uú]mero de (la )?tarjeta|numero (della )?carta)/i
const CODE = /one-time-code|\b(otp|2fa|verification code|code de v[eé]rification|best[aä]tigungscode)\b/i
const SEARCH = /\b(search|suche|suchen|recherche|rechercher|buscar|cerca|pesquisar|zoeken)\b|^q$/i
const MOST = 6_000

/** One tab of the AI's browser, read as a list of things and used by their numbers. */
export class Page implements Spot {
  readonly what = 'page' as const
  readonly id: string
  readonly target: string
  readonly session: string
  url: string
  name: string
  /** The page asks something and waits. */
  asking: Asking | null = null
  crashed = false
  /** Notes for the model about things that happened on their own. */
  news: string[] = []
  /** What it reports about itself, when it is served by this computer. */
  readonly faults = new PageFaults()
  #listens = false
  #link: Link
  #known = new Map<number, Known>()
  #numbers = new Map<string, number>()
  #next = 1
  /** Frames of other sites run on their own and have their own line. */
  #inner = new Map<string, { session: string; frame: string }>()
  #busy = new Set<string>()
  #changed = Date.now()
  #loading = false
  #facts = new Map<string, Record<string, string>>()

  constructor(link: Link, o: { id: string; target: string; session: string; url: string; title: string }) { this.#link = link; this.id = o.id; this.target = o.target; this.session = o.session; this.url = o.url; this.name = o.title }

  async begin(): Promise<void> {
    await this.#start(this.session)
    await this.#send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
    this.#listens = false
    this.#listen()
  }
  async #start(session: string): Promise<void> {
    await Promise.all([
      this.#link.send('Page.enable', {}, session), this.#link.send('DOM.enable', {}, session), this.#link.send('Accessibility.enable', {}, session), this.#link.send('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }, session),
      this.#link.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, session),
    ])
  }
  /** Only pages of one's own are asked for their errors. The browser then also tells those from before. */
  #listen(): void {
    const own = isOwn(this.url)
    if (own === this.#listens) return
    this.#listens = own
    if (!own) this.faults.forget()
    for (const part of ['Runtime', 'Log']) void this.#send(`${part}.${own ? 'enable' : 'disable'}`).catch(() => {})
  }
  /** When something last happened in it. */
  get moved(): number { return this.#changed }
  title(): string { return this.name }
  /** Where the links lead that were on it at the last look. */
  links(): string[] { return [...this.#known.values()].flatMap((k) => k.link ?? []) }
  owner(): Owner { return siteOf(this.url) }
  thing(n: number): Thing | null { const k = this.#known.get(n); return k && !k.gone ? k : null }
  #send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}, session = this.session, limit?: number): Promise<T> { return this.#link.send<T>(method, params, session, limit) }

  /** Called by the browser for everything that happens in this tab. */
  hear(method: string, p: Record<string, unknown>, session: string): void {
    if (method === 'Network.requestWillBeSent') { if (p.type !== 'EventSource' && p.type !== 'WebSocket') this.#busy.add(p.requestId as string); this.#changed = Date.now() }
    else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') { this.#busy.delete(p.requestId as string); this.#changed = Date.now() }
    else if (method === 'Page.frameStartedLoading' && session === this.session) { this.#loading = true; this.#changed = Date.now() }
    else if (method === 'Page.frameStoppedLoading' && session === this.session) { this.#loading = false; this.#changed = Date.now() }
    else if (method === 'Page.frameNavigated') {
      const f = p.frame as { id: string; url: string; parentId?: string; urlFragment?: string }
      if (session === this.session && !f.parentId) { this.url = f.url + (f.urlFragment ?? ''); for (const k of this.#known.values()) k.gone = true; this.#numbers.clear(); this.#facts.clear(); this.#busy.clear(); this.asking = null }
      if (session === this.session && !f.parentId) { this.faults.fresh(); this.#listen() }
      this.#changed = Date.now()
    } else if (method === 'Page.navigatedWithinDocument' && session === this.session) this.url = p.url as string
    else if (method === 'Page.javascriptDialogOpening') {
      this.asking = { type: p.type as string, message: (p.message as string) ?? '' }
      // A mere message is noted and closed. A question waits for an answer.
      if (p.type === 'alert') { this.news.push(`The page said: "${this.asking.message.slice(0, 500)}"`); this.asking = null; void this.#link.send('Page.handleJavaScriptDialog', { accept: true }, session).catch(() => {}) }
    } else if (method === 'Page.javascriptDialogClosed') this.asking = null
    else if (method === 'Page.fileChooserOpened') this.news.push('The page wants a file to be chosen. You can\'t do that. Ask the user with hand_over.')
    else if (method === 'Inspector.targetCrashed') this.crashed = true
    else if (this.#listens && session === this.session) this.faults.hear(method, p)
  }
  async innerFrame(session: string, frame: string): Promise<void> { this.#changed = Date.now(); this.#inner.set(session, { session, frame }); await this.#start(session).catch(() => {}); this.#changed = Date.now() }
  leftFrame(session: string): void { this.#inner.delete(session) }

  /** Waits until the page has come to rest, but never long. */
  async settle(limitMs = 6_000): Promise<void> {
    const started = Date.now()
    await sleep(120)
    while (Date.now() - started < (this.#loading ? Math.max(limitMs, 15_000) : limitMs) && !this.asking && !this.crashed && !this.#link.closed) {
      if (!this.#loading && Date.now() - this.#changed > (this.#busy.size ? 1_500 : 350)) return
      await sleep(80)
    }
  }
  async go(url: string): Promise<void> {
    this.#check()
    const r = await this.#send<{ errorText?: string }>('Page.navigate', { url }, this.session, 40_000)
    if (r.errorText && r.errorText !== 'net::ERR_ABORTED') throw new Trouble(UNREACHED[r.errorText] ?? `The page didn't open: ${r.errorText.replace('net::', '')}.`)
    await this.settle(12_000)
  }
  async back(): Promise<void> {
    const { currentIndex, entries } = await this.#send<{ currentIndex: number; entries: { id: number; url: string }[] }>('Page.getNavigationHistory')
    const last = entries[currentIndex - 1]
    if (!last || !/^https?:/.test(last.url)) throw new Trouble('There is no earlier page in this tab.')
    await this.#send('Page.navigateToHistoryEntry', { entryId: last.id })
    await this.settle(12_000)
  }

  async read(): Promise<Item[]> {
    this.#check()
    if (this.asking) return this.#question(this.asking)
    const { frameTree } = await this.#send<{ frameTree: Frame }>('Page.getFrameTree')
    const inside = new Map<number, Item[]>(), elsewhere = [...this.#inner.values()]
    // Frames of the same site, from the innermost outwards, then the page around them.
    const deep = async (f: Frame, session: string, top: boolean): Promise<Item[]> => {
      const owner = (frameId: string): Promise<{ backendNodeId: number } | null> => this.#send<{ backendNodeId: number }>('DOM.getFrameOwner', { frameId }, session).catch(() => null)
      for (const c of f.childFrames ?? []) {
        if (elsewhere.some((i) => i.frame === c.frame.id)) continue
        const items = await deep(c, session, false).catch(() => []), at = await owner(c.frame.id)
        if (at && items.length) inside.set(at.backendNodeId, items)
      }
      // Frames of other sites run in a process of their own, and the page around them doesn't list them.
      if (top) for (const i of [...elsewhere]) {
        const at = i.session === session ? null : await owner(i.frame)
        if (!at) continue
        elsewhere.splice(elsewhere.indexOf(i), 1)
        const items = await this.#send<{ frameTree: Frame }>('Page.getFrameTree', {}, i.session).then((r) => deep(r.frameTree, i.session, true)).catch(() => [])
        if (items.length) inside.set(at.backendNodeId, items)
      }
      const [{ nodes }, clickable] = await Promise.all([this.#send<{ nodes: AX[] }>('Accessibility.getFullAXTree', { ...(top ? {} : { frameId: f.frame.id }) }, session), top ? this.#clickable(session) : nothingSeen()])
      if (top && session === this.session) this.name = nodes.find((n) => !n.parentId)?.name?.value?.trim() || this.name
      return this.#list(nodes, session, clickable, inside)
    }
    for (const k of this.#known.values()) k.gone = true
    const items = await deep(frameTree, this.session, true)
    await this.#fields()
    for (const i of items) { const k = i.n === null ? undefined : this.#known.get(i.n); if (k?.secret) { i.value = i.value ? 'something hidden' : i.value; i.states = [...(i.states ?? []), 'only the user may fill this in'] } else if (k?.search && i.kind === 'field') i.kind = k.kind = 'search field' }
    return items
  }

  /** Nodes that react to a click although nothing says so, such as a row built from plain boxes. And the pictures, with their address and size. */
  async #clickable(session: string): Promise<Seen> {
    try {
      const { documents, strings } = await this.#send<{ documents: { nodes: { backendNodeId: number[]; isClickable?: { index: number[] }; currentSourceURL?: { index: number[]; value: number[] } }; layout: { nodeIndex: number[]; bounds: number[][] } }[]; strings: string[] }>('DOMSnapshot.captureSnapshot', { computedStyles: [] }, session)
      const pictures: Seen['pictures'] = new Map()
      for (const { nodes, layout } of documents) {
        const box = new Map(layout.nodeIndex.map((n, i) => [n, layout.bounds[i]!]))
        nodes.currentSourceURL?.index.forEach((n, i) => {
          const url = strings[nodes.currentSourceURL!.value[i]!] ?? '', [, , w = 0, h = 0] = box.get(n) ?? []
          if (/^(https?:|data:image\/)/i.test(url)) pictures.set(nodes.backendNodeId[n]!, { url, large: w >= 100 && h >= 80 })
        })
      }
      return { click: new Set(documents.flatMap((d) => d.nodes.isClickable?.index.map((i) => d.nodes.backendNodeId[i]!) ?? [])), pictures }
    } catch { return nothingSeen() }
  }

  #list(nodes: AX[], session: string, { click: clickable, pictures }: Seen, inside: Map<number, Item[]>): Item[] {
    const all = new Map(nodes.map((n) => [n.nodeId, n]))
    const root = nodes.find((n) => !n.parentId) ?? nodes[0]
    const out: Item[] = []
    let block = 0, last = -1
    const role = (n: AX): string => (n.role?.value ?? '').toLowerCase()
    const prop = (n: AX, name: string): unknown => n.properties?.find((p) => p.name === name)?.value.value
    const kids = (n: AX): AX[] => (n.childIds ?? []).flatMap((id) => all.get(id) ?? [])
    const textOf = (n: AX): string => { let t = ''; const go = (x: AX): void => { if (t.length > 400) return; if (!x.ignored && role(x) === 'statictext') { t += ` ${x.name?.value ?? ''}`; return } for (const k of kids(x)) go(k) }; go(n); return t.trim() }
    const usable = (n: AX): boolean => { let found = false; const go = (x: AX): void => { if (found) return; if (!x.ignored && KIND[role(x)]) { found = true; return } for (const k of kids(x)) go(k) }; for (const k of kids(n)) go(k); return found }
    const put = (i: Item): void => { if (out.length < MOST) { out.push({ ...i, inline: last === block }); last = block } }
    const number = (n: AX, thing: Omit<Known, 'n' | 'session' | 'node' | 'role'>): number => {
      const key = `${session} ${n.backendDOMNodeId}`
      const at = this.#numbers.get(key) ?? this.#next++
      this.#numbers.set(key, at)
      this.#known.set(at, { ...thing, n: at, session, node: n.backendDOMNodeId!, role: role(n) })
      return at
    }
    /** The largest picture inside a link: galleries show a small one that leads to the page of the large one. */
    const within = (n: AX): string | undefined => { let found: string | undefined; const go = (x: AX): void => { const p = x.backendDOMNodeId === undefined ? undefined : pictures.get(x.backendDOMNodeId); if (p && (p.large || !found)) found = p.url; for (const k of kids(x)) go(k) }; go(n); return found }
    const walk = (n: AX, inRow: boolean): void => {
      const r = role(n), name = n.name?.value ?? ''
      const seen = n.backendDOMNodeId === undefined ? undefined : pictures.get(n.backendDOMNodeId)
      if (seen?.large) { const label = name.slice(0, 200); put({ n: number(n, { kind: 'picture', name: label, source: seen.url }), kind: 'picture', name: label }); return }
      const frame = n.backendDOMNodeId === undefined ? undefined : inside.get(n.backendDOMNodeId)
      if (frame) { block++; last = -1; out.push(...frame); block++; return }
      if (r === 'inlinetextbox') return
      if (r === 'linebreak') { block++; return }
      if (!n.ignored) {
        if (r === 'statictext') { if (name.trim()) put({ n: null, kind: 'text', name }); return }
        const kind = KIND[r]
        const plainList = r === 'listbox' && kids(n).length > 0
        if (kind && !plainList && n.backendDOMNodeId !== undefined && prop(n, 'hidden') !== true) {
          if (!inRow && !INLINE.has(r)) block++
          const url = r === 'link' ? String(prop(n, 'url') ?? '') : ''
          // A link that only points to this page itself is often a button in disguise.
          const link = /^https?:/.test(url) && url.split('#')[0] !== this.url.split('#')[0] ? url : undefined
          const label = name || (r === 'link' || r === 'button' ? textOf(n) : '') || String(prop(n, 'placeholder') ?? '')
          const value = n.value?.value === undefined || n.value.value === '' ? (FIELDS.has(r) && r !== 'combobox' ? '' : undefined) : String(n.value.value)
          const states: string[] = []
          const on = prop(n, 'checked') ?? prop(n, 'pressed')
          if (on !== undefined) states.push(on === 'true' || on === true ? 'on' : on === 'mixed' ? 'partly on' : 'off')
          if (prop(n, 'expanded') === true) states.push('open')
          if (prop(n, 'expanded') === false) states.push('closed')
          if (prop(n, 'selected') === true) states.push('chosen')
          if (prop(n, 'disabled') === true) states.push('greyed out')
          if (prop(n, 'readonly') === true) states.push('read only')
          if (prop(n, 'required') === true && !value) states.push('needed')
          if (prop(n, 'invalid') === 'true') states.push('not accepted')
          const options: string[] = []
          if (r === 'combobox' || r === 'listbox') { const go = (x: AX): void => { if (role(x) === 'option' || role(x) === 'menulistoption') options.push(x.name?.value ?? ''); else kids(x).forEach(go) }; kids(n).forEach(go) }
          if (options.length && states.at(-1) === 'closed') states.pop()
          if (options.length) states.push(`choices: ${options.slice(0, 25).join('; ')}${options.length > 25 ? ` and ${options.length - 25} more` : ''}`)
          const source = r === 'link' ? within(n) : undefined
          const at = number(n, { kind, name: label, ...(link ? { link } : {}), ...(source ? { source } : {}), ...(prop(n, 'multiline') === true ? { long: true } : {}), ...(r === 'searchbox' ? { search: true } : {}) })
          put({ n: at, kind, name: label, ...(value !== undefined ? { value } : {}), ...(states.length ? { states } : {}) })
          if (!inRow && !INLINE.has(r)) block++
          // What is inside a usable thing is its name. Only a menu or a tree goes on below it.
          if (r === 'treeitem' || r === 'menuitem') for (const k of kids(n)) if (['group', 'menu'].includes(role(k))) walk(k, false)
          return
        }
        if (r === 'heading') {
          block++
          // A heading that is a link is shown as that link, so it can be pressed.
          if (usable(n)) { put({ n: null, kind: 'text', name: '#' }); for (const k of kids(n)) walk(k, true) } else put({ n: null, kind: 'heading', name: name || textOf(n) })
          block++
          return
        }
        if ((r === 'image' || r === 'img') && !kids(n).length) { if (name.trim()) put({ n: null, kind: 'text', name: `(picture: ${name.slice(0, 200)})` }); return }
        if (PLACES[r]) { block++; put({ n: null, kind: PLACES[r], name }); block++ }
      }
      if (n.backendDOMNodeId !== undefined && clickable.has(n.backendDOMNodeId) && !PLACES[r] && r !== 'rootwebarea') {
        const text = textOf(n) || name
        if (text && text.length < 200 && !usable(n)) { if (!inRow) block++; put({ n: number(n, { kind: 'item', name: text }), kind: 'item', name: text }); if (!inRow) block++; return }
      }
      const row = r === 'row'
      const starts = !inRow && !n.ignored && !INLINE.has(r)
      if (starts || row) block++
      kids(n).forEach((k, i) => { if (row && i && /cell|header/.test(role(k))) put({ n: null, kind: 'text', name: '|' }); walk(k, inRow || row) })
      if (starts || row) block++
    }
    if (root) walk(root, false)
    return out
  }

  /** Still there, and still called the same. */
  async sure(t: Thing): Promise<void> { await this.#same(t) }

  /** Fetches a file the way the page itself would, into a file of the app. Nothing of it is run or shown. */
  async fetch(url: string, to: string, limit: number, limitMs = 60_000): Promise<{ type?: string; disposition?: string }> {
    this.#check()
    // A line of its own. Cutting it ends the loading, also of a file that never ends.
    const { sessionId: session } = await this.#link.send<{ sessionId: string }>('Target.attachToTarget', { targetId: this.target, flatten: true })
    try { return await this.#fetched(url, to, limit, session, limitMs) } catch (e) { throw e instanceof Error && !(e instanceof Trouble) && /doesn't react/.test(e.message) ? new Trouble('The file took too long, so the app gave up.') : e } finally { void this.#link.send('Target.detachFromTarget', { sessionId: session }).catch(() => {}) }
  }
  async #fetched(url: string, to: string, limit: number, session: string, limitMs: number): Promise<{ type?: string; disposition?: string }> {
    const large = (): Trouble => new Trouble(`This file is larger than ${Math.round(limit / 1e6)} MB. The app doesn't fetch files of that size. The user can download it in their own browser.`)
    const { frameTree } = await this.#send<{ frameTree: Frame }>('Page.getFrameTree', {}, session)
    const { resource: r } = await this.#send<Got>('Network.loadNetworkResource', { frameId: frameTree.frame.id, url, options: { disableCache: false, includeCredentials: true } }, session, limitMs)
    const head = (name: string): string | undefined => Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1]
    if (!r.success || !r.stream) throw new Trouble(r.httpStatusCode && r.httpStatusCode >= 400 ? `The site didn't give the file (answer ${r.httpStatusCode}).` : `The file couldn't be fetched${r.netErrorName ? ` (${r.netErrorName.replace('net::', '')})` : ''}.`)
    const out = await open(to, 'w')
    let bytes = 0
    try {
      if (Number(head('content-length') ?? 0) > limit) throw large()
      for (;;) {
        const part = await this.#send<{ data: string; base64Encoded?: boolean; eof: boolean }>('IO.read', { handle: r.stream, size: 1 << 20 }, session)
        const data = Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8')
        bytes += data.length
        if (bytes > limit) throw large()
        await out.write(data)
        if (part.eof) break
      }
    } finally { await out.close(); await this.#send('IO.close', { handle: r.stream }, session).catch(() => {}) }
    return { type: head('content-type'), disposition: head('content-disposition') }
  }

  /** Looks at the fields themselves: a password field doesn't show in the list of things. */
  async #fields(): Promise<void> {
    const fields = [...this.#known.values()].filter((k) => !k.gone && FIELDS.has(k.role)).slice(0, 150)
    await Promise.all(fields.map(async (k) => {
      const key = `${k.session} ${k.node}`
      let facts = this.#facts.get(key)
      if (!facts) {
        const { node } = await this.#send<{ node: { nodeName: string; attributes?: string[] } }>('DOM.describeNode', { backendNodeId: k.node }, k.session).catch(() => ({ node: { nodeName: '', attributes: [] } }))
        facts = { tag: node.nodeName.toLowerCase() }
        for (let i = 0; i + 1 < (node.attributes?.length ?? 0); i += 2) facts[node.attributes![i]!.toLowerCase()] = node.attributes![i + 1]!
        this.#facts.set(key, facts)
      }
      const words = [facts.autocomplete, facts.name, facts.id, facts.placeholder, facts['aria-label'], k.name].filter(Boolean).join(' ')
      if (facts.type === 'password' || /\b(current|new)-password\b/.test(facts.autocomplete ?? '')) k.secret = 'password'
      else if (CARD.test(words) || (facts.autocomplete ?? '').includes('cc-')) k.secret = 'card'
      else if (CODE.test(words)) k.secret = 'code'
      if (facts.type === 'search' || SEARCH.test(k.name) || SEARCH.test(facts.name ?? '') || SEARCH.test(facts.placeholder ?? '')) k.search = true
      if (facts.tag === 'textarea') k.long = true
    }))
  }

  #question(q: Asking): Item[] {
    const add = (name: string, yes: boolean): Item => { const n = this.#next++; this.#known.set(n, { n, kind: 'button', name, session: this.session, node: yes ? -1 : -2, role: 'button', ...(yes ? { question: q.message || (q.type === 'beforeunload' ? 'Leave this page? What was typed is lost.' : 'The page asks something.') } : {}) }); return { n, kind: 'button', name } }
    for (const k of this.#known.values()) if (k.node < 0) k.gone = true
    return [{ n: null, kind: 'text', name: `The page asks: ${q.message || (q.type === 'beforeunload' ? 'Leave this page? What was typed is lost.' : '')}` }, add('OK', true), add('Cancel', false)]
  }

  /** The things of a page can change between the question to the user and the click. So the thing is looked at once more. */
  async #same(t: Thing): Promise<Known> {
    this.#check()
    const k = this.#known.get(t.n)
    if (!k || k.gone) throw new Trouble(`Number ${t.n} is no longer there. Look again.`)
    if (k.node < 0) return k
    const { nodes } = await this.#send<{ nodes: AX[] }>('Accessibility.getPartialAXTree', { backendNodeId: k.node, fetchRelatives: false }, k.session).catch(() => ({ nodes: [] as AX[] }))
    const now = nodes[0]
    if (!now) throw new Trouble(`Number ${t.n} is no longer there. Look again.`)
    const name = now.name?.value
    if (name && k.name && k.kind !== 'item' && name.trim() !== k.name.trim()) throw new Trouble(`Number ${t.n} is now called "${name.slice(0, 100)}", so nothing was done. Look again.`)
    if (now.properties?.some((p) => p.name === 'disabled' && p.value.value === true)) throw new Trouble(`"${k.name}" is greyed out, so it can't be used now.`)
    return k
  }
  #check(): void {
    if (this.crashed) throw new Trouble('This page crashed. Open it again.')
    if (this.#link.closed) throw new Trouble('The browser was closed.')
  }

  async press(t: Thing, double = false): Promise<string | void> {
    const k = await this.#same(t)
    if (k.node < 0) { this.asking = null; await this.#send('Page.handleJavaScriptDialog', { accept: k.node === -1 }); return this.settle() }
    await this.#guarded(async () => {
      const at = await this.#middle(k)
      if (at) {
        const over = await this.#covered(k, at.x, at.y)
        if (over) throw new Trouble(`Something lies on top of "${k.name}"${over === true ? '' : `: ${over}`}. Close that first.`)
        await this.#click(at.x, at.y, double)
      } else await this.#call(k, 'function () { this.click() }')
    })
  }
  /** Runs a step without letting the page open a window of the system. */
  async #guarded(run: () => Promise<void>): Promise<void> {
    await this.#send('Page.setInterceptFileChooserDialog', { enabled: true }).catch(() => {})
    try { await run(); await this.settle() } finally { if (!this.#link.closed && !this.asking) await this.#send('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {}) }
  }
  async #click(x: number, y: number, double: boolean): Promise<void> {
    const mouse = (type: string, count: number): Promise<unknown> => this.#send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: count })
    await mouse('mouseMoved', 0)
    for (const count of double ? [1, 2] : [1]) {
      await mouse('mousePressed', count)
      // The answer to letting go can hang while the page asks something.
      await Promise.race([mouse('mouseReleased', count), this.#asked()])
    }
  }
  async #asked(): Promise<void> { for (let i = 0; i < 200 && !this.asking; i++) await sleep(50) }
  /** The middle of a thing as seen in the tab, or null when it has no place of its own. */
  async #middle(k: Known): Promise<{ x: number; y: number } | null> {
    await this.#send('DOM.scrollIntoViewIfNeeded', { backendNodeId: k.node }, k.session).catch(() => {})
    const r = await this.#send<{ quads: number[][] }>('DOM.getContentQuads', { backendNodeId: k.node }, k.session).catch(() => null)
    const q = r?.quads.find((p) => Math.abs((p[2]! - p[0]!) * (p[5]! - p[1]!)) > 1)
    if (!q) return null
    const off = await this.#offset(k.session)
    return { x: (q[0]! + q[2]! + q[4]! + q[6]!) / 4 + off.x, y: (q[1]! + q[3]! + q[5]! + q[7]!) / 4 + off.y }
  }
  /** Where a frame of another site begins. */
  async #offset(session: string): Promise<{ x: number; y: number }> {
    const inner = this.#inner.get(session)
    if (!inner) return { x: 0, y: 0 }
    const { backendNodeId } = await this.#send<{ backendNodeId: number }>('DOM.getFrameOwner', { frameId: inner.frame })
    const { model } = await this.#send<{ model: { content: number[] } }>('DOM.getBoxModel', { backendNodeId })
    return { x: model.content[0]!, y: model.content[1]! }
  }
  async #covered(k: Known, x: number, y: number): Promise<string | boolean> {
    if (k.session !== this.session) return false
    const hit = await this.#send<{ backendNodeId: number }>('DOM.getNodeForLocation', { x: Math.round(x), y: Math.round(y), includeUserAgentShadowDOM: true }).catch(() => null)
    if (!hit || hit.backendNodeId === k.node) return false
    const [mine, top] = await Promise.all([k.node, hit.backendNodeId].map((n) => this.#send<{ object: { objectId?: string } }>('DOM.resolveNode', { backendNodeId: n })))
    if (!mine?.object.objectId || !top?.object.objectId) return false
    const r = await this.#send<{ result: { value?: string | false } }>('Runtime.callFunctionOn', { objectId: mine.object.objectId, arguments: [{ objectId: top.object.objectId }], returnByValue: true, functionDeclaration: 'function (top) { const up = (n) => n.parentNode || n.host; for (let n = top; n; n = up(n)) if (n === this) return false; for (let n = this; n; n = up(n)) if (n === top) return false; const label = top.closest && top.closest("label"); if (label && (label.control === this || label.contains(this))) return false; const e = top.nodeType === 1 ? top : top.parentElement; return (e && (e.innerText || e.getAttribute("aria-label")) || "").trim().slice(0, 80) }' })
    return r.result.value === undefined || r.result.value === false ? false : r.result.value || true
  }
  async #call(k: Known, code: string, args: unknown[] = []): Promise<unknown> {
    const { object } = await this.#send<{ object: { objectId?: string } }>('DOM.resolveNode', { backendNodeId: k.node }, k.session)
    const r = await this.#send<{ result: { value?: unknown }; exceptionDetails?: { text: string } }>('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: code, arguments: args.map((value) => ({ value })), returnByValue: true, userGesture: true }, k.session)
    if (r.exceptionDetails) throw new Trouble('The page didn\'t accept this.')
    return r.result.value
  }

  async type(t: Thing, text: string, enter: boolean): Promise<string | void> {
    const k = await this.#same(t)
    if (k.secret) throw new Trouble('Only the user may fill this in. Use hand_over.')
    if (!FIELDS.has(k.role)) throw new Trouble(`"${k.name}" is a ${k.kind}, not a field. Press it instead.`)
    if (this.#facts.get(`${k.session} ${k.node}`)?.tag === 'select') {
      const r = await this.#call(k, 'function (want) { const w = want.trim().toLowerCase(); const o = [...this.options]; const hit = o.find((x) => x.text.trim().toLowerCase() === w) || o.find((x) => x.text.trim().toLowerCase().startsWith(w)); if (!hit) return "no"; this.value = hit.value; hit.selected = true; this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true })); return "yes" }', [text])
      if (r !== 'yes') throw new Trouble(`"${text}" is not one of its choices.`)
      return this.settle()
    }
    await this.#guarded(async () => {
      await this.#send('DOM.scrollIntoViewIfNeeded', { backendNodeId: k.node }, k.session).catch(() => {})
      await this.#send('DOM.focus', { backendNodeId: k.node }, k.session).catch(async () => { const at = await this.#middle(k); if (at) await this.#click(at.x, at.y, false) })
      await this.#call(k, 'function () { if (this.select && "value" in this) { try { this.select() } catch {} } else { const s = this.ownerDocument.getSelection(); s.selectAllChildren(this) } }')
      if (text) await this.#send('Input.insertText', { text }, k.session)
      else await this.#key('Delete', k.session)
      const now = await this.#call(k, 'function () { return "value" in this ? this.value : this.innerText }')
      if (typeof now === 'string' && text && !now.replace(/\s/g, '')) await this.#call(k, 'function (v) { this.focus(); if ("value" in this) { const p = Object.getPrototypeOf(this); const d = Object.getOwnPropertyDescriptor(p, "value"); d && d.set ? d.set.call(this, v) : (this.value = v) } this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true })) }', [text])
      if (enter) await this.#key('Enter', k.session)
    })
  }

  async keys(keys: string): Promise<void> { await this.#guarded(async () => { this.#check(); await this.#key(keys, this.session) }) }
  async #key(name: string, session: string): Promise<void> {
    const parts = name.split('+').map((p) => p.trim())
    const last = parts.pop()!
    const modifiers = parts.reduce((n, p) => n | ({ alt: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, shift: 8 }[p.toLowerCase()] ?? 0), 0)
    const known = KEYS[last.toLowerCase()] ?? (last.length === 1 ? { key: last, code: `Key${last.toUpperCase()}`, vk: last.toUpperCase().charCodeAt(0) } : null)
    if (!known) throw new Trouble(`There is no key called ${last}.`)
    // The page gets the shortcut and the browser is told what it means, because a shortcut sent this way does nothing by itself.
    const commands = modifiers & 6 ? { a: ['selectAll'], c: ['copy'], x: ['cut'], z: ['undo'], y: ['redo'] }[last.toLowerCase()] : undefined
    const base = { modifiers, key: known.key, code: known.code, windowsVirtualKeyCode: known.vk }
    await Promise.race([this.#link.send('Input.dispatchKeyEvent', { ...base, type: known.text && !(modifiers & 7) ? 'keyDown' : 'rawKeyDown', ...(known.text && !(modifiers & 7) ? { text: known.text } : {}), ...(commands ? { commands } : {}) }, session), this.#asked()])
    if (!this.asking) await this.#link.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' }, session).catch(() => {})
  }
  async scroll(direction: 'up' | 'down', t?: Thing): Promise<void> {
    this.#check()
    const view = await this.size()
    const k = t ? await this.#same(t) : null
    const at = k ? await this.#middle(k) : null
    await this.#send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at?.x ?? view.width / 2, y: at?.y ?? view.height / 2, deltaX: 0, deltaY: (direction === 'down' ? 0.85 : -0.85) * view.height })
    await sleep(250)
    await this.settle(3_000)
  }
  /** `dots` is how many dots of the screen one dot of the page takes. */
  async size(): Promise<{ width: number; height: number; dots: number }> {
    type View = { clientWidth: number; clientHeight: number }
    const { cssVisualViewport: v, cssLayoutViewport: css, layoutViewport: real } = await this.#send<{ cssVisualViewport: View; cssLayoutViewport: View; layoutViewport?: View }>('Page.getLayoutMetrics')
    return { width: v.clientWidth, height: v.clientHeight, dots: Math.max(1, (real?.clientWidth ?? 0) / Math.max(1, css.clientWidth)) }
  }
  async picture(): Promise<Picture> {
    this.#check()
    const { width, height, dots } = await this.size()
    const { data } = await this.#send<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality: 75, clip: { x: 0, y: 0, width, height, scale: Math.min(1, 1_280 / (Math.max(width, height) * dots)) }, captureBeyondViewport: false }, this.session, 20_000)
    return { type: 'image/jpeg', data: Buffer.from(data, 'base64') }
  }
  async at(x: number, y: number): Promise<Thing | null> {
    const v = await this.size()
    const hit = await this.#send<{ backendNodeId: number }>('DOM.getNodeForLocation', { x: Math.round((x / 1_000) * v.width), y: Math.round((y / 1_000) * v.height) }).catch(() => null)
    if (!hit) return null
    const { nodes } = await this.#send<{ nodes: AX[] }>('Accessibility.getPartialAXTree', { backendNodeId: hit.backendNodeId, fetchRelatives: true }).catch(() => ({ nodes: [] as AX[] }))
    // From the innermost outwards to the first thing that can be used.
    const known = [...this.#known.values()].filter((k) => !k.gone && k.session === this.session)
    for (const n of nodes) { const k = known.find((x) => x.node === n.backendDOMNodeId); if (k) return k }
    const named = nodes.find((n) => !n.ignored && KIND[(n.role?.value ?? '').toLowerCase()])
    return named ? { n: 0, kind: KIND[named.role!.value.toLowerCase()]!, name: named.name?.value ?? '' } : null
  }
  async pressAt(x: number, y: number, double = false): Promise<void> {
    const v = await this.size()
    await this.#guarded(() => this.#click((x / 1_000) * v.width, (y / 1_000) * v.height, double))
  }
}

const KEYS: Record<string, { key: string; code: string; vk: number; text?: string }> = {
  enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' }, tab: { key: 'Tab', code: 'Tab', vk: 9 }, escape: { key: 'Escape', code: 'Escape', vk: 27 }, esc: { key: 'Escape', code: 'Escape', vk: 27 }, space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
  backspace: { key: 'Backspace', code: 'Backspace', vk: 8 }, delete: { key: 'Delete', code: 'Delete', vk: 46 }, up: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 }, down: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 }, left: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 }, right: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  home: { key: 'Home', code: 'Home', vk: 36 }, end: { key: 'End', code: 'End', vk: 35 }, pageup: { key: 'PageUp', code: 'PageUp', vk: 33 }, pagedown: { key: 'PageDown', code: 'PageDown', vk: 34 },
}
const UNREACHED: Record<string, string> = {
  'net::ERR_NAME_NOT_RESOLVED': 'There is no such address.', 'net::ERR_INTERNET_DISCONNECTED': 'This computer is offline.', 'net::ERR_CONNECTION_REFUSED': 'Nothing answers at this address.', 'net::ERR_CONNECTION_TIMED_OUT': 'The site didn\'t answer in time.',
}
const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })

/** Whose page this is. Only ordinary web pages can be used. */
export function siteOf(url: string): Owner {
  let u: URL
  try { u = new URL(url) } catch { return { kind: 'site', id: 'unknown', name: 'an unknown page', closed: 'This is not a web page.' } }
  if (url === 'about:blank') return { kind: 'site', id: 'blank', name: 'an empty page' }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { kind: 'site', id: u.protocol, name: 'a page of the browser itself', closed: 'Only web pages can be used, not pages of the browser itself or files.' }
  const id = u.host.replace(/^www\./, '')
  const h = u.hostname.replace(/^\[|\]$/g, '')
  const local = h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || !/[.:]/.test(h) || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(h) || /^(::1$|f[cd]|fe80)/i.test(h)
  return { kind: 'site', id, name: id, ...(local ? { local: true } : {}) }
}
