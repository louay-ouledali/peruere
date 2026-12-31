/**
 * The app as a page to click through, with made-up data and a stand-in model, only on this computer. It walks nothing and stays open.
 * `node packages/android/dev/open.ts [--phone] [--fresh] [--build]`.
 */
import { execFileSync, execSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const asked = new Set(process.argv.slice(2)), phone = asked.has('--phone'), fresh = asked.has('--fresh'), build = asked.has('--build')
for (const a of asked) if (!['--phone', '--fresh', '--build'].includes(a)) stop(`There is no ${a}. Known: --phone, --fresh, --build.`)
const root = join(import.meta.dirname, '../../..'), out = join(root, 'walks/open/out'), PORT = Number(process.env.OPEN_PORT) || (phone ? 5198 : 5199), HOURS = 4
function stop(why: string): never { console.log(why); process.exit(1) }

// Somebody may be playing or talking to the app: then nothing starts here.
const running = /genshin|llama-server|qwen3-asr/i.exec(execFileSync('tasklist', ['/nh'], { encoding: 'utf8' }))
if (running) stop(`Not started: ${running[0]} is running. Try again when it is closed.`)
await new Promise<void>((free) => { const s = createServer(); s.on('error', () => stop(`Port ${PORT} is taken. Is the page already open?`)); s.listen(PORT, '127.0.0.1', () => s.close(() => free())) })

if (build) {
  console.log('Building. This takes a minute.')
  const line = phone ? `npx vite build web --outDir "${join(out, 'phone')}"` : `npx electron-vite build --outDir "${out}"`
  execSync(line, { cwd: join(root, phone ? 'packages/android' : 'packages/desktop'), stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, VITE_LOOK: '1' } })
}
const own = phone ? join(out, 'phone') : join(out, 'renderer'), usual = join(root, phone ? 'packages/android/web/out/www' : 'packages/desktop/out/renderer'), WWW = existsSync(join(own, 'index.html')) ? own : usual
if (!existsSync(join(WWW, 'index.html'))) stop('Nothing is built yet. Start it with --build.')

// Everything this makes in the temporary folder goes into one folder of its own, which goes away at the end. Ones left by a run that was killed go now, only those of this port: it is free, so nobody uses them, while the other page may be open.
const real = tmpdir(), MINE = `app-open-${PORT}-`
for (const n of readdirSync(real)) if (n.startsWith(MINE)) try { rmSync(join(real, n), { recursive: true, force: true }) } catch { /* something still holds it */ }
const temp = mkdtempSync(join(real, MINE))
Object.assign(process.env, {
  TEMP: temp, TMP: temp, TMPDIR: temp, LOOK_OPEN: '1', LOOK_CONNECTORS: '1', LOOK_NET: '1', LOOK_CONNECT: '1', LOOK_WWW: WWW,
  FAKE_PLAY: pathToFileURL(join(import.meta.dirname, 'actors/open.mjs')).href, ...(fresh ? { LOOK_NEW: '1' } : {}),
})

type Core = (what: string, more?: object) => Promise<any>
/** Fills every page. One that fails is said and left empty, the rest goes on. */
async function fill(core: Core): Promise<void> {
  const step = async (what: string, run: () => Promise<unknown>): Promise<void> => { try { await run() } catch (e) { console.log(`Left out, ${what}: ${(e as Error).message}`) } }
  const ask = (method: string, input?: object): Promise<any> => core('ask', { method, ...(input ? { input: JSON.stringify(input) } : {}) })
  const idle = async (): Promise<void> => { for (let i = 0; i < 400; i++) { if (!(await core('sessions') as { state: string }[]).some((s) => s.state === 'working')) return; await new Promise((r) => setTimeout(r, 50)) } }
  for (const name of ['bots', 'assistants', 'connectors', 'shop', 'kept', 'nudge', 'belongings', 'pictures', 'webon']) await step(name, () => core(name))
  for (const name of ['follow', 'finds']) await step(name, () => core('moment', { name }))
  await idle()
  await step('the project', async () => {
    const { id } = await core('code') as { id: string }
    await ask('sessions.update', { id, title: 'A project to try things in' })
  })
  await step('pins and labels', async () => {
    const all = await core('sessions') as { id: string; title: string }[], mark = async (title: string, change: object): Promise<void> => { const s = all.find((x) => x.title === title); if (s) await ask('sessions.mark', { id: s.id, ...change }) }
    await mark('A weekend in Strasbourg', { pinned: true, labels: ['Travel'] }); await mark('Letter to the landlord', { labels: ['Home'] }); await mark('Compare two phone contracts', { labels: ['Home', 'Money'] }); await mark('A name for the cat', { archived: true })
  })
  // Last, so it stands on top: the chat that says which words bring what.
  await step('the first chat', async () => {
    const { id } = await ask('sessions.create', { kind: 'chat' }) as { id: string }
    if (process.env.LOOK_THEME) await core('theme', { name: process.env.LOOK_THEME })
    await core('say', { id, text: 'What can I try here?' }); await idle()
    await ask('sessions.update', { id, title: 'How to try things here' }); await ask('sessions.mark', { id, pinned: true })
  })
}

