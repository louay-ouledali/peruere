/**
 * Walks through the side of the real window: browser, terminal and plan. `node packages/android/dev/beside.ts <empty folder> [shown]`, after `npm run build`.
 * The built Electron app starts with a folder of its own, a made-up model and made-up pages, all on 127.0.0.1. Its window lies outside the screens and never takes the keyboard. Only with `shown` it is on the screen, without focus.
 * `ELECTRON_PROGRAM` names the program when this copy has none of its own.
 * It writes `ok` or `fault` for each step, and pictures of the window and of the page. The window draws the page over itself, so no single picture holds both. It ends everything it started, at the latest after a minute and a half.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as listener, type AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { WebSocket } from 'ws'
import { PROTOCOL } from '../../core/src/server/protocol.ts'
import { fakeProvider } from '../../core/test/connector/fake-provider.ts'

type Any = Record<string, any>
type Call = [tool: string, input: Any]
const [given, want] = process.argv.slice(2)
if (!given) throw new Error('Name an empty folder for the data and the pictures.')
const out = resolve(given), project = join(out, 'project'), /** LOOK_APP: another folder with a build in it, so that a window that is open keeps its own. */ DESKTOP = process.env.LOOK_APP || join(import.meta.dirname, '../../desktop'), ELECTRON = process.env.ELECTRON_PROGRAM || join(import.meta.dirname, '../../../node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron')
if (existsSync(out) && readdirSync(out).length) throw new Error('This folder is not empty.')
for (const f of [ELECTRON, join(DESKTOP, 'out/main/index.js')]) if (!existsSync(f)) throw new Error(`${f} is missing. Run npm run build first.`)
mkdirSync(join(project, 'plans'), { recursive: true })
const PLAN = '# A small shop\r\n\r\n- [ ] Build it\r\n  - Check: `npm test`\r\n  - [ ] the list\r\n  - [ ] the basket\r\n- [ ] Open it\r\n'
writeFileSync(join(project, 'plans', 'shop.md'), PLAN)
writeFileSync(join(project, 'serve.mjs'), "console.log('ready, number ' + process.pid); setInterval(() => console.log('tick'), 400)\n")

/** The check of a task: it passes when the file is there. */
writeFileSync(join(project, 'check.mjs'), "import { existsSync } from 'node:fs'\nif (!existsSync(process.argv[2])) { console.log('missing ' + process.argv[2]); process.exit(1) }\n")
const TEA = '# Tea\n\n- [ ] list.txt\n  - Check: `node check.mjs list.txt`\n- [ ] price.txt\n  - Check: `node check.mjs price.txt`\n'

const sleep = (ms: number): Promise<void> => new Promise((ok) => { setTimeout(ok, ms) })
const sure = (ok: unknown, why: string): void => { if (!ok) throw new Error(why) }
async function until<T>(get: () => T | Promise<T>, what: string, ms = 3_000): Promise<NonNullable<T>> {
  const from = Date.now()
  for (;;) { const v = await Promise.resolve().then(get).catch(() => null); if (v) return v as NonNullable<T>; if (Date.now() - from > ms) throw new Error(`Never came: ${what}`); await sleep(60) }
}
const within = <T>(work: Promise<T>, ms: number, what: string): Promise<T> => { let t: NodeJS.Timeout; return Promise.race([work, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error(`Took too long: ${what}`)), ms) })]).finally(() => clearTimeout(t)) }

// The made-up page and the made-up model

const HTML = `<!doctype html><title>Tea shop</title><style>body{font:16px sans-serif;margin:24px;background:#fff;color:#111}button,input{font:inherit;padding:10px;margin:12px 0;display:block}</style>
<h1>Tea shop</h1><p>Made up for a walk through the app.</p><label>Your name <input id="name"></label><button id="first">First</button><button id="order">Order tea</button><button id="last">Last</button><button id="leave">Empty the basket</button><div style="height:2400px"></div><p>The end</p>
<script>window.got=[];addEventListener('click',(e)=>{const r=e.target.getBoundingClientRect();got.push({id:e.target.id,real:e.isTrusted,inside:e.clientX>=r.x&&e.clientX<=r.right&&e.clientY>=r.y&&e.clientY<=r.bottom})},true);document.getElementById('leave').onclick=()=>{window.sure=confirm('Empty the basket?')}</script>`
const pages = createServer((q, r) => { r.writeHead(q.url === '/' ? 200 : 404, { 'content-type': 'text/html' }).end(q.url === '/' ? HTML : '') })
await new Promise<void>((ok) => { pages.listen(0, '127.0.0.1', ok) })
const SHOP = `http://127.0.0.1:${(pages.address() as AddressInfo).port}/`

