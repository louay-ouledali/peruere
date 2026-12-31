import path from 'node:path'
import type { Item } from '../outline.ts'
import type { Thing } from '../types.ts'
import { png } from '../png.ts'

/**
 * Windows' own list of what is on the screen (UI Automation), called through koffi. It is the same interface screen readers use.
 * The numbers of the methods come from the type library inside UIAutomationCore.dll. Published COM interfaces never change.
 * Nothing here touches a driver or a system setting.
 */
export interface WindowInfo { hwnd: string; title: string; program: string; pid: number; minimized: boolean }
export interface AppInfo { name: string; id: string }
export interface Reading { items: Item[]; things: Thing[]; hidden: boolean }
export class Problem extends Error {}
/** The thing has no button that works from outside. A real click is needed. */
export const NEEDS_MOUSE = 'needs-mouse'

type Ptr = unknown
type Koffi = typeof import('koffi')
const P = { runtime: 30000, invoke: 30031, toggle: 30041, select: 30036, expand: 30028, value: 30043, text: 30040, legacy: 30090, valueText: 30045, readOnly: 30046, toggleState: 30086, selected: 30079, expandState: 30070 } as const
const PATTERN = { invoke: [10000, 'fb377fbe-8ea6-46d5-9c73-6499642d3059'], value: [10002, 'a94cd8b1-0844-4cd6-9d2d-640537ab39e9'], scroll: [10004, '88f4d42a-e881-459d-a77c-73bbbb7e02dc'], expand: [10005, '619be086-1f4e-4ee4-bafa-210128738730'], select: [10010, 'a8efa66a-0fda-421a-9194-38021f3578ea'], text: [10014, '32eba289-3583-42c9-9c59-3b6d9a1e9b6a'], toggle: [10015, '94cf8058-9b8d-4ab9-8bfd-4cd0a33c8c70'], intoView: [10017, 'b488300f-d015-4f19-9c29-bb595e3645ef'], legacy: [10018, '828055ad-355b-4435-86d5-3b51c14a9b1b'] } as const
/** Kinds of things by Windows' own numbers. Those without a word are only shown when they carry text. */
const KIND: Record<number, string> = { 50000: 'button', 50002: 'checkbox', 50003: 'choice', 50004: 'field', 50005: 'link', 50007: 'item', 50011: 'menu item', 50013: 'option', 50015: 'slider', 50016: 'number field', 50019: 'tab', 50024: 'item', 50029: 'item', 50030: 'field', 50031: 'button', 50035: 'button' }
const SKIP = new Set([50014, 50027, 50037, 50038, 50022])
const TEXT = 50020, IMAGE = 50006, GROUP = 50026, WINDOW = 50032, DOCUMENT = 50030, STATUS = 50017
const HANDLE = 68
const MOST = 4_000
const CARD = /\b(card.?number|cvv|cvc|security.?code|iban|kartennummer|num[eé]ro de carte)\b/i
const SEARCH = /\b(search|find|suche|suchen|recherche|rechercher|buscar|cerca|pesquisar|zoeken)\b/i

type Box = [left: number, top: number, right: number, bottom: number]
interface Kept { element: Ptr; hwnd: string; thing: Thing; type: number; box: Box; can: { invoke: boolean; toggle: boolean; select: boolean; expand: boolean; value: boolean; text: boolean; legacy: boolean; readOnly: boolean }; open: boolean; /** The part of the window that gets its messages. */ holder: { hwnd: bigint; own: boolean; kind: string } }

export async function windowsHands(from?: number): Promise<Hands> { return new Hands((await import('koffi')).default, from) }

export class Hands {
  #k: Koffi
  #ui: Ptr
  #request: Ptr
  /** The same questions, but for one part alone. */
  #single: Ptr
  #all: Ptr
  #kept = new Map<number, Kept>()
  #numbers = new Map<string, number>()
  #next = 1
  /** Where this program put the mouse last. If it is somewhere else, the user moved it. */
  #mouse: { x: number; y: number } | null = null
  #ownInput = -1_000
  #types: ReturnType<typeof prototypes>
  #w: ReturnType<typeof library>

