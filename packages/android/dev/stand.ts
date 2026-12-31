/**
 * A stand-in for the Kotlin side, to look at the screens in a browser: same answers as Bridge.kt, keys in memory, a real core behind it.
 * It hands out the built screens on 127.0.0.1 with the same rule for the page as the app has. `node packages/android/dev/stand.ts` prints the address.
 */
import { spawn } from 'node:child_process'
import { generateKeyPairSync, randomUUID, sign, X509Certificate, type KeyObject } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { request } from 'node:https'
import { extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import type { TLSSocket } from 'node:tls'
import { WebSocket, WebSocketServer } from 'ws'
import { LINE, PAIR, pinOf, REQUEST } from '../../core/src/phone/proof.ts'
import { PROTOCOL } from '../../core/src/server/protocol.ts'

type Any = Record<string, any>
export interface Stand { url: string; core: (what: string, more?: Any) => Promise<any>; fingers: string[]; sent: Any[]; drop: (off: boolean) => void; say: (what: string, more?: Any) => void; box: (name: string, type: string, data: Buffer) => Any; set: { finger: boolean; offline?: boolean; file?: { name: string; data: string } }; close: () => Promise<void> }
// `LOOK_WWW`: another build of the phone's page.
const WWW = process.env['LOOK_WWW'] ?? join(import.meta.dirname, '../web/out/www'), TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
const CSP = /"Content-Security-Policy" to "([^"]+)"/.exec(readFileSync(join(import.meta.dirname, '../app/src/main/kotlin/app/pocket/Pages.kt'), 'utf8'))![1]!
/** The phone's page has no storage of its own (`domStorageEnabled` is off), so here it has none either. */
const SHIM = 'Object.defineProperty(window,"localStorage",{configurable:true,value:null});const w=new WebSocket(`ws://${location.host}/native`),q=[];window.phone={onmessage:null,postMessage(t){w.readyState===1?w.send(t):q.push(t)}};w.onopen=()=>{for(const t of q)w.send(t)};w.onmessage=(e)=>window.phone.onmessage?.({data:e.data})'