/** What the model does in the answer that runs now: each step gets the output of the one before. */
/** The app can put a step on hold for one more look. The model then makes the same call again, as a real one is told to. */
const HOLDS = '(From the app: this step is on hold'
let script: ((last: string) => Call)[] = [], broken = ''
/** What it was given to read when it looked at the changes. */
let looked = ''
/** The instructions it got last. */
let told = ''
/** A task of a plan comes with an empty memory. The model writes the list, and only says that it wrote the prices. null: this is no task. */
function worksOn(all: { role: string; content: unknown }[]): Call | string | null {
  const order = all.filter((m) => m.role === 'user').map((m) => String(m.content)).join('\n')
  if (order.includes('Read these changes of a project.')) { looked = order; return 'Nothing found.' }
  const task = /Your task:\n(.*)/.exec(order)?.[1]
  return task === undefined ? null : task === 'list.txt' && !all.some((m) => m.role === 'tool') ? ['write_file', { path: 'list.txt', text: 'green tea\n' }] : 'DONE\nIt is written.'
}
const model = await fakeProvider({
  '/v1/models': () => ({ json: { data: [{ id: 'walker' }] } }),
  '/v1/chat/completions': (body) => {
    const all = body.messages as { role: string; content: string }[], done = all.slice(all.findLastIndex((m) => m.role === 'user') + 1).filter((m) => m.role === 'tool' && !m.content.startsWith(HOLDS)), next = body.tools ? script[done.length] : undefined, usage = { prompt_tokens: 100, completion_tokens: 10 }
    let call: Call | null = null
    const own = worksOn(all)
    told = String(all[0]?.content ?? '')
    if (typeof own === 'string') return { sse: [{ choices: [{ delta: { content: own }, finish_reason: 'stop' }], usage }, 'data: [DONE]'] }
    try { call = own ?? (next ? next(String(done.at(-1)?.content ?? '')) : null) } catch (e) { broken = (e as Error).message }
    return { sse: [call ? { choices: [{ delta: { tool_calls: [{ index: 0, id: `c${Date.now()}`, function: { name: call[0], arguments: JSON.stringify(call[1]) } }] }, finish_reason: 'tool_calls' }], usage } : { choices: [{ delta: { content: 'Done.' }, finish_reason: 'stop' }], usage }, 'data: [DONE]'] }
  },
})
/** The number in brackets of the thing with this name. Several things can stand in one line. */
const numberOf = (text: string, name: string): number => { const m = [...text.matchAll(/\[(\d+)\] [^"[\]\n]*"([^"]*)"/g)].find((x) => x[2] === name); if (!m) throw new Error(`"${name}" has no number in: ${text.slice(0, 600)}`); return Number(m[1]) }

// The app

interface Eye { run<T>(code: string): Promise<T>; ask(method: string, params?: object): Promise<any>; problems: string[]; close(): void }
async function eye(url: string): Promise<Eye> {
  const ws = new WebSocket(url), open = new Map<number, (m: Any) => void>(), problems: string[] = []
  let n = 0
  await new Promise<void>((ok, no) => { ws.once('open', ok); ws.once('error', no) })
  ws.on('error', () => {})
  ws.on('message', (raw) => { const m = JSON.parse(String(raw)) as Any; if (m.id) { open.get(m.id)?.(m); open.delete(m.id) } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text) })
  const ask = (method: string, params: object = {}): Promise<any> => within(new Promise((ok, no) => { const id = ++n; open.set(id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params })) }), 5_000, method)
  await ask('Runtime.enable')
  return { ask, problems, close: () => ws.terminate(), run: async <T>(code: string): Promise<T> => { const r = await ask('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'failed'); return r.result.value as T } }
}
const freePort = (): Promise<number> => new Promise((ok) => { const s = listener(); s.listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => ok(port)) }) })

