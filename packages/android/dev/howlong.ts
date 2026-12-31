/**
 * How long the app takes to stand there, without a model. `node packages/android/dev/howlong.ts <build of the window> [chats]`
 * The build is made with VITE_LOOK=1. Middle of nine: from the start of the service to the first list, and from asking for the page to the first chat on it.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { eyes } from './eyes.ts'

const [build = 'out', chats = '0'] = process.argv.slice(2), WWW = join(build, 'renderer')
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
const middle = (all: number[]): number => Math.round(all.sort((a, b) => a - b)[all.length >> 1]!)

const started: number[] = [], shown: number[] = []
for (let i = 0; i < 9; i++) {
  const from = performance.now(), child = spawn(process.execPath, [join(import.meta.dirname, 'core.ts'), ...(chats === '0' ? [] : ['seed'])], { stdio: ['pipe', 'pipe', 'inherit'] }), answers: ((a: any) => void)[] = [], begun = new Promise((r) => answers.push(r))
  createInterface({ input: child.stdout }).on('line', (l) => { if (l.startsWith('{')) answers.shift()?.(JSON.parse(l)) })
  const core = (what: string, more: object = {}): Promise<any> => new Promise((ok, no) => { answers.push((a) => (a.error ? no(new Error(a.error)) : ok(a.result))); child.stdin.write(`${JSON.stringify({ do: what, ...more })}\n`) })
  await begun
  await core('ask', { method: 'sessions.list' })
  started.push(performance.now() - from)
  for (let n = 0; n < Number(chats); n++) await core('ask', { method: 'sessions.create', input: JSON.stringify({ kind: 'chat' }) })
  let bridge = ''
  const server = createServer((q, r) => {
    if (q.url === '/bridge.js') return void r.writeHead(200, { 'content-type': 'text/javascript' }).end(bridge)
    const at = q.url === '/' ? 'index.html' : q.url!.slice(1).split('?')[0]!, f = join(WWW, at)
    if (at.includes('..') || !existsSync(f)) return void r.writeHead(404).end()
    r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(at === 'index.html' ? readFileSync(f, 'utf8').replace('<head>', '<head><script src="/bridge.js"></script>') : readFileSync(f))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`, door = await core('window', { origin })
  bridge = `window.bridge={look:()=>{},service:async()=>(${JSON.stringify(door)}),pick:async()=>null,saveAs:async()=>null,openFile:async()=>'',loading(){},name:{sign(){},called(){},onAway(){},onStop(){}},onServiceRestart(){}}`
  const e = await eyes(origin, 1440, 900, false, [], false)
  await e.until(`window.walk && !document.querySelector('.loading') && document.querySelector(${JSON.stringify(chats === '0' ? '.shell, .first' : '.shell')})`, 'the window')
  shown.push(await e.run<number>('performance.now()'))
  await e.close(); server.closeAllConnections(); server.close()
  child.stdin.end(); await new Promise((r) => { child.on('exit', r); setTimeout(() => { child.kill(); r(0) }, 5_000).unref() })
}
// With chats the service's start includes making them up, so it says nothing.
console.log(`${chats} chats more: ${chats === '0' ? `service (from source) to first list ${middle(started)} ms, ` : ''}page to first chat ${middle(shown)} ms (all: ${shown.map(Math.round).join(' ')})`)