export async function stand(o: { paired?: boolean; seed?: boolean; port?: number } = {}): Promise<Stand> {
  const child = spawn(process.execPath, [join(import.meta.dirname, 'core.ts'), ...(o.seed === false ? [] : ['seed'])], { stdio: ['pipe', 'pipe', 'inherit'] }), answers: ((l: Any) => void)[] = []
  const first = new Promise<Any>((ok) => answers.push(ok))
  createInterface({ input: child.stdout }).on('line', (l) => { if (l.startsWith('{')) answers.shift()?.(JSON.parse(l) as Any) })
  const core = (what: string, more: Any = {}): Promise<any> => new Promise((ok, no) => { answers.push((a) => (a.error ? no(new Error(a.error as string)) : ok(a.result))); child.stdin.write(`${JSON.stringify({ do: what, ...more })}\n`) })
  await first

  let me: { door: Any; phone: string } | null = null, keys = newKeys(), line: WebSocket | null = null, state = 'off', page: WebSocket | null = null, wants = 0
  let ring = false, lock = 5; const vault = new Map<string, string>(), boxes = new Map<string, { b: Any; data: Buffer }>(), yes = new Map<string, Any>(), fingers: string[] = [], sent: Any[] = [], set: { finger: boolean; /** No way to the computer for now. */ offline?: boolean; /** What the phone picks next, in place of the usual notes. */ file?: { name: string; data: string } } = { finger: true }, outs = new Map<string, Any>()
  const say = (what: string, more: Any = {}): void => page?.send(JSON.stringify({ ...more, say: what }))
  const to = (s: string): void => { if (state !== s) { state = s; say('state', { state: s }) } }
  const box = (name: string, type: string, data: Buffer): Any => { const b = { id: randomUUID(), name, type, bytes: data.length, at: Date.now() }; boxes.set(b.id, { b, data }); return b }
  const post = (door: Any, path: string, body: unknown): Promise<Any> => new Promise((ok, no) => {
    const q = request({ host: door.host, port: door.port, path, method: 'POST', agent: false, rejectUnauthorized: false, headers: { 'content-type': 'application/json' } }, (r) => { let t = ''; r.on('data', (d) => { t += String(d) }); r.on('end', () => { const a = JSON.parse(t) as Any; if (r.statusCode === 200) ok(a); else no(new Error(a.error as string)) }) })
    q.on('error', no); q.end(JSON.stringify(body))
  })
  const connect = (): void => {
    line?.terminate(); const mine = ++wants
    if (!me) return
    to('trying')
    if (set.offline) return
    const { door, phone } = me, ws = new WebSocket(`wss://${door.host}:${door.port}/app`, [PROTOCOL], { rejectUnauthorized: false })
    line = ws
    ws.on('upgrade', (r) => { if (pinOf(new X509Certificate((r.socket as TLSSocket).getPeerCertificate().raw).toString()) !== door.pin) ws.terminate() })
    ws.on('error', () => {}); ws.on('close', (c) => { if (mine !== wants) return; if (c === 4_003) { forget(); to('gone') } else { to('trying'); setTimeout(() => { if (mine === wants) connect() }, 400) } })
    ws.on('message', (raw) => { if (mine !== wants) return; const t = String(raw); if (state === 'open') return say('frame', { text: t }); const f = JSON.parse(t) as Any; if (f.welcome) to('open'); else ws.send(JSON.stringify({ phone, by: by(keys.phone.secret, LINE(door.pin, f.number)) })) })
  }
  const forget = (): void => { me = null; wants++; line?.terminate(); vault.clear(); boxes.clear(); keys = newKeys() }
  const pair = async (door: Any, name: string): Promise<boolean> => {
    keys = newKeys()
    const code = String(door.code).replace('-', ''), k = { phone: keys.phone.open, owner: keys.owner.open }, text = PAIR(door.pin, code, k)
    const { token, number } = await post(door, '/pair', { code, name, keys: { ...k, byPhone: by(keys.phone.secret, text), byOwner: by(keys.owner.secret, text) } })
    say('number', { number })
    for (;;) { const s = await post(door, '/pair/wait', { token }); if (s.state === 'in') { me = { door, phone: s.phone }; return true } if (s.state === 'no') return false; await new Promise((r) => setTimeout(r, 200)) }
  }
  const does: Record<string, (q: Any) => unknown> = {
    hello: () => { setTimeout(connect); return { paired: !!me, computer: me?.door.host, state, ring, lock, device: 'Pixel 9', version: '0.1.0' } },
    send: (q) => { sent.push(JSON.parse(q.text)); if (state === 'open') line!.send(q.text) }, renew: () => connect(), back: () => {}, language: () => {},
    owner: (q) => { fingers.push(`${q.method} ${q.text}`); if (!set.finger) throw new Error('Not confirmed, so nothing was done.'); const id = randomUUID(); yes.set(id, q); return id },
    sign: (q) => { const y = yes.get(q.yes)!; yes.delete(q.yes); return by(keys.owner.secret, REQUEST(me!.door.pin, q.number, y.method, y.text)) },
    keep: (q) => { if (q.value === null) vault.delete(q.name); else vault.set(q.name, q.value) }, kept: (q) => vault.get(q.name) ?? null,
    pick: (q) => [q.what === 'files' ? box(set.file?.name ?? 'Notes.txt', 'text/plain', Buffer.from(set.file?.data ?? 'One line of notes.\n')) : box('Photo.png', 'image/png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGO4IyICRAwQCgAhvgPx7a7GywAAAABJRU5ErkJggg==', 'base64'))],
    unbox: (q) => { boxes.delete(q.file) }, sweep: () => {}, near: () => true, forget, browse: () => {}, system: () => {}, awake: () => {},
    out: (q) => { const id = randomUUID(); outs.set(id, { ...q, data: [] }); return id }, piece: (q) => { outs.get(q.out)!.data.push(Buffer.from(q.data, 'base64')) }, hand: (q) => { const f = outs.get(q.out)!; sent.push({ hand: q.to, name: f.name, bytes: Buffer.concat(f.data).length, said: f.bytes }); return true },
    scan: async () => { const d = await core('pair'); return me ? { moved: true } : d }, pair: (q) => pair(q, q.name), ring: (q) => (ring = q.on), lock: (q) => (lock = q.minutes),
  }
  const server = createServer((q, r) => {
    const at = q.url!.split('?')[0]!, file = at === '/' ? 'index.html' : at.slice(1), head = { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' }
    if (at === '/shim.js') return void r.writeHead(200, { ...head, 'content-type': 'text/javascript' }).end(SHIM)
    if (at.startsWith('/box/')) { const b = boxes.get(at.slice(5)); return void r.writeHead(b ? 200 : 404, { ...head, 'content-type': 'application/octet-stream' }).end(b?.data) }
    if (!/^(assets\/)?[\w-]+(\.[\w-]+)+$/.test(file) || !existsSync(join(WWW, file))) return void r.writeHead(404, head).end()
    const data = readFileSync(join(WWW, file))
    r.writeHead(200, { ...head, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(file === 'index.html' ? data.toString().replace('<head>', '<head><script src="/shim.js"></script>') : data)
  })
  new WebSocketServer({ server, path: '/native' }).on('connection', (ws) => {
    page = ws
    ws.on('message', async (raw) => { const q = JSON.parse(String(raw)) as Any; try { const result = await does[q.do as string]!(q); if (q.id) ws.send(JSON.stringify({ id: q.id, ok: true, result: result ?? null })) } catch (e) { ws.send(JSON.stringify({ id: q.id, ok: false, error: (e as Error).message })) } })
  })
  if (o.paired !== false) { const door = await core('pair'), p = pair(door, 'Test phone'); while (!(await core('asking'))) await new Promise((r) => setTimeout(r, 30)); await core('admit'); await p }
  await new Promise<void>((ok) => server.listen(o.port ?? 0, '127.0.0.1', ok))
  /** The way to the computer is cut, or there again. */
  const drop = (off: boolean): void => { set.offline = off; if (off) line?.terminate(); else connect() }
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}/`, core, fingers, sent, say, box, set, drop, close: async () => { wants++; line?.terminate(); page?.terminate(); server.close(); server.closeAllConnections(); child.stdin.end(); await new Promise((r) => { child.on('exit', r); setTimeout(() => { child.kill(); r(0) }, 8_000).unref() }) } }
}
const newKeys = (): Record<'phone' | 'owner', { secret: KeyObject; open: string }> => { const one = (): { secret: KeyObject; open: string } => { const k = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }); return { secret: k.privateKey, open: k.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') } }; return { phone: one(), owner: one() } }
const by = (secret: KeyObject, text: string): string => sign('sha256', Buffer.from(text), secret).toString('base64')
if (process.argv[1] === import.meta.filename) console.log((await stand({ paired: process.argv[2] !== 'new' })).url)