let home = '', app: ChildProcess | null = null, win: Eye | null = null, page: Eye | null = null, service: WebSocket | null = null, port = 0, said = 0
const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>()
const ask = (method: string, params?: Any): Promise<any> => within(new Promise((ok, no) => { const id = ++said; waiting.set(id, { ok, no }); service!.send(JSON.stringify({ id, method, ...(params ? { params } : {}) })) }), 8_000, method)
const targets = async (): Promise<Any[]> => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Any[]
async function start(how: 'outside' | 'shown'): Promise<void> {
  port = await freePort(); home = join(out, `data-${how}`)
  const env: NodeJS.ProcessEnv = { ...process.env, APP_DATA_DIR: home, APP_QUIET: how }
  delete env.ELECTRON_RENDERER_URL; delete env.ELECTRON_RUN_AS_NODE
  app = spawn(ELECTRON, [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1', DESKTOP], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let words = ''
  for (const s of [app.stdout!, app.stderr!]) s.on('data', (d) => { words += String(d); writeFileSync(join(out, `app-${how}.txt`), words) })
  const t = await until(async () => (await targets()).find((x) => /renderer\/index\.html/.test(x.url as string)), 'the window', 20_000)
  win = await eye(t.webSocketDebuggerUrl as string)
  // Without the keyboard the window would count as put away, and fields in it could not be typed in.
  await win.ask('Emulation.setFocusEmulationEnabled', { enabled: true }); await win.ask('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  const at = await until(() => win!.run<{ port: number; key: string }>('window.bridge.service()'), 'the service', 15_000)
  service = new WebSocket(`ws://127.0.0.1:${at.port}`, [PROTOCOL, `key.${at.key}`])
  await new Promise<void>((ok, no) => { service!.once('open', ok); service!.once('error', no) })
  service.on('error', () => {})
  service.on('message', (raw) => { const m = JSON.parse(String(raw)) as Any, w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); if (m.ok) w.ok(m.result); else w.no(new Error(m.error)) })
}
const shoot = async (e: Eye, name: string): Promise<void> => { writeFileSync(join(out, `${name}.png`), Buffer.from((await e.ask('Page.captureScreenshot', { format: 'png' })).data as string, 'base64')) }
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
const kill = (a: ChildProcess): void => { if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', String(a.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) } catch { /* gone meanwhile */ } else a.kill('SIGKILL') }
process.on('exit', () => { if (app?.pid && app.exitCode === null) kill(app) })
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(s, () => process.exit(1))
/** First the way a user would close it. What is left after that is ended. */
async function stop(): Promise<void> {
  const a = app
  page?.close(); page = null
  if (a?.pid && a.exitCode === null) {
    const gone = new Promise<void>((ok) => { a.once('exit', () => ok()) })
    await win?.run('window.close()').catch(() => {})
    await Promise.race([gone, sleep(7_500)])
    if (a.exitCode === null) { say('fault', 'the app closes by itself', 'It had to be ended.'); kill(a) }
  }
  app = null
  win?.close(); win = null
  service?.terminate(); service = null
}

// The walk

let faults = 0, count = 0, over = false
function say(how: 'ok' | 'fault', what: string, why = ''): void { if (how === 'fault') faults++; console.log(`${how.padEnd(5)} ${what}${why ? `: ${why.replace(/\s+/g, ' ').slice(0, 700)}` : ''}`) }
async function step(what: string, run: () => Promise<string | void>): Promise<void> {
  if (over) return
  await tidy()
  const name = `${String(++count).padStart(2, '0')}-${what.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`
  let why = '', note = ''
  try { note = await run() ?? '' } catch (e) { why = (e as Error).message || 'It failed.' }
  if (over) return
  say(why ? 'fault' : 'ok', what, why || note)
  await sleep(120)
  for (const [e, of] of [[win, 'window'], [page, 'page']] as const) if (e) await shoot(e, `${name}-${of}`).catch(() => {})
}
interface Box { x: number; y: number; width: number; height: number }
const boxOf = (code: string): Promise<Box | null> => win!.run<Box | null>(`(() => { const e = ${code}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width && r.height ? { x: r.x, y: r.y, width: r.width, height: r.height } : null })()`)
const button = (where: string, text: string): string => `[...document.querySelectorAll(${JSON.stringify(where)})].find((e) => !e.disabled && (e.textContent.trim().startsWith(${JSON.stringify(text)}) || e.getAttribute('aria-label') === ${JSON.stringify(text)}))`
/** Where the window has put the pages, in its own words. */
const where = (): { seen: string | null; all: Record<string, Box> } => JSON.parse(readFileSync(join(home, 'side.json'), 'utf8'))
let held: { x: number; y: number } | null = null, size: [number, number] | null = null
/** A step that went wrong must not spoil the next one. */
async function tidy(): Promise<void> {
  if (!win) return
  try {
    if (held) { await mouse('mouseReleased', held.x, held.y); held = null }
    if (await win.run("!!document.querySelector('.ring')")) { await escape(); await until(async () => !(await win!.run("!!document.querySelector('.ring')")), 'the menu closes') }
    // A page that waits for an answer does nothing else.
    await win.run("[...document.querySelectorAll('.pages-works[role=alert] button')].at(-1)?.click()")
    size ??= await win.run<[number, number]>('[outerWidth, outerHeight]')
    if (await win.run(`outerWidth !== ${size[0]}`)) { await win.run(`resizeTo(${size[0]}, ${size[1]})`); await sleep(300) }
    if (chat && (await state()) !== 'idle') { await ask('chat.stop', { sessionId: chat }); await until(async () => (await state()) === 'idle', 'the AI stops') }
    if (count > 1 && !(await win.run("!!document.querySelector('.side')"))) await press(button('.at-right button', 'Side view'), 'the button for the side')
  } catch (e) { console.log(`      Before the next step the window could not be put in order: ${(e as Error).message}`) }
}
const escape = async (): Promise<void> => { for (const type of ['keyDown', 'keyUp']) await win!.ask('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }) }
const mouse = (type: string, x: number, y: number, held = false): Promise<unknown> => win!.ask('Input.dispatchMouseEvent', { type, x, y, button: held || type !== 'mouseMoved' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 })
/** A real click in the middle of it. Whatever lies over it gets the click instead, as with a user. */
async function press(code: string, what: string): Promise<void> {
  const b = await until(() => boxOf(code), what), x = b.x + b.width / 2, y = b.y + b.height / 2
  const over = (): Promise<string> => win!.run<string>(`(() => { const e = ${code}, at = document.elementFromPoint(${x}, ${y}); return at && (e?.contains(at) || at.contains(e)) ? '' : at ? at.tagName.toLowerCase() + '.' + at.className : 'nothing' })()`)
  await until(async () => !(await over()), '', 1_000).catch(async () => { throw new Error(`Over ${what} lies ${await over()}.`) })
  await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y, true); await mouse('mouseReleased', x, y)
}
/** One thing with all the room. Its name stands in the free space, and from another one the way there leads over it. */
const kind = async (name: string): Promise<void> => {
  const id = { Browser: 'browser', Terminal: 'terminal', Files: 'project', History: 'past', Plan: 'plan', 'Left to do': 'todos' }[name] ?? 'all'
  if ((await win!.run<string>("document.querySelector('.side-top')?.dataset.kind ?? ''")) === id) return
  if (await win!.run<boolean>("!!document.querySelector('.side-back')")) await press("document.querySelector('.side-back')", 'the way back to everything')
  if (id === 'all') return
  if (!(await win!.run<boolean>("!!document.querySelector('.add-beside')"))) await press("document.querySelector('.side-add')", 'Add')
  await press(`document.querySelector('.add-beside [data-tile=${id}]')`, `the way to ${name}`)
}
const sideText = (): Promise<string> => win!.run<string>("document.querySelector('.side')?.innerText ?? ''")
let chat = ''
const state = async (): Promise<string> => ((await ask('sessions.list')) as Any[]).find((s) => s.id === chat)!.state as string
const calls = async (): Promise<Any[]> => ((await ask('sessions.messages', { id: chat })) as Any[]).at(-1)!.steps?.flatMap((s: Any) => s.calls) ?? []
/** The model does these steps, and every question is answered with yes. */
async function plays(text: string, steps: typeof script, ms = 6_000): Promise<Any[]> {
  script = steps; broken = ''
  await ask('chat.send', { sessionId: chat, text })
  await until(async () => {
    const s = await state()
    if (s === 'needs-you') for (const c of await calls()) if (c.state === 'asking') await ask('tools.answer', { sessionId: chat, callId: c.id, decision: 'once' }).catch(() => {})
    return s === 'idle'
  }, `the end of "${text}"`, ms)
  const all = (await calls()).filter((c) => !c.held), bad = all.find((c) => c.state !== 'done')
  sure(!broken, broken); sure(!bad, `${bad?.tool} ended as ${bad?.state}: ${bad?.output}`); sure(all.length === steps.length, `${all.length} of ${steps.length} steps were made.`)
  return all
}
const got = (): Promise<Any[]> => page!.run<Any[]>('got')
/** The page lies exactly in its hole, and it has noticed how large it is now. */
const fits = async (): Promise<string> => {
  const hole = await until(() => boxOf("document.querySelector('.hole')"), 'the place of the page')
  let put: Box | undefined
  await until(() => { const w = where(); put = w.seen ? w.all[w.seen] : undefined; return !!put && (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(put![k] - hole[k]) <= 1) }, 'the right place').catch(() => { throw new Error(`The page lies at ${JSON.stringify(put ?? 'no place')}, its hole is ${JSON.stringify(hole)}.`) })
  let size: number[] = []
  await until(async () => { size = await page!.run<number[]>('[innerWidth, innerHeight]'); return Math.abs(size[0]! - hole.width) <= 2 && Math.abs(size[1]! - hole.height) <= 2 }, 'the right size', 3_000).catch(() => { throw new Error(`The page is ${size.join(' by ')}, its place is ${Math.round(hole.width)} by ${Math.round(hole.height)}.`) })
  return `${size.join(' by ')}`
}
/** Main has put it away, all but one dot in the corner, and it still draws: it noticed the size it has there. */
async function away(what: string): Promise<void> {
  const wide = await win!.run<number>('innerWidth')
  await until(() => { const w = where(); return w.seen === null && Object.values(w.all).every((b) => b.x >= wide - 1 || b.x + b.width <= 0) }, `the page is put away ${what}`)
  // Without a line to the AI it lies wholly outside and may rest.
  if (Object.values(where().all).some((b) => b.x >= wide - 1)) await until(async () => (await page!.run<number>('innerWidth')) === 1_100, `the page that is away ${what} still follows its size`)
}

async function walk(): Promise<void> {
  let server = 0
  await ask('settings.set', { level: 'between', tries: false, learns: false, web: false })
  await ask('connections.add', { kind: 'custom', name: 'Walk', address: `${model.origin}/v1`, free: true })
  const listed = ((await ask('connections.list')) as Any), { id } = (listed.models[0] ?? ((await ask('connections.models', { id: listed.connections[0].id })) as Any[])[0]) as { id: string }
  chat = ((await ask('sessions.create', { kind: 'work', folder: project, modelId: id })) as Any).id as string
  await ask('sessions.update', { id: chat, title: 'The tea shop', permission: 'ask-risky' })
  await step('the chat opens', async () => { await press(button('.session-open', 'The tea shop'), 'the chat in the list'); await until(() => boxOf(button('.at-right button', 'Side view')), 'its top') })
  await step('the side opens with the browser', async () => { await press(button('.at-right button', 'Side view'), 'the button for the side'); await kind('Browser'); await until(async () => (await sideText()).includes('it shows up here too'), 'the empty browser') })
  await step('the AI opens a page beside the chat', async () => {
    const [c] = await plays('Open the shop', [() => ['open', { what: SHOP }]])
    const t = await until(async () => (await targets()).find((x) => x.url === SHOP), 'the page')
    page = await eye(t.webSocketDebuggerUrl as string); sure(String(c!.output).includes('Tea shop') || (await page.run<string>('document.title')) === 'Tea shop', 'It is another page.'); return `size ${await fits()}`
  })
  if (!page) { say('fault', 'the steps on the page', 'There is no page, so they were left out.') } else {
    await step('the AI clicks the right button', async () => {
      await plays('Order', [() => ['look', { where: 't1' }], (l) => ['press', { where: 't1', number: numberOf(l, 'Order tea') }]])
      const all = await got(); sure(all.length === 1 && all[0]!.id === 'order' && all[0]!.real && all[0]!.inside, `The page got: ${JSON.stringify(all)}`)
    })
    await step('the AI types into the field', async () => { await plays('Write', [() => ['look', { where: 't1' }], (l) => ['type', { where: 't1', number: numberOf(l, 'Your name'), text: 'Ada, T\u00fcrkiye' }]]); const v = await page!.run<string>("document.getElementById('name').value"); sure(v === 'Ada, T\u00fcrkiye', `In the field stands: ${v}`) })
    await step('the AI scrolls', async () => { await plays('Scroll', [() => ['look', { where: 't1' }], () => ['scroll', { where: 't1', direction: 'down' }]]); const y = await page!.run<number>('scrollY'); sure(y > 0, 'The page did not move.'); return `${Math.round(y)} down` })
    await step('a question of the page is answered', async () => {
      await plays('Empty it', [() => ['look', { where: 't1' }], (l) => ['press', { where: 't1', number: numberOf(l, 'Empty the basket') }], () => ['look', { where: 't1' }], (l) => { sure(l.includes('Empty the basket?'), `The question was not shown: ${l.slice(0, 300)}`); return ['press', { where: 't1', number: numberOf(l, 'OK') }] }])
      sure((await page!.run('window.sure')) === true, 'The page did not get the yes.')
    })
    await step('a question of the page stands beside the chat for the user', async () => {
      await page!.run("setTimeout(() => { window.sure = confirm('Really all of it?') }, 0)"); await until(async () => (await sideText()).includes('Really all of it?'), 'the question'); await shoot(win!, 'question-window')
      await press(button('.pages-works button', 'Cancel'), 'Cancel'); await until(async () => !(await sideText()).includes('Really all of it?'), 'the question goes away'); sure((await page!.run('window.sure')) === false, 'The page did not get the no.')
    })
    await step('the AI goes on with a page nobody sees', async () => {
      await kind('Plan'); await away('behind the plan'); await page!.run('scrollTo(0, 0)'); const n = (await got()).length
      await plays('First', [() => ['look', { where: 't1' }], (l) => ['press', { where: 't1', number: numberOf(l, 'First') }]]); const all = await got(); sure(all.length === n + 1 && all.at(-1)!.id === 'first' && all.at(-1)!.inside, `The page got: ${JSON.stringify(all.slice(n))}`)
      await shoot(page!, 'unseen-page'); await kind('Browser'); return `size ${await fits()}`
    })
    await step('the user takes over', async () => {
      script = [() => ['look', { where: 't1' }], () => ['wait', { where: 't1', seconds: 30 }]]
      await ask('chat.send', { sessionId: chat, text: 'Wait' })
      await press("document.querySelector('.pages-works button')", 'Take over'); await until(async () => (await state()) === 'idle', 'the AI stops')
      await until(async () => !(await sideText()).includes('The AI is working here'), 'the line goes away', 3_000); sure((await page!.run<string>('document.title')) === 'Tea shop', 'The page is gone.')
    })
    await step('the line can be dragged', async () => {
      await kind('Browser')
      const b = await until(() => boxOf("document.querySelector('.side-edge')"), 'the line'), x = b.x + b.width / 2, y = b.y + 300, was = (await boxOf("document.querySelector('.side')"))!.width
      await mouse('mouseMoved', x, y); held = { x, y }; await mouse('mousePressed', x, y, true); await mouse('mouseMoved', x + 60, y, true); await away('while it is dragged')
      await mouse('mouseMoved', x + 120, y, true); await mouse('mouseReleased', x + 120, y); held = null
      const now = (await boxOf("document.querySelector('.side')"))!.width; sure(Math.abs(was - now - 120) <= 6, `It went from ${was} to ${now}.`); return `size ${await fits()}`
    })
    await step('the menu lies over the page', async () => { await kind('Browser'); await press("document.querySelector('.to-menu')", 'the menu'); await until(() => boxOf("document.querySelector('.ring')"), 'the menu'); await away('below the menu'); await shoot(win!, 'menu-open'); await escape(); await until(async () => !(await win!.run("!!document.querySelector('.ring')")), 'the menu closes'); return `size ${await fits()}` })
    await step('a narrow window shows one of both', async () => {
      await kind('Browser'); await win!.run('resizeTo(940, 620)')
      await until(() => win!.run('innerWidth <= 940 && !!document.querySelector(".beside.narrow")'), 'the narrow window', 3_000)
      sure(await win!.run("document.querySelector('.beside-chat').hidden"), 'The chat is still there.'); const size = await fits(); await shoot(win!, 'narrow-window'); await shoot(page!, 'narrow-page')
      await press(button('.side-top button', 'Chat'), 'the way to the chat'); await until(() => win!.run("!document.querySelector('.side') && !document.querySelector('.beside-chat').hidden"), 'the chat'); await away('beside the chat')
      await press(button('.at-right button', 'Side view'), 'the button for the side'); return `size ${size}`
    })
  }
  await step('the terminal shows a command and a server', async () => {
    await kind('Terminal')
    const all = await plays('Start it', [() => ['run_command', { command: 'echo the kettle is on' }], () => ['run_command', { command: 'node serve.mjs', how: 'stays' }]], 12_000)
    server = Number(/number (\d+)/.exec(String(all[1]!.output))?.[1] ?? 0); sure(server && alive(server), `The server did not start: ${all[1]!.output}`)
    // A server that starts shows its own words at once.
    await until(async () => /ready, number \d+/.test(await sideText()), 'the server by itself'); await press(button('[role=tab]', 'The AI'), 'the tab of the AI'); await until(async () => (await sideText()).includes('the kettle is on'), 'the output of the command'); await press(button('[role=tab]', 'server-1'), 'the tab of the server'); await until(async () => /ready, number \d+[\s\S]*tick/.test(await sideText()), 'the words of the server')
  })
  await step('a click ticks the nested task and nothing else', async () => {
    await kind('Plan'); await until(async () => (await sideText()).includes('the basket'), 'the plan')
    await press("[...document.querySelectorAll('.plan-text li')].findLast((l) => l.textContent.trim() === 'the basket')?.querySelector('input')", 'the box of the nested task')
    const file = (): string => readFileSync(join(project, 'plans', 'shop.md'), 'utf8')
    await until(() => file() !== PLAN, 'the tick in the file', 3_000); sure(file() === PLAN.replace('[ ] the basket', '[x] the basket'), `The file is now: ${JSON.stringify(file())}`)
    await until(() => win!.run("[...document.querySelectorAll('.plan-text li')].findLast((l) => l.textContent.trim() === 'the basket')?.querySelector('input').checked"), 'the tick on the screen', 3_000)
  })
  await step('a plan is started from its card, and only a check that passes gives a tick', async () => {
    const file = (): string => readFileSync(join(project, 'plans', 'tea.md'), 'utf8'), box = (title: string): Promise<boolean | undefined> => win!.run<boolean | undefined>(`[...document.querySelectorAll('.plan-text li')].find((l) => l.textContent.trim().startsWith(${JSON.stringify(title)}))?.querySelector('input')?.checked`)
    await ask('sessions.update', { id: chat, permission: 'free-in-folder', planning: true })
    await plays('Plan it', [() => ['write_file', { path: 'plans/tea.md', text: TEA }]]); sure(file() === TEA, `The plan is: ${JSON.stringify(file())}`)
    await until(() => boxOf(button('.ask button', 'Start')), 'the card of the plan'); await until(async () => (await sideText()).includes('price.txt'), 'the plan beside the chat'); await shoot(win!, 'plan-card')
    script = []; await press(button('.ask button', 'Start'), 'Start on the card')
    const run = await until(async () => { const r = (await ask('plan.run', { sessionId: chat })) as Any | null; return r && !['working', 'pausing'].includes(r.state as string) && (await state()) === 'idle' ? r : null }, 'the end of the plan', 20_000), how = (run.tasks as Any[]).map((t) => `${t.title} ${t.state}`).join(', ')
    sure(run.state === 'done' && how === 'list.txt done, price.txt failed', `It ended as ${run.state}: ${how}. ${run.why ?? ''}`)
    sure(file() === TEA.replace('[ ] list.txt', '[x] list.txt'), `The file is now: ${JSON.stringify(file())}`); sure(!existsSync(join(project, 'price.txt')), 'The second file was written.')
    await until(async () => (await box('list.txt')) === true && (await box('price.txt')) === false, 'one tick on the screen'); await until(async () => (await sideText()).includes('It did not work out'), 'the word about the second task'); return how
  })
  await step('a look at the changes opens in the chat', async () => {
    looked = ''; await press(button('.plan-bar button', 'Look for faults'), 'Look for faults')
    await until(async () => ((await ask('sessions.messages', { id: chat })) as Any[]).at(-1)?.text?.includes('Nothing found.') && (await state()) === 'idle', 'the answer', 8_000)
    sure(looked.includes('green tea'), `The model did not get the change: ${looked.slice(-300)}`); await until(() => win!.run("document.querySelector('.beside-chat').innerText.includes('Nothing found.')"), 'the answer on the screen')
  })
  await step('the side closes and opens, and the page is still there', async () => {
    await press(button('.side-top button', 'Close the side. What is open here stays open'), 'the button that closes'); await until(() => win!.run("!document.querySelector('.side')"), 'the side closes')
    await press(button('.at-right button', 'Side view'), 'the button for the side'); await kind('Browser')
    if (!page) return
    const n = (await got()).length; sure(n > 0, 'The page was loaded anew.'); return `size ${await fits()}`
  })
  await step('a bot is turned on, opened, and answers a chat of its own', async () => {
    const shows = (text: string): Promise<true> => until(() => win!.run<true>(`document.body.innerText.includes(${JSON.stringify(text)})`), `"${text}" on the screen`)
    await press("document.querySelector('.to-menu')", 'the menu'); await until(() => boxOf("document.querySelector('.ring')"), 'the menu'); await sleep(500); await shoot(win!, 'bots-0-menu')
    await press(button('.ring button', 'Bots'), 'Bots in the menu'); await sleep(500); await shows('New bot'); await sleep(400)
    await press(button('button', 'Flint is on'), 'the switch of Flint'); await until(() => boxOf("document.querySelector('.bot-card[aria-label=Flint] .bot-foot .icon-button')"), 'Chat on the card of Flint'); await sleep(200); await shoot(win!, 'bots-1-list')
    await press("document.querySelector('.bot-card[aria-label=Flint] > button')", 'Flint'); await shows('What it remembers'); await sleep(300); await shoot(win!, 'bots-2-one')
    await press("document.querySelector('.bot-bar [aria-label=\"Change it\"]')", 'Change it'); await shows('of 400 words'); await sleep(300); await shoot(win!, 'bots-3-form')
    await press(button('.plan-acts button', 'Cancel'), 'Cancel'); await press(button('.bot-bar button', 'Write to it'), 'Write to it'); await until(() => boxOf("document.querySelector('.mate-hello')"), 'the new chat with Flint'); await sleep(300); await shoot(win!, 'bots-4-start')
    await press("document.querySelector('.composer-box textarea')", 'the message box'); await win!.ask('Input.insertText', { text: 'I want to open a tea shop.' })
    for (const type of ['keyDown', 'keyUp']) await win!.ask('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) })
    await shows('Done.'); sure(told.includes('You are Flint, one of the bots') && /You test ideas\.[^]*still open\.\s*$/.test(told), `The model was told: ${told.slice(0, 200)} ... ${told.slice(-200)}`)
    sure(await win!.run("document.querySelector('.mate-name b')?.textContent === 'Flint' && !!document.querySelector('.letters .theirs')"), 'The chat does not say who speaks.')
  })
  if (win!.problems.length) say('fault', 'the window reports no errors', win!.problems.join(' | '))
  await stop()
  if (server) { await sleep(300); if (alive(server)) { say('fault', 'the server ends with the app'); try { process.kill(server) } catch { /* gone meanwhile */ } } else say('ok', 'the server ends with the app') }
}

const began = Date.now()
try {
  await within((async () => {
    const first = want === 'shown' ? 'shown' as const : 'outside' as const
    await start(first)
    await shoot(win!, '00-start'); say('ok', `the app starts, ${first}`)
    await walk()
  })(), 80_000, 'the walk')
} catch (e) { over = true; say('fault', 'the walk', (e as Error).message) } finally {
  await stop().catch(() => {})
  await model.close(); pages.close(); pages.closeAllConnections()
}
console.log(`${faults ? `${faults} faults` : 'All fine'}, ${Math.round((Date.now() - began) / 1_000)} seconds. Pictures: ${out}`)
process.exit(faults ? 1 : 0)