let close: () => Promise<void>
if (phone) {
  const { stand } = await import('./stand.ts'), s = await stand({ seed: !fresh, port: PORT })
  if (!fresh) await fill(s.core)
  close = s.close
} else {
  const child: ChildProcess = spawn(process.execPath, [join(import.meta.dirname, 'core.ts'), ...(fresh ? [] : ['seed'])], { stdio: ['pipe', 'pipe', 'inherit'] }), answers: ((a: any) => void)[] = [], begun = new Promise((r) => answers.push(r))
  createInterface({ input: child.stdout! }).on('line', (l) => { if (l.startsWith('{')) answers.shift()?.(JSON.parse(l)) })
  const core: Core = (what, more = {}) => new Promise((ok, no) => { answers.push((a) => (a.error ? no(new Error(a.error)) : ok(a.result))); child.stdin!.write(`${JSON.stringify({ do: what, ...more })}\n`) })
  await begun
  const door = await core('window', { origin: `http://127.0.0.1:${PORT}` })
  if (!fresh) await fill(core)
  const folder = ((await core('sessions')) as { folder: string | null }[]).find((x) => x.folder)?.folder ?? null
  // What the desktop would give the window. Nothing here opens a file or a program.
  const BRIDGE = `window.bridge={look:(l)=>localStorage.setItem('walk-look',JSON.stringify(l.colours)),service:async()=>(${JSON.stringify(door)}),pick:async()=>${JSON.stringify(folder)},saveAs:async()=>null,openFile:async()=>'',loading(){},name:{sign(){},called(){},onAway(){},onStop(){}},onServiceRestart(){},`
    + `side:{pages:async()=>({tabs:[],on:null,shown:0}),open:async()=>true,place(){},press(){},point:async()=>null,onSeek(){},onFound(){return()=>{}},find(){},onPages(){return()=>{}}}}`
  const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
  const server = createServer((q, r) => {
    const at = q.url!.split('?')[0]!, file = at === '/' ? 'index.html' : at.slice(1), f = join(WWW, file)
    if (at === '/bridge.js') return void r.writeHead(200, { 'content-type': 'text/javascript' }).end(BRIDGE)
    if (file.includes('..') || !existsSync(f)) return void r.writeHead(404).end()
    const data = readFileSync(f)
    r.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(file.endsWith('.html') ? String(data).replace('<head>', '<head><script src="/bridge.js"></script>') : data)
  })
  await new Promise<void>((r) => server.listen(PORT, '127.0.0.1', r))
  close = async () => {
    server.close(); server.closeAllConnections()
    if (child.exitCode !== null || child.signalCode) return
    const gone = new Promise<void>((r) => child.on('exit', () => r()))
    child.stdin!.end()
    const late = setTimeout(() => { try { execFileSync('taskkill', ['/t', '/f', '/pid', String(child.pid)], { stdio: 'ignore' }) } catch { /* over already */ } }, 10_000)
    await gone; clearTimeout(late)
  }
}

let ending = false
async function end(why: string): Promise<void> {
  if (ending) return
  ending = true
  console.log(why)
  await close().catch(() => {})
  try { rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) } catch { console.log(`Still held by something, goes at the next start: ${temp}`) }
  process.exit(0)
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) process.on(signal, () => void end('Ended.'))
setTimeout(() => void end(`Ended after ${HOURS} hours.`), HOURS * 3_600_000)
// A word on the input ends it too, for whoever can't press Ctrl C.
process.stdin.on('data', (d) => { if (String(d).trim() === 'end') void end('Ended.') })
console.log(`Open at http://127.0.0.1:${PORT}  (${phone ? 'the phone' : 'the window'}${fresh ? ', just installed' : ''}). Ctrl C ends it.`)
