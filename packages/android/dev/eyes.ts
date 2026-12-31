/** A browser without a window, as wide as a phone. Only what looking at the screens needs. */
// First, so that everything made later lies where it is cleared away.
import { endsFirst } from './scrap.ts'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'

const PROGRAM = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p))
export interface Eyes { run<T>(code: string): Promise<T>; until(code: string, what?: string): Promise<void>; tap(text: string, where?: string): Promise<void>; type(text: string): Promise<void>; /** One of the keys that mean something. */ key(key: 'Enter' | 'Escape' | 'Backspace'): Promise<void>; shot(file: string): Promise<void>; problems: string[]; /** Anything else the browser can do, such as keys. */ ask(method: string, params?: object): Promise<any>; close(): Promise<void> }
export async function eyes(url: string, width: number, height: number, moving = false, more: string[] = [], /** Fingers and a narrow page. Else a mouse. */ phone = true): Promise<Eyes> {
  if (!PROGRAM) throw new Error('No Chromium browser was found.')
  const profile = mkdtempSync(join(tmpdir(), 'app-eyes-'))
  const child = spawn(PROGRAM, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--remote-debugging-port=0', ...more, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
  // The whole family of it: one that is left keeps its files, and the folder stays.
  endsFirst(() => { if (child.exitCode !== null) return; if (process.platform === 'win32') execFileSync('taskkill', ['/t', '/f', '/pid', String(child.pid)], { stdio: 'ignore' }); else child.kill() })
  const wait = async <T>(get: () => T | Promise<T>, what: string): Promise<NonNullable<T>> => { for (let i = 0; i < 200; i++) { const v = await Promise.resolve().then(get).catch(() => null); if (v) return v; await new Promise((r) => setTimeout(r, 50)) } throw new Error(`Never came: ${what}`) }
  const port = await wait(() => readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0], 'the browser')
  const target = await wait(async () => ((await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[]).find((t) => t.type === 'page'), 'a page')
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => ws.once('open', r))
  const open = new Map<number, (r: any) => void>(), problems: string[] = []; let n = 0
  ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.id) { open.get(m.id)?.(m); open.delete(m.id) } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !m.params.entry.url?.endsWith('/favicon.ico')) problems.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(m.params.args.map((a: any) => a.value ?? a.description).join(' ')) })
  const cdp = (method: string, params: object = {}): Promise<any> => new Promise((ok, no) => { const id = ++n; open.set(id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params })) })
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable')
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: phone ? 2 : 1, mobile: phone }); if (phone) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
  // Without movement the walk doesn't have to wait for any, and the setting itself is tried.
  if (!moving) await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await cdp('Page.navigate', { url })
  const run = async <T>(code: string): Promise<T> => { const r = await cdp('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'failed'); return r.result.value as T }
  const until = async (code: string, what = code): Promise<void> => { await wait(() => run(`!!(${code})`), what) }
  const settle = (): Promise<unknown> => new Promise((r) => setTimeout(r, moving ? 450 : 90))
  return {
    run, until, problems, ask: cdp,
    /** Touches the thing with this text that a finger can reach, not one below a sheet. */
    async tap(text, where = 'button, [role=tab], a') {
      const find = `[...document.querySelectorAll(${JSON.stringify(where)})].filter((e) => !e.disabled && e.getClientRects().length && (e.getAttribute('aria-label') === ${JSON.stringify(text)} || e.textContent.trim().startsWith(${JSON.stringify(text)}))).map((e) => { e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(), p = { x: r.x + r.width / 2, y: r.y + r.height / 2 }; return e.contains(document.elementFromPoint(p.x, p.y)) ? p : null }).filter(Boolean).at(-1)`
      await settle()
      await until(find, `“${text}” to touch`)
      const p = await run<{ x: number; y: number }>(find)
      await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await settle()
    },
    type: async (text) => { await cdp('Input.insertText', { text }) },
    key: async (key) => { const code = { Enter: 13, Escape: 27, Backspace: 8 }[key]; for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }) },
    shot: async (file) => { await settle(); writeFileSync(file, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64')) },
    close: async () => { await cdp('Browser.close').catch(() => {}); ws.close(); await new Promise((r) => { child.on('exit', r); setTimeout(() => { child.kill(); r(0) }, 3_000).unref() }); rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) },
  }
}

/** What a person would see at once: words or buttons that are cut off at a side, and buttons that something else lies on. Runs in the page. */
export function faults(): string[] {
  const out: string[] = [], over = document.querySelector('.up, dialog[open]') ?? document.body, name = (x: Element): string => `${x.tagName.toLowerCase()}${typeof x.className === 'string' && x.className ? `.${x.className.trim().split(/\\s+/).slice(0, 2).join('.')}` : ''}`
  const open = !!document.querySelector('.sheet, .menu, .ring, .session-more, .notice, .talk, .memory-pop, [role=menu], [role=listbox]')
  for (const x of over.querySelectorAll('*')) {
    if (x.closest('svg, .xterm, .unseen, [aria-hidden=true], [inert], .wall, .logo') || !x.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const control = x.matches('button, input, select, textarea, a'), words = [...x.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim())
    if (!control && !words) continue
    let r = x.getBoundingClientRect()
    if (words && !control) { const range = document.createRange(); range.selectNodeContents(x); r = range.getBoundingClientRect() }
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) continue
    const says = `“${(x.textContent!.trim() || x.getAttribute('aria-label') || x.getAttribute('placeholder') || '').slice(0, 40)}”`
    if (control && !x.textContent!.trim() && !x.getAttribute('aria-label') && !x.getAttribute('title') && !x.getAttribute('placeholder') && !x.closest('label') && !x.getAttribute('aria-labelledby') && !(x.id && document.querySelector(`label[for="${x.id}"]`))) out.push(`NAMELESS ${name(x)} in ${x.parentElement ? name(x.parentElement) : ''}`)
    // On a phone a finger has to hit it. Links inside of a sentence are as high as the words.
    if (innerWidth < 500 && x.matches('button, select') && (r.height < 34 || r.width < 30) && !x.closest('p, h2, h3, li > span')) out.push(`SMALL ${Math.round(r.width)}x${Math.round(r.height)} ${says} ${name(x)}`)
    let dots = false, rolls = false
    for (let up: Element | null = x; up && up !== document.documentElement; up = up.parentElement) {
      const st = getComputedStyle(up), b = up.getBoundingClientRect()
      if (st.textOverflow === 'ellipsis' || st.webkitLineClamp !== 'none') dots = true
      if (/auto|scroll/.test(st.overflowX)) rolls = true
      if (dots || rolls) break
      if (up !== x && /hidden|clip/.test(st.overflowX) && (r.right > b.right + 2 || r.left < b.left - 2) && b.width > 4) { out.push(`CUT ${says} ${name(x)} in ${name(up)}`); break }
    }
    if (!dots && !rolls && (r.right > innerWidth + 1 || r.left < -1)) out.push(`OUTSIDE ${says} ${name(x)}`)
    if (control && !open && r.width > 8) {
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, top = cx > 0 && cy > 0 && cx < innerWidth && cy < innerHeight ? document.elementFromPoint(cx, cy) : null
      let within = true
      for (let up = x.parentElement; up; up = up.parentElement) { const st = getComputedStyle(up), b = up.getBoundingClientRect(); if (st.overflowY !== 'visible' && (cy < b.top || cy > b.bottom)) { within = false; break } }
      if (top && within && !x.contains(top) && !top.contains(x) && !top.closest('label')) out.push(`COVERED ${says} ${name(x)} by ${name(top)}`)
    }
  }
  return out
}