  /** `from`: numbers below it were given out before a restart and are not used again. */
  constructor(koffi: Koffi, from = 1) {
    this.#next = from
    this.#k = koffi
    this.#types = prototypes(koffi)
    this.#w = library(koffi)
    this.#w.SetDpi(-4)
    this.#w.CoInitializeEx(null, 0)
    const out: Ptr[] = [null]
    // The newer one knows time limits, so a program that hangs can't take this one with it.
    ok(this.#w.CoCreateInstance(guid('e22ad333-b25f-460c-83d0-0581107395c9'), null, 1, guid('34723aff-0c9d-49d0-9896-7ab52df8cd8a'), out), 'Windows\' list of buttons isn\'t available')
    this.#ui = out[0]
    this.#call(this.#ui, 59, this.#types.int, 0)
    this.#call(this.#ui, 61, this.#types.uint, 4_000)
    this.#call(this.#ui, 63, this.#types.uint, 8_000)
    const request = (scope: number): Ptr => {
      const q = this.#get(this.#ui, 20)
      for (const id of [30001, 30003, 30005, 30009, 30010, 30012, 30013, 30019, 30020, 30022, ...Object.values(P)]) this.#call(q, 3, this.#types.int, id)
      this.#call(q, 7, this.#types.int, scope)
      return q
    }
    this.#request = request(7)
    this.#single = request(1)
    this.#all = this.#get(this.#ui, 21)
  }

  #call(object: Ptr, index: number, type: Ptr, ...args: unknown[]): number {
    const table = this.#k.decode(object as never, 'void*') as Ptr
    return this.#k.call(this.#k.decode(table as never, index * 8, 'void*') as never, type as never, object, ...args) as number
  }
  #get(object: Ptr, index: number, ...args: [] | [Ptr] | [Ptr, Ptr]): Ptr {
    const out: Ptr[] = [null]
    const hr = args.length === 0 ? this.#call(object, index, this.#types.out, out) : args.length === 1 ? this.#call(object, index, this.#types.ptrOut, args[0], out) : this.#call(object, index, this.#types.ptrPtrOut, args[0], args[1], out)
    ok(hr, 'The window doesn\'t answer')
    return out[0]
  }
  #release(object: Ptr): void { if (object) this.#call(object, 2, this.#types.none) }
  #string(object: Ptr, index: number): string { const out: Ptr[] = [null]; return this.#call(object, index, this.#types.out, out) >= 0 ? this.#take(out[0]) : '' }
  /** Reads a text that Windows handed over, and gives it back. */
  #take(text: Ptr): string {
    if (!text) return ''
    const n = this.#w.SysStringLen(text) as number
    const s = n ? this.#k.decode(text as never, 'char16_t', Math.min(n, 60_000)) as string : ''
    this.#w.SysFreeString(text)
    return s
  }
  #number(element: Ptr, index: number): number { const out = [0]; return this.#call(element, index, this.#types.outInt, out) >= 0 ? out[0]! : 0 }
  #prop(element: Ptr, id: number): number { const v = { vt: 0, a: 0, b: 0, c: 0, n: 0, m: 0 }; return this.#call(element, 12, this.#types.variant, id, v) >= 0 && (v.vt === 3 || v.vt === 11) ? (v.vt === 11 ? (v.n & 0xffff ? 1 : 0) : v.n | 0) : 0 }
  #text(element: Ptr, id: number): string { const v: { vt: number; a: number; b: number; c: number; p: Ptr; q: Ptr } = { vt: 0, a: 0, b: 0, c: 0, p: null, q: null }; return this.#call(element, 12, this.#types.variantText, id, v) >= 0 && v.vt === 8 ? this.#take(v.p) : '' }
  #pattern(element: Ptr, which: keyof typeof PATTERN): Ptr { const out: Ptr[] = [null]; const [id, iid] = PATTERN[which]; return this.#call(element, 14, this.#types.pattern, id, guid(iid), out) >= 0 ? out[0] : null }
  #identity(element: Ptr): string {
    const out: Ptr[] = [null]
    if (this.#call(element, 4, this.#types.out, out) < 0 || !out[0]) return ''
    const data: Ptr[] = [null], top = [0]
    this.#w.SafeArrayGetUBound(out[0], 1, top)
    this.#w.SafeArrayAccessData(out[0], data)
    // Some parts of old programs have no number of their own. They get a new one with every look.
    const ids = data[0] && top[0]! >= 0 ? this.#k.decode(data[0] as never, 'int32', top[0]! + 1) as ArrayLike<number> : []
    this.#w.SafeArrayUnaccessData(out[0])
    this.#w.SafeArrayDestroy(out[0])
    return Array.from(ids).join('.')
  }

  /** Windows a person can see, from front to back. */
  list(not: number[]): WindowInfo[] {
    const out: WindowInfo[] = []
    for (let h = this.#w.GetTopWindow(null) as Ptr, i = 0; h && i < 3_000; h = this.#w.GetWindow(h, 2) as Ptr, i++) {
      if (!this.#w.IsWindowVisible(h)) continue
      const extra = this.#w.GetWindowLong(h, -20) as number
      if (extra & 0x80 && !(extra & 0x40000)) continue
      const hidden = Buffer.alloc(4)
      this.#w.DwmGet(h, 14, hidden, 4)
      if (hidden.readUInt32LE(0)) continue
      const title = this.#title(h)
      if (!title || (extra & 0x80 && !((this.#w.GetWindowLong(h, -16) as number) & 0xc00000))) continue
      const pid = this.#owner(h)
      if (not.includes(pid)) continue
      const program = this.#program(pid)
      // A frame with nothing in it yet: nobody can say whose window it is.
      if (FRAME.test(program)) continue
      if (/^(textinputhost|shellexperiencehost|searchhost|startmenuexperiencehost)\.exe$/i.test(program) || (/^explorer\.exe$/i.test(program) && title === 'Program Manager')) continue
      out.push({ hwnd: String(this.#k.address(h as never)), title, program, pid, minimized: !!this.#w.IsIconic(h) })
    }
    return out
  }
  /** The window the user works in now. `own`: it belongs to one of these processes. */
  active(not: number[]): (WindowInfo & { own: boolean }) | null {
    const f = this.#w.GetForegroundWindow() as Ptr
    if (!f) return null
    const h = (this.#w.GetAncestor(f, 2) as Ptr) || f
    const pid = this.#owner(h)
    return { hwnd: String(this.#k.address(h as never)), title: this.#title(h), program: this.#program(pid), pid, minimized: !!this.#w.IsIconic(h), own: not.includes(pid) }
  }
  /** Small windows without a title that the same program shows in front of this one. */
  #popups(hwnd: string): bigint[] {
    const out: bigint[] = []
    const pid = this.#pid(BigInt(hwnd) as Ptr)
    for (let h = this.#w.GetTopWindow(null) as Ptr, i = 0; h && i < 3_000 && out.length < 4; h = this.#w.GetWindow(h, 2) as Ptr, i++) {
      const at = this.#k.address(h as never) as bigint
      if (BigInt(at) === BigInt(hwnd)) break
      if (!this.#w.IsWindowVisible(h) || this.#pid(h) !== pid) continue
      const style = this.#w.GetWindowLong(h, -16) as number
      if (this.#title(h) && (style & 0xc00000 || !this.#w.GetWindow(h, 4))) continue
      const r = Buffer.alloc(16)
      this.#w.GetWindowRect(h, r)
      if (r.readInt32LE(8) - r.readInt32LE(0) > 30 && r.readInt32LE(12) - r.readInt32LE(4) > 15) out.push(BigInt(at))
    }
    return out
  }
  #root(h: bigint): bigint { const r = this.#w.GetAncestor(h, 2) as Ptr; return r ? BigInt(this.#k.address(r as never)) : h }
  #title(h: Ptr): string { const b = Buffer.alloc(1_024); const n = this.#w.GetWindowText(h, b, 512) as number; return b.toString('utf16le', 0, n * 2) }
  #pid(h: Ptr): number { const b = Buffer.alloc(4); this.#w.GetWindowThreadProcessId(h, b); return b.readUInt32LE(0) }
  /** Programs from the store sit inside a frame of Windows. What counts is the program inside. It leaves the frame while the window is minimized, so it is remembered. */
  #inside = new Map<string, number>()
  #owner(h: Ptr): number {
    const pid = this.#pid(h)
    if (!FRAME.test(this.#program(pid))) return pid
    const inside = this.#w.FindWindowEx(h, null, 'Windows.UI.Core.CoreWindow', null) as Ptr, at = String(this.#k.address(h as never))
    if (inside) this.#inside.set(at, this.#pid(inside))
    return this.#inside.get(at) ?? pid
  }
  #program(pid: number): string {
    const p = this.#w.OpenProcess(0x1000, false, pid) as Ptr
    if (!p) return 'unknown'
    const b = Buffer.alloc(2_048), n = Buffer.alloc(4)
    n.writeUInt32LE(1_024, 0)
    const good = this.#w.QueryFullProcessImageName(p, 0, b, n)
    this.#w.CloseHandle(p)
    return good ? path.win32.basename(b.toString('utf16le', 0, n.readUInt32LE(0) * 2)) : 'unknown'
  }
  #handle(hwnd: string): void { if (!this.#w.IsWindow(BigInt(hwnd))) throw new Problem('This window was closed.') }

  async read(hwnd: string): Promise<Reading> {
    this.#handle(hwnd)
    const h = BigInt(hwnd)
    if (this.#w.IsIconic(h)) { this.#w.ShowWindow(h, 4); await pause(300) }
    let r: Reading
    // A window that is just changing sometimes gives no answer once.
    try { r = this.#read(hwnd) } catch { await pause(400); this.#handle(hwnd); r = this.#read(hwnd) }
    // Some programs only build their list when somebody asks for the first time.
    if (r.items.filter((i) => i.n !== null).length < 4) { await pause(500); r = this.#read(hwnd) }
    return r
  }
  #read(hwnd: string): Reading {
    for (const [n, k] of this.#kept) if (k.hwnd === hwnd) { this.#release(k.element); this.#kept.delete(n) }
    // The whole window in one go is fast. If a single part of it refuses, everything fails, and it is read piece by piece.
    const fetch = (h: bigint): { e: Ptr; whole: boolean } => { try { return { e: this.#get(this.#ui, 10, h, this.#request), whole: true } } catch { return { e: this.#get(this.#ui, 10, h, this.#single), whole: false } } }
    const { e: root, whole: complete } = fetch(BigInt(hwnd))
    if (!root) throw new Problem('This window has no list of its parts.')
    const items: Item[] = [], things: Thing[] = []
    let hidden = false, block = 0, last = -1, inside = this.#root(BigInt(hwnd))
    // Open menus and lists often are little windows of their own.
    const popups = this.#popups(hwnd).map((h) => ({ hwnd: h, box: this.#place(String(h)) }))
    const put = (i: Item): void => { items.push({ ...i, inline: last === block }); last = block }
    const visit = (e: Ptr, top: boolean, inRow: boolean, over: { hwnd: bigint; kind: string }, place: string, whole: boolean): void => {
      if (items.length >= MOST) { this.#release(e); return }
      const type = this.#number(e, 53)
      if (SKIP.has(type) && !top) { this.#release(e); return }
      const own = this.#handleOf(e)
      // Some programs hang other windows, or the whole desktop, below an open list, even the window itself. Those are not part of it.
      if ((own && !top && (own === inside || this.#root(own) !== inside)) || place.length > 600) { this.#release(e); return }
      // Entries of an open menu sometimes claim to be out of sight.
      const menu = popups.length && KIND[type] ? popups.find((p) => within(this.#box(e), p.box)) : undefined
      if (!top && this.#number(e, 70) && !menu) { if (KIND[type] || type === TEXT) hidden = true; this.#release(e); return }
      const name = this.#string(e, 55).trim()
      const holder = own ? { hwnd: own, kind: this.#string(e, 62) } : menu ? { ...over, hwnd: menu.hwnd } : over
      const secret = !!this.#number(e, 67)
      let kind: string | undefined = KIND[type], keep = false, into = true
      if (!top && kind) {
        const can = { invoke: !!this.#prop(e, P.invoke), toggle: !!this.#prop(e, P.toggle), select: !!this.#prop(e, P.select), expand: !!this.#prop(e, P.expand), value: !!this.#prop(e, P.value), text: !!this.#prop(e, P.text), legacy: !!this.#prop(e, P.legacy), readOnly: !!this.#prop(e, P.readOnly) }
        const field = type === 50004 || type === DOCUMENT || type === 50016 || (type === 50003 && can.value && !can.readOnly)
        if (type === 50035 && !can.invoke) kind = undefined
        // A document that can't be written to is only text.
        if (type === DOCUMENT && can.readOnly && !can.text) kind = undefined
        if (kind) {
          const box = this.#box(e)
          const label = name || this.#string(e, 63).trim()
          const long = type === DOCUMENT
          const state: string[] = []
          if (can.toggle) state.push(['off', 'on', 'partly on'][this.#prop(e, P.toggleState)] ?? 'off')
          if (can.select && this.#prop(e, P.selected)) state.push('chosen')
          const expand = can.expand ? this.#prop(e, P.expandState) : 3
          if (expand === 0) state.push('closed'); if (expand === 1 || expand === 2) state.push('open')
          if (!this.#number(e, 60)) state.push('greyed out')
          let value: string | undefined
          if ((field || type === 50003 || type === 50015) && !secret) value = can.value ? this.#text(e, P.valueText) : can.text ? this.#content(e) : ''
          if (can.readOnly && field) state.push('read only')
          const id = this.#identity(e) || place
          const n = this.#numbers.get(`${hwnd} ${id}`) ?? this.#next++
          this.#numbers.set(`${hwnd} ${id}`, n)
          const thing: Thing = { n, kind, name: label, ...(secret ? { secret: 'password' as const } : CARD.test(label) ? { secret: 'card' as const } : {}), ...(field && SEARCH.test(label) ? { search: true } : {}), ...(long ? { long: true } : {}) }
          if (thing.search) thing.kind = kind = 'search field'
          if (thing.secret) state.push('only the user may fill this in')
          this.#kept.get(n) && this.#release(this.#kept.get(n)!.element)
          this.#kept.set(n, { element: e, hwnd, thing, type, box, can, open: expand === 1 || expand === 2, holder: { ...holder, own: !!own } })
          keep = true
          things.push(thing)
          if (!inRow && type !== 50000 && type !== 50005) block++
          const much = value !== undefined && value.length > 280
          put({ n, kind, name: label, ...(value !== undefined ? { value: much ? `${value.slice(0, 60)}… (all of it below)` : value } : {}), ...(state.length ? { states: state } : {}) })
          if (!inRow && type !== 50000 && type !== 50005) block++
          if (much) for (const line of value!.split(/\r\n|\r|\n/)) { block++; if (line.trim()) put({ n: null, kind: 'text', name: line }) }
          if (much) block++
          // A button's inside is its name. Lists and trees go on.
          into = ![50000, 50002, 50004, 50005, 50013, 50019, DOCUMENT].includes(type) && !(type === 50003 && expand === 0)
        }
      }
      if (!kind && !top) {
        if (type === TEXT && name) put({ n: null, kind: 'text', name })
        else if (type === IMAGE && name) put({ n: null, kind: 'text', name: `(picture: ${name.slice(0, 200)})` })
        else if (type === WINDOW) { block++; put({ n: null, kind: 'dialog', name }); block++ }
        else if ((type === GROUP || type === STATUS) && name) { block++; put({ n: null, kind: 'text', name: `${name}:` }) }
      }
      if (into) {
        const children = whole ? this.#get(e, 19) : this.#children(e)
        if (children) {
          const n = this.#number(children, 3)
          const row = inRow || type === 50029 || type === 50007
          const known = keep ? name : ''
          for (let i = 0; i < n; i++) {
            const c: Ptr[] = [null]
            if (this.#call(children, 4, this.#types.intOut, i, c) < 0 || !c[0]) continue
            // The text inside a line of a list is often just its name again.
            if (known && this.#number(c[0], 53) === TEXT && known.includes(this.#string(c[0], 55).trim())) { this.#release(c[0]); continue }
            if (!row) block++
            let part: Ptr = c[0], entire = whole
            const at = whole ? null : this.#handleOf(part)
            if (at && (at === inside || this.#root(at) !== inside)) { this.#release(part); continue }
            if (!whole) { try { part = this.#get(c[0], 9, this.#request); entire = true; this.#release(c[0]) } catch { part = c[0] } }
            visit(part, false, row, holder, `${place}/${type}.${i}`, entire)
          }
          this.#release(children)
        }
      }
      if (!keep) this.#release(e)
    }
    visit(root, true, false, { hwnd: BigInt(hwnd), kind: '' }, '', complete)
    for (const { hwnd: h } of popups) {
      let menu: { e: Ptr; whole: boolean } | null = null
      // It may be gone again already.
      try { menu = fetch(h) } catch { /* then there is nothing to read */ }
      if (!menu?.e) continue
      const before = things.length
      inside = this.#root(h)
      block++; put({ n: null, kind: 'text', name: 'Open now:' }); block++
      visit(menu.e, true, false, { hwnd: h, kind: '' }, `menu ${h}`, menu.whole)
      if (things.length === before) items.splice(items.findLastIndex((i) => i.name === 'Open now:'))
    }
    return { items, things, hidden }
  }
  #children(e: Ptr): Ptr { const out: Ptr[] = [null]; return this.#call(e, 8, this.#types.find, 2, this.#all, this.#single, out) >= 0 ? out[0] : null }
  #handleOf(e: Ptr): bigint | null { const out: Ptr[] = [null]; return this.#call(e, HANDLE, this.#types.out, out) >= 0 && out[0] ? BigInt(this.#k.address(out[0] as never)) : null }
  #box(e: Ptr): Box { const r = { left: 0, top: 0, right: 0, bottom: 0 }; this.#call(e, 75, this.#types.rect, r); return [r.left, r.top, r.right, r.bottom] }
  #content(e: Ptr): string {
    const p = this.#pattern(e, 'text')
    if (!p) return ''
    try {
      const range = this.#get(p, 7)
      const out: Ptr[] = [null]
      const s = this.#call(range, 12, this.#types.intOut, 20_000, out) >= 0 ? this.#take(out[0]) : ''
      this.#release(range)
      return s
    } finally { this.#release(p) }
  }

  /** The thing again, if it is still the same one the user or the gate looked at. */
  #same(n: number, name: string): Kept {
    const k = this.#kept.get(n)
    if (!k) throw new Problem(`Number ${n} is no longer there. Look again.`)
    this.#handle(k.hwnd)
    const now = this.#string(k.element, 23).trim()
    if (now && name && now !== name.trim() && this.#string(k.element, 31).trim() !== name.trim()) throw new Problem(`Number ${n} is now called "${now.slice(0, 100)}", so nothing was done. Look again.`)
    if (!this.#number(k.element, 28)) throw new Problem(`"${k.thing.name}" is greyed out or gone, so it can't be used now.`)
    return k
  }
  async press(n: number, name: string): Promise<string | void> {
    const k = this.#same(n, name)
    const act = (which: keyof typeof PATTERN, index: number): boolean => {
      const p = this.#pattern(k.element, which)
      if (!p) return false
      const hr = this.#call(p, index, this.#types.none)
      this.#release(p)
      // A button that opens a window often answers only after that window is closed. The press itself has worked.
      if (hr >= 0 || (hr >>> 0) === 0x80131505) return true
      if ((hr >>> 0) === 0x80040200) throw new Problem(`"${k.thing.name}" is greyed out, so it can't be used now.`)
      return false
    }
    // Older Windows programs only answer a press when everything it started is over, also a question that waits for the user.
    // For those the press goes in as a message, which returns at once. The mouse stays where it is.
    const { holder } = k
    if (/^WindowsForms/i.test(holder.kind) && holder.own && /\.button\./i.test(holder.kind)) { this.#w.PostMessage(holder.hwnd, 0xf5, 0, 0); await pause(250); return }
    if (/^WindowsForms/i.test(holder.kind) && !holder.own && k.can.invoke) {
      const at = Buffer.alloc(8), [l, t, r, b] = k.box
      at.writeInt32LE(Math.round((l + r) / 2), 0); at.writeInt32LE(Math.round((t + b) / 2), 4)
      this.#w.ScreenToClient(holder.hwnd, at)
      const where = ((at.readInt32LE(4) & 0xffff) << 16) | (at.readInt32LE(0) & 0xffff)
      this.#w.PostMessage(holder.hwnd, 0x200, 0, where); this.#w.PostMessage(holder.hwnd, 0x201, 1, where); this.#w.PostMessage(holder.hwnd, 0x202, 0, where)
      await pause(300)
      return
    }
    const done = (k.can.toggle && act('toggle', 3)) || (k.can.invoke && act('invoke', 3)) || (k.can.expand && act('expand', k.open ? 4 : 3)) || (k.can.select && act('select', 3)) || (k.can.legacy && ![50004, DOCUMENT].includes(k.type) && act('legacy', 4))
    if (!done) return NEEDS_MOUSE
    await pause(250)
  }
  /** Fills a field. `add` puts the text after what is there. */
  async type(n: number, name: string, text: string, add: boolean): Promise<string | void> {
    const k = this.#same(n, name)
    if (k.thing.secret || this.#number(k.element, 35)) throw new Problem('Only the user may fill this in. Use hand_over.')
    if (k.can.readOnly) throw new Problem(`"${k.thing.name}" can only be read.`)
    if (k.can.value && !(k.type === DOCUMENT && add)) {
      const p = this.#pattern(k.element, 'value')
      if (p) {
        try {
          const whole = add ? `${this.#string(p, 4)}${text}` : text
          const s = this.#w.SysAllocStringLen(whole, whole.length)
          const hr = this.#call(p, 3, this.#types.ptr, s)
          this.#w.SysFreeString(s)
          await pause(80)
          if (hr >= 0 && this.#string(p, 4).replace(/\s/g, '') === whole.replace(/\s/g, '')) return
        } finally { this.#release(p) }
      }
    }
    return NEEDS_MOUSE
  }
  /** The same with the keyboard, for fields that don't take text in another way. The window has to come to the front. */
  async typeByHand(n: number, name: string, text: string, add: boolean): Promise<void> {
    const k = this.#same(n, name)
    if (k.thing.secret) throw new Problem('Only the user may fill this in. Use hand_over.')
    await this.front(k.hwnd)
    this.#call(k.element, 3, this.#types.none)
    await pause(120)
    this.#inFront(k.hwnd)
    if (add) this.#keys([0x11, 0x23]); else this.#keys([0x11, 0x41])
    await pause(60)
    if (!text) { this.#keys([0x2e]); return }
    const units = [...text.replace(/\r\n?/g, '\n')]
    for (let i = 0; i < units.length; i += 24) {
      // If another window comes to the front, the words must not end up there.
      this.#inFront(k.hwnd)
      const inputs: Buffer[] = []
      for (const c of units.slice(i, i + 24)) {
        // In many programs a plain Enter sends the message. Together with Shift it is a new line.
        if (c === '\n') inputs.push(key(0x10, 0, 0), key(0x0d, 0, 0), key(0x0d, 0, 2), key(0x10, 0, 2))
        else for (let j = 0; j < c.length; j++) inputs.push(key(0, c.charCodeAt(j), 4), key(0, c.charCodeAt(j), 6))
      }
      this.#send(inputs)
      await pause(12)
    }
    await pause(150)
  }
  async shortcut(hwnd: string, codes: number[], on?: [n: number, name: string]): Promise<void> {
    await this.front(hwnd)
    if (on) { this.#call(this.#same(on[0], on[1]).element, 3, this.#types.none); await pause(100) }
    this.#inFront(hwnd)
    this.#keys(codes)
    await pause(300)
  }
  #keys(codes: number[]): void { this.#send([...codes.map((c) => key(c, 0, 0)), ...[...codes].reverse().map((c) => key(c, 0, 2))]) }
  #send(inputs: Buffer[]): void { if ((this.#w.SendInput(inputs.length, Buffer.concat(inputs), 40) as number) !== inputs.length) throw new Problem('Windows didn\'t let the app type or click here. Programs that run as administrator can\'t be used.'); this.#ownInput = this.#w.GetTickCount() as number }
  #inFront(hwnd: string): void { const f = this.#w.GetForegroundWindow() as Ptr; if (!f || String(this.#k.address(this.#w.GetAncestor(f, 3) as never)) !== hwnd && String(this.#k.address(f as never)) !== hwnd) throw new Problem('Another window came to the front, so the app stopped typing.') }
  async front(hwnd: string): Promise<void> {
    this.#handle(hwnd)
    const h = BigInt(hwnd)
    if (this.#w.IsIconic(h)) this.#w.ShowWindow(h, 9)
    for (let i = 0; i < 4; i++) {
      const f = this.#w.GetForegroundWindow() as Ptr
      if (f && String(this.#k.address(f as never)) === hwnd) return
      // Windows only lets the program that got the last input bring a window to the front. This key means nothing.
      this.#send([key(0xe8, 0, 0), key(0xe8, 0, 2)])
      this.#w.SetForegroundWindow(h)
      await pause(120)
    }
    throw new Problem('The window didn\'t come to the front. Ask the user to click on it.')
  }

  /** True when the user moved the mouse since this program last placed it. */
  touched(): boolean {
    if (!this.#mouse) return false
    const now = this.#cursor()
    return Math.abs(now.x - this.#mouse.x) > 6 || Math.abs(now.y - this.#mouse.y) > 6
  }
  forgive(): void { this.#mouse = null }
  /** Milliseconds since the user last used the mouse or the keyboard. What this program typed itself doesn't count. */
  idle(): number {
    const b = Buffer.alloc(8)
    b.writeUInt32LE(8, 0)
    this.#w.GetLastInputInfo(b)
    const last = b.readUInt32LE(4)
    return Math.abs(last - this.#ownInput) < 60 ? Infinity : ((this.#w.GetTickCount() as number) - last) >>> 0
  }
  #cursor(): { x: number; y: number } { const b = Buffer.alloc(8); this.#w.GetCursorPos(b); return { x: b.readInt32LE(0), y: b.readInt32LE(4) } }
  async clickThing(n: number, name: string, double: boolean): Promise<void> {
    const k = this.#same(n, name)
    const p = this.#pattern(k.element, 'intoView')
    if (p) { this.#call(p, 3, this.#types.none); this.#release(p); await pause(80) }
    const r = { left: 0, top: 0, right: 0, bottom: 0 }
    this.#call(k.element, 43, this.#types.rect, r)
    if (r.right <= r.left) throw new Problem(`"${k.thing.name}" is not on the screen now.`)
    await this.#click(k.hwnd, (r.left + r.right) / 2, (r.top + r.bottom) / 2, double)
  }
  /** A click at a place of the window, from 0 to 1000 in both directions. */
  async clickAt(hwnd: string, x: number, y: number, double: boolean): Promise<void> {
    const [l, t, r, b] = this.#place(hwnd)
    await this.#click(hwnd, l + ((r - l) * x) / 1_000, t + ((b - t) * y) / 1_000, double)
  }
  async #click(hwnd: string, x: number, y: number, double: boolean): Promise<void> {
    await this.front(hwnd)
    const at = { x: Math.round(x), y: Math.round(y) }
    const under = this.#w.GetAncestor(this.#w.WindowFromPoint(at), 2) as Ptr
    if (!under || (String(this.#k.address(under as never)) !== hwnd && this.#owner(under) !== this.#owner(BigInt(hwnd) as Ptr))) throw new Problem('Another window lies on top of this place.')
    this.#w.SetCursorPos(at.x, at.y)
    this.#mouse = at
    await pause(60)
    for (let i = 0; i < (double ? 2 : 1); i++) { this.#send([mouseInput(2), mouseInput(4)]); await pause(60) }
    await pause(250)
  }
  /** What the last read knows about this place. The smallest thing around it wins. */
  at(hwnd: string, x: number, y: number): Thing | null {
    const [l, t, r, b] = this.#place(hwnd)
    const px = l + ((r - l) * x) / 1_000, py = t + ((b - t) * y) / 1_000
    let best: Kept | null = null
    const size = (k: Kept): number => (k.box[2] - k.box[0]) * (k.box[3] - k.box[1])
    for (const k of this.#kept.values()) if (k.hwnd === hwnd && px >= k.box[0] && px < k.box[2] && py >= k.box[1] && py < k.box[3] && (!best || size(k) < size(best))) best = k
    return best?.thing ?? null
  }
  #place(hwnd: string): Box { this.#handle(hwnd); const b = Buffer.alloc(16); this.#w.GetWindowRect(BigInt(hwnd), b); return [b.readInt32LE(0), b.readInt32LE(4), b.readInt32LE(8), b.readInt32LE(12)] }
  async scroll(hwnd: string, down: boolean, n?: number): Promise<string | void> {
    // The largest thing that can scroll, or the one that was named, or the one around it.
    const start = n === undefined ? this.#get(this.#ui, 6, BigInt(hwnd)) : this.#kept.get(n)?.element
    if (!start) throw new Problem('There is nothing to scroll.')
    const walker = this.#get(this.#ui, 14)
    let best: { p: Ptr; size: number } | null = null
    const look = (e: Ptr): boolean => {
      const p = this.#pattern(e, 'scroll')
      if (!p) return false
      const r = { left: 0, top: 0, right: 0, bottom: 0 }
      this.#call(e, 43, this.#types.rect, r)
      const size = this.#number(p, 10) ? (r.right - r.left) * (r.bottom - r.top) : 0
      if (size > (best?.size ?? 0)) { if (best) this.#release(best.p); best = { p, size }; return true }
      this.#release(p)
      return false
    }
    let count = 0
    const down2 = (e: Ptr, depth: number): void => { if (depth > 12 || count++ > 400) return; if (look(e)) return; let c = this.#get(walker, 4, e); while (c) { down2(c, depth + 1); const next = this.#get(walker, 6, c); this.#release(c); c = next } }
    if (n === undefined) down2(start, 0)
    else { let e: Ptr = start; for (let i = 0; i < 12 && e && !look(e); i++) { const up = this.#get(walker, 3, e); if (e !== start) this.#release(e); e = up } }
    this.#release(walker)
    const found = best as { p: Ptr } | null
    if (!found) return NEEDS_MOUSE
    this.#call(found.p, 3, this.#types.intInt, 2, down ? 3 : 0)
    this.#release(found.p)
    await pause(250)
  }
  async wheel(hwnd: string, down: boolean): Promise<void> {
    await this.front(hwnd)
    const [l, t, r, b] = this.#place(hwnd)
    const at = { x: Math.round((l + r) / 2), y: Math.round((t + b) / 2) }
    this.#w.SetCursorPos(at.x, at.y)
    this.#mouse = at
    this.#send(Array.from({ length: 5 }, () => mouseInput(0x800, down ? -120 : 120)))
    await pause(300)
  }

  picture(hwnd: string, longest?: number): Buffer {
    const h = BigInt(hwnd)
    this.#handle(hwnd)
    if (this.#w.IsIconic(h)) this.#w.ShowWindow(h, 4)
    const [l, t, r, b] = this.#place(hwnd)
    const w = r - l, ht = b - t
    if (w < 2 || ht < 2 || w > 16_000 || ht > 16_000) throw new Problem('This window can\'t be pictured now.')
    const screen = this.#w.GetDC(null) as Ptr
    const dc = this.#w.CreateCompatibleDC(screen) as Ptr, map = this.#w.CreateCompatibleBitmap(screen, w, ht) as Ptr
    const before = this.#w.SelectObject(dc, map) as Ptr
    try {
      const done = this.#w.PrintWindow(h, dc, 2)
      const info = Buffer.alloc(40)
      info.writeUInt32LE(40, 0); info.writeInt32LE(w, 4); info.writeInt32LE(-ht, 8); info.writeUInt16LE(1, 12); info.writeUInt16LE(32, 14)
      const pixels = Buffer.alloc(w * ht * 4)
      this.#w.SelectObject(dc, before)
      if (!done || !this.#w.GetDIBits(dc, map, 0, ht, pixels, info, 0)) throw new Problem('This window can\'t be pictured.')
      // Programs that know nothing about large screens draw small, and Windows enlarges it afterwards.
      const dpi = Buffer.alloc(8), known = this.#w.GetDpiForMonitor(this.#w.MonitorFromWindow(h, 2), 0, dpi, dpi.subarray(4)) as number
      const part = known === 0 ? Math.min(1, (this.#w.GetDpiForWindow(h) as number) / dpi.readUInt32LE(0)) : 1
      return png(pixels, Math.max(1, Math.round(w * part)), Math.max(1, Math.round(ht * part)), w, longest)
    } finally { this.#w.DeleteObject(map); this.#w.DeleteDC(dc); this.#w.ReleaseDC(null, screen) }
  }

  /** The programs of the start menu, by the names the user knows. */
  apps(): AppInfo[] {
    const t = this.#types, out: Ptr[] = [null]
    ok(this.#w.SHGetKnownFolderItem(guid('1e87508d-89c2-42f0-8a7e-645a0f50ca58'), 0, null, guid('43826d1e-e718-42ee-bc55-a1e261c37bfe'), out), 'The list of programs isn\'t available')
    const folder = out[0], list: Ptr[] = [null], found: AppInfo[] = []
    const hr = this.#call(folder, 3, t.bind, null, guid('94f60519-2850-4924-aa5a-d15e84868039'), guid('70629033-e363-4a28-a567-0db78006e6d7'), list)
    this.#release(folder)
    if (hr < 0 || !list[0]) return []
    const name = (item: Ptr, form: number): string => { const s: Ptr[] = [null]; if (this.#call(item, 5, t.intOut, form | 0, s) < 0 || !s[0]) return ''; const text = this.#k.decode(s[0] as never, 'char16_t', -1) as string; this.#w.CoTaskMemFree(s[0]); return text }
    for (let i = 0; i < 3_000; i++) {
      const item: Ptr[] = [null], got = [0]
      if (this.#call(list[0], 3, t.next, 1, item, got) !== 0 || !item[0]) break
      const a = { name: name(item[0], 0), id: name(item[0], 0x80018001) }
      this.#release(item[0])
      if (a.name && a.id) found.push(a)
    }
    this.#release(list[0])
    return found
  }
  launch(id: string): void { if (Number(this.#k.address(this.#w.ShellExecute(null, 'open', `shell:AppsFolder\\${id}`, null, null, 1) as never)) <= 32) throw new Problem('The program didn\'t start.') }
}

const FRAME = /^applicationframehost\.exe$/i
const within = (a: Box, b: Box): boolean => a[2] > a[0] && a[0] >= b[0] - 4 && a[1] >= b[1] - 4 && a[2] <= b[2] + 4 && a[3] <= b[3] + 4
const pause = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })
function ok(hr: number, what: string): void { if (hr < 0) throw new Problem(`${what} (${(hr >>> 0).toString(16)}).`) }
export function guid(text: string): Buffer { const h = text.replace(/-/g, ''), b = Buffer.from(h, 'hex'); return Buffer.concat([b.subarray(0, 4).reverse(), b.subarray(4, 6).reverse(), b.subarray(6, 8).reverse(), b.subarray(8)]) }
function key(vk: number, scan: number, flags: number): Buffer { const b = Buffer.alloc(40); b.writeUInt32LE(1, 0); b.writeUInt16LE(vk, 8); b.writeUInt16LE(scan, 10); b.writeUInt32LE(flags | ([0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e].includes(vk) ? 1 : 0), 12); return b }
function mouseInput(flags: number, data = 0): Buffer { const b = Buffer.alloc(40); b.writeInt32LE(data, 16); b.writeUInt32LE(flags, 20); return b }

function prototypes(k: Koffi) {
  k.struct('UiaVariant', { vt: 'uint16', a: 'uint16', b: 'uint16', c: 'uint16', n: 'int32', m: 'int32' , pad: k.array('uint8', 8) } as never)
  k.struct('UiaVariantText', { vt: 'uint16', a: 'uint16', b: 'uint16', c: 'uint16', p: 'void*', q: 'void*' })
  k.struct('UiaRect', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' })
  const f = (name: string, args: string): Ptr => k.proto(`int32 __stdcall ${name}(void* me${args ? `, ${args}` : ''})`)
  return {
    none: f('ComNone', ''), int: f('ComInt', 'int32 a'), uint: f('ComUint', 'uint32 a'), intInt: f('ComIntInt', 'int32 a, int32 b'), ptr: f('ComPtr', 'void* a'), out: f('ComOut', '_Out_ void** a'), outInt: f('ComOutInt', '_Out_ int32* a'),
    ptrOut: f('ComPtrOut', 'void* a, _Out_ void** b'), ptrPtrOut: f('ComPtrPtrOut', 'void* a, void* b, _Out_ void** c'), intOut: f('ComIntOut', 'int32 a, _Out_ void** b'), pattern: f('ComPattern', 'int32 a, uint8* b, _Out_ void** c'),
    variant: f('ComVariant', 'int32 a, _Out_ UiaVariant* b'), variantText: f('ComVariantText', 'int32 a, _Out_ UiaVariantText* b'), rect: f('ComRect', '_Out_ UiaRect* a'),
    find: f('ComFind', 'int32 a, void* b, void* c, _Out_ void** d'),
    bind: f('ComBind', 'void* a, uint8* b, uint8* c, _Out_ void** d'), next: f('ComNext', 'uint32 a, _Out_ void** b, _Out_ uint32* c'),
  }
}
function library(k: Koffi) {
  k.struct('ScreenPoint', { x: 'int32', y: 'int32' })
  const u = k.load('user32.dll'), n = k.load('kernel32.dll'), o = k.load('ole32.dll'), a = k.load('oleaut32.dll'), g = k.load('gdi32.dll'), d = k.load('dwmapi.dll'), s = k.load('shell32.dll'), c = k.load('shcore.dll')
  return {
    SetDpi: u.func('bool __stdcall SetProcessDpiAwarenessContext(intptr v)'), CoInitializeEx: o.func('int32 __stdcall CoInitializeEx(void* a, uint32 b)'), CoTaskMemFree: o.func('void __stdcall CoTaskMemFree(void* p)'),
    CoCreateInstance: o.func('int32 __stdcall CoCreateInstance(uint8* clsid, void* outer, uint32 where, uint8* iid, _Out_ void** out)'),
    SysStringLen: a.func('uint32 __stdcall SysStringLen(void* s)'), SysFreeString: a.func('void __stdcall SysFreeString(void* s)'), SysAllocStringLen: a.func('void* __stdcall SysAllocStringLen(str16 s, uint32 n)'),
    SafeArrayGetUBound: a.func('int32 __stdcall SafeArrayGetUBound(void* a, uint32 dim, _Out_ int32* top)'), SafeArrayAccessData: a.func('int32 __stdcall SafeArrayAccessData(void* a, _Out_ void** data)'), SafeArrayUnaccessData: a.func('int32 __stdcall SafeArrayUnaccessData(void* a)'), SafeArrayDestroy: a.func('int32 __stdcall SafeArrayDestroy(void* a)'),
    GetTopWindow: u.func('void* __stdcall GetTopWindow(void* h)'), GetWindow: u.func('void* __stdcall GetWindow(void* h, uint32 what)'), IsWindow: u.func('bool __stdcall IsWindow(void* h)'), IsWindowVisible: u.func('bool __stdcall IsWindowVisible(void* h)'), IsIconic: u.func('bool __stdcall IsIconic(void* h)'),
    GetWindowLong: u.func('int32 __stdcall GetWindowLongW(void* h, int32 i)'), GetWindowText: u.func('int32 __stdcall GetWindowTextW(void* h, _Out_ uint8* s, int32 n)'), GetWindowThreadProcessId: u.func('uint32 __stdcall GetWindowThreadProcessId(void* h, _Out_ uint8* pid)'),
    FindWindowEx: u.func('void* __stdcall FindWindowExW(void* parent, void* after, str16 cls, str16 title)'), GetWindowRect: u.func('bool __stdcall GetWindowRect(void* h, _Out_ uint8* r)'), ShowWindow: u.func('bool __stdcall ShowWindow(void* h, int32 how)'),
    GetForegroundWindow: u.func('void* __stdcall GetForegroundWindow()'), SetForegroundWindow: u.func('bool __stdcall SetForegroundWindow(void* h)'), GetAncestor: u.func('void* __stdcall GetAncestor(void* h, uint32 what)'), WindowFromPoint: u.func('void* __stdcall WindowFromPoint(ScreenPoint p)'),
    PostMessage: u.func('bool __stdcall PostMessageW(void* h, uint32 m, uintptr a, intptr b)'), ScreenToClient: u.func('bool __stdcall ScreenToClient(void* h, _Inout_ uint8* p)'),
    GetLastInputInfo: u.func('bool __stdcall GetLastInputInfo(_Inout_ uint8* b)'), GetTickCount: n.func('uint32 __stdcall GetTickCount()'),
    SendInput: u.func('uint32 __stdcall SendInput(uint32 n, uint8* inputs, int32 size)'), SetCursorPos: u.func('bool __stdcall SetCursorPos(int32 x, int32 y)'), GetCursorPos: u.func('bool __stdcall GetCursorPos(_Out_ uint8* p)'),
    MonitorFromWindow: u.func('void* __stdcall MonitorFromWindow(void* h, uint32 how)'), GetDpiForWindow: u.func('uint32 __stdcall GetDpiForWindow(void* h)'), GetDpiForMonitor: c.func('int32 __stdcall GetDpiForMonitor(void* m, int32 kind, _Out_ uint8* x, _Out_ uint8* y)'),
    PrintWindow: u.func('bool __stdcall PrintWindow(void* h, void* dc, uint32 flags)'), GetDC: u.func('void* __stdcall GetDC(void* h)'), ReleaseDC: u.func('int32 __stdcall ReleaseDC(void* h, void* dc)'),
    CreateCompatibleDC: g.func('void* __stdcall CreateCompatibleDC(void* dc)'), CreateCompatibleBitmap: g.func('void* __stdcall CreateCompatibleBitmap(void* dc, int32 w, int32 h)'), SelectObject: g.func('void* __stdcall SelectObject(void* dc, void* o)'), DeleteObject: g.func('bool __stdcall DeleteObject(void* o)'), DeleteDC: g.func('bool __stdcall DeleteDC(void* dc)'),
    GetDIBits: g.func('int32 __stdcall GetDIBits(void* dc, void* map, uint32 from, uint32 lines, _Out_ uint8* bits, _Inout_ uint8* info, uint32 use)'), DwmGet: d.func('int32 __stdcall DwmGetWindowAttribute(void* h, uint32 what, _Out_ uint8* out, uint32 size)'),
    OpenProcess: n.func('void* __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'), CloseHandle: n.func('bool __stdcall CloseHandle(void* h)'), QueryFullProcessImageName: n.func('bool __stdcall QueryFullProcessImageNameW(void* h, uint32 flags, _Out_ uint8* s, _Inout_ uint8* n)'),
    SHGetKnownFolderItem: s.func('int32 __stdcall SHGetKnownFolderItem(uint8* id, uint32 flags, void* token, uint8* iid, _Out_ void** out)'), ShellExecute: s.func('void* __stdcall ShellExecuteW(void* h, str16 verb, str16 file, str16 args, str16 folder, int32 show)'),
  }
}
