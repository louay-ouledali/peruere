import { programName } from '@app/shared'
import type { Item } from '../outline.ts'
import { Trouble, type Owner, type Picture, type Spot, type Thing } from '../types.ts'
import { closed, closedApp } from './closed.ts'
import { Slow, type Line } from './line.ts'
import type { AppInfo, Reading, WindowInfo } from './windows.ts'

const NEEDS_MOUSE = 'needs-mouse'
/** Runs something that needs the mouse or the keyboard, when the user leaves them alone. */
type WithMouse = <T>(run: () => Promise<T>) => Promise<T>
const REAL_MS = 120_000


/** One window of a program. */
export class ProgramWindow implements Spot {
  readonly what = 'window' as const
  readonly id: string
  readonly hwnd: string
  readonly program: string
  name: string
  minimized: boolean
  #line: Line
  #mouse: WithMouse
  #things = new Map<number, Thing>()
  #owner: Owner
  /** Something is not on the screen now and could be reached by scrolling. */
  more = false
  constructor(id: string, w: WindowInfo, line: Line, mouse: WithMouse, reason: string | undefined) {
    this.id = id; this.hwnd = w.hwnd; this.program = w.program; this.name = w.title; this.minimized = w.minimized; this.#line = line; this.#mouse = mouse
    this.#owner = { kind: 'program', id: w.program.toLowerCase(), name: programName(w.program), ...(reason ? { closed: reason } : {}) }
  }
  title(): string { return this.name }
  owner(): Owner { return this.#owner }
  thing(n: number): Thing | null { return this.#things.get(n) ?? null }
  async read(): Promise<Item[]> {
    const r = await this.#line.ask<Reading>('read', [this.hwnd], 20_000)
    this.#things = new Map(r.things.map((t) => [t.n, t]))
    this.more = r.hidden
    return r.items
  }
  /** Goes by the names in the window first. The mouse is only used for things that know no other way. */
  async #do(by: () => Promise<unknown>, real: () => Promise<unknown>): Promise<void> { if (await by() === NEEDS_MOUSE) await this.#mouse(real) }
  async press(t: Thing, double = false): Promise<string | void> {
    if (double) return this.#mouse(() => this.#line.ask('clickThing', [t.n, t.name, true], REAL_MS))
    try { await this.#do(() => this.#line.ask('press', [t.n, t.name], 5_000), () => this.#line.ask('clickThing', [t.n, t.name, false], REAL_MS)) }
    catch (e) { if (e instanceof Slow) return 'It was pressed, but the program hasn\'t answered since. It may be busy, or it asks something in another window.'; throw e }
  }
  async type(t: Thing, text: string, enter: boolean): Promise<string | void> {
    await this.#do(() => this.#line.ask('type', [t.n, t.name, text, false]), () => this.#line.ask('typeByHand', [t.n, t.name, text, false], REAL_MS))
    if (enter) await this.#mouse(() => this.#line.ask('shortcut', [this.hwnd, codes('Enter'), [t.n, t.name]], REAL_MS))
  }
  async keys(keys: string): Promise<void> { const c = codes(keys); await this.#mouse(() => this.#line.ask('shortcut', [this.hwnd, c], REAL_MS)) }
  scroll(direction: 'up' | 'down', t?: Thing): Promise<void> { return this.#do(() => this.#line.ask('scroll', [this.hwnd, direction === 'down', t?.n]), () => this.#line.ask('wheel', [this.hwnd, direction === 'down'], REAL_MS)) }
  async picture(): Promise<Picture> { return { type: 'image/png', data: Buffer.from(await this.#line.ask<string>('picture', [this.hwnd], 20_000), 'base64') } }
  at(x: number, y: number): Promise<Thing | null> { return this.#line.ask('at', [this.hwnd, x, y]) }
  async pressAt(x: number, y: number, double = false): Promise<void> { await this.#mouse(() => this.#line.ask('clickAt', [this.hwnd, x, y, double], REAL_MS)) }
  async front(): Promise<void> { await this.#line.ask('front', [this.hwnd]) }
}

const KEYS: Record<string, number> = { ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, enter: 0x0d, return: 0x0d, tab: 0x09, escape: 0x1b, esc: 0x1b, space: 0x20, backspace: 0x08, delete: 0x2e, del: 0x2e, insert: 0x2d, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, left: 0x25, up: 0x26, right: 0x27, down: 0x28, arrowleft: 0x25, arrowup: 0x26, arrowright: 0x27, arrowdown: 0x28, '-': 0xbd, plus: 0xbb, minus: 0xbd, '.': 0xbe, ',': 0xbc }
function codes(keys: string): number[] {
  return keys.replace(/\+\+$/, '+plus').split('+').map((k) => {
    const key = k.trim().toLowerCase(), f = /^f([1-9]|1[0-2])$/.exec(key)
    const code = KEYS[key] ?? (f ? 0x6f + Number(f[1]) : /^[a-z0-9]$/.test(key) ? key.toUpperCase().charCodeAt(0) : undefined)
    if (code === undefined) throw new Trouble(`There is no key called ${k.trim() || 'nothing'}.`)
    return code
  })
}

interface WindowsOptions { line: Line; mouse: WithMouse; /** Process numbers of the app itself. Its windows are none of the AI's business. */ own: number[]; closed?: (program: string) => string | undefined }
/** All windows of the user, under short names that stay the same. */
export class Windows {
  #o: WindowsOptions
  #windows = new Map<string, ProgramWindow>()
  #count = 0
  #apps: { at: number; list: AppInfo[] } | null = null
  constructor(options: WindowsOptions) { this.#o = options }

  async list(): Promise<ProgramWindow[]> {
    const { line, own, mouse } = this.#o
    const now = await line.ask<WindowInfo[]>('list', [own])
    const seen = new Set(now.map((w) => w.hwnd))
    for (const hwnd of this.#windows.keys()) if (!seen.has(hwnd)) this.#windows.delete(hwnd)
    return now.map((w) => {
      let known = this.#windows.get(w.hwnd)
      // Windows gives numbers of closed windows to new ones after a while.
      if (!known || known.program !== w.program) this.#windows.set(w.hwnd, known = new ProgramWindow(`w${++this.#count}`, w, line, mouse, (this.#o.closed ?? closed)(w.program)))
      known.name = w.title; known.minimized = w.minimized
      return known
    })
  }
  window(id: string): ProgramWindow | null { return [...this.#windows.values()].find((w) => w.id === id) ?? null }

  /** Looks a program up in the start menu, by the name a person would say. */
  async find(name: string): Promise<{ app: AppInfo; closed?: string } | { like: string[] }> {
    if (!this.#apps || Date.now() - this.#apps.at > 60_000) this.#apps = { at: Date.now(), list: await this.#o.line.ask<AppInfo[]>('apps', []) }
    const plain = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    const want = plain(name), { list } = this.#apps
    if (!want) return { like: [] }
    const exact = list.filter((a) => plain(a.name) === want)
    const near = exact.length ? exact : list.filter((a) => ` ${plain(a.name)} `.includes(` ${want} `))
    if (near.length !== 1 && !exact.length) return { like: (near.length ? near : list.filter((a) => plain(a.name).split(' ').some((w) => w.length > 2 && want.includes(w)))).slice(0, 8).map((a) => a.name) }
    const app = near[0]!, reason = closedApp(app)
    return { app, ...(reason ? { closed: reason } : {}) }
  }
  /** Starts it and waits for its window. null when none came. */
  async start(app: AppInfo, signal: AbortSignal): Promise<ProgramWindow | null> {
    const before = new Set((await this.list()).map((w) => w.id))
    await this.#o.line.ask('launch', [app.id])
    for (let i = 0; i < 40 && !signal.aborted; i++) {
      await new Promise((r) => { setTimeout(r, 300) })
      const fresh = (await this.list()).find((w) => !before.has(w.id))
      if (!fresh) continue
      // Many programs show a first window for a moment only. One that stays is the real one.
      await new Promise((r) => { setTimeout(r, 500) })
      if ((await this.list()).includes(fresh)) return fresh
    }
    return null
  }
}
