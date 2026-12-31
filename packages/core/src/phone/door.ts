import { randomBytes } from 'node:crypto'
import { createServer } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'
import { z } from 'zod'
import { PROTOCOL } from '../server/protocol.ts'
import { talk, type Talk } from '../server/talk.ts'
import { message } from '../util/text.ts'
import { near, type Home } from './home.ts'
import { plain } from './pairing.ts'
import { holds, LINE, PAIR, pinOf, PUBLIC, SIGNED, type AppKeys } from './proof.ts'

interface DoorOptions {
  home: Home
  port: number
  key: string
  certificate: string
  knock: (code: string, name: string, keys: AppKeys) => { token: string; number: string }
  /** The id of the phone, once the user said yes. */
  collect: (token: string) => 'waiting' | 'no' | { phone: string }
  /** A phone shows which one it is by signing a number from here. */
  known: (id: string) => { phone: { id: string; name: string }; key: string } | null
  /** What this phone may do and hear on its line. */
  line: (phone: { id: string; name: string }) => Talk
  onHere: (id: string, here: boolean) => void
}
export interface OpenDoor { port: number; here(id: string): boolean; cut(id: string): void; close(): Promise<void> }

const LINES = 60, LINES_EACH = 4, BODY = 4_096
const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff' }
const knocking = z.strictObject({
  code: z.string().min(1).max(40), name: z.string().trim().min(1).max(60).regex(/^[^\p{Cc}\p{Cf}]*$/u),
  /** Its two public keys, and that it holds both. */
  keys: z.strictObject({ phone: PUBLIC, owner: PUBLIC, byPhone: SIGNED, byOwner: SIGNED }),
})
const arriving = z.strictObject({ phone: z.string().min(1).max(100), by: SIGNED })
const collecting = z.strictObject({ token: z.string().length(64) })

/**
 * The door for phones. It opens on one address in the home network, talks only encrypted, and only to machines of the same network.
 * It has no pages. It takes a pairing code, and lines from phones that show their key. Nothing else.
 */
export async function openDoor(o: DoorOptions): Promise<OpenDoor> {
  const lines = new Map<string, Set<WebSocket>>()
  let port = o.port
  const host = (): string => `${o.home.address}:${port}`
  /** A foreign name for this address would let a web page elsewhere talk to it. */
  const hostOk = (q: IncomingMessage): boolean => q.headers.host === host()
  /** A browser always says which page a request comes from. The app has no page, so it says nothing. */
  const noPage = (q: IncomingMessage): boolean => q.headers.origin === undefined && q.headers.cookie === undefined
  const pin = pinOf(o.certificate)
  const json = (r: ServerResponse, status: number, body: unknown, more: Record<string, string> = {}): void => void r.writeHead(status, { ...HEADERS, ...more }).end(JSON.stringify(body))

  const body = async <T>(q: IncomingMessage, schema: z.ZodType<T>): Promise<T> => {
    let text = ''
    for await (const piece of q) { text += String(piece); if (text.length > BODY) throw new Error('This request is too long.') }
    const r = schema.safeParse(JSON.parse(text))
    if (!r.success) throw new Error('This request is not valid.')
    return r.data
  }
  const post = async (q: IncomingMessage, r: ServerResponse, at: string): Promise<void> => {
    // The type makes a browser ask first when a page tries this.
    if (!noPage(q) || q.headers['content-type'] !== 'application/json') return json(r, 403, { error: 'Not allowed.' })
    try {
      if (at === '/pair') {
        const { code, name, keys } = await body(q, knocking)
        if (keys.phone === keys.owner || !holds(keys.phone, PAIR(pin, plain(code), keys), keys.byPhone) || !holds(keys.owner, PAIR(pin, plain(code), keys), keys.byOwner)) throw new Error('This phone could not show that these are its keys.')
        return json(r, 200, o.knock(code, name, { phone: keys.phone, owner: keys.owner }))
      }
      if (at === '/pair/wait') {
        const got = o.collect((await body(q, collecting)).token)
        return typeof got === 'string' ? json(r, 200, { state: got }) : json(r, 200, { state: 'in', phone: got.phone })
      }
      json(r, 404, { error: 'Not here.' })
    } catch (e) { json(r, 400, { error: e instanceof SyntaxError ? 'This request is not valid.' : message(e) }, { connection: 'close' }) }
  }

  const server = createServer({ key: o.key, cert: o.certificate, minVersion: 'TLSv1.3', maxHeaderSize: 8_192, handshakeTimeout: 10_000, headersTimeout: 10_000, requestTimeout: 15_000, keepAliveTimeout: 20_000 }, (q, r) => {
    const at = (q.url ?? '/').split('?')[0]!
    if (!hostOk(q)) return void r.writeHead(403, HEADERS).end()
    if (q.method === 'POST') return void post(q, r, at)
    r.writeHead(404, HEADERS).end()
  })
  server.maxConnections = LINES
  /** Every line, also one that never said a word. The server knows only those that finished the handshake, and would wait for the others when it closes. */
  const open = new Set<Socket>()
  server.on('connection', (s: Socket) => { s.on('error', () => {}); if (!near(o.home, s.remoteAddress)) return void s.destroy(); open.add(s); s.on('close', () => open.delete(s)) })
  server.on('tlsClientError', (_, s) => s.destroy())

  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1_024, handleProtocols: (all) => (all.has(PROTOCOL) ? PROTOCOL : false) })
  server.on('upgrade', (q, socket, head) => {
    if (!hostOk(q) || q.url !== '/app' || !noPage(q)) return void socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    wss.handleUpgrade(q, socket, head, (ws) => {
      ws.on('error', () => {})
      // A number goes out, and only a phone that signs it gets a line.
      const number = randomBytes(24).toString('base64url'), late = setTimeout(() => ws.terminate(), 10_000)
      ws.once('close', () => clearTimeout(late))
      ws.once('message', (raw) => {
        clearTimeout(late)
        let said: z.infer<typeof arriving> | undefined
        try { said = arriving.parse(JSON.parse(String(raw))) } catch { /* Not our app. */ }
        const who = said ? o.known(said.phone) : null
        if (!who || !holds(who.key, LINE(pin, number), said!.by)) return ws.close(4_003, 'unknown')
        carry(ws, who.phone)
        ws.send(JSON.stringify({ welcome: who.phone.name }))
      })
      ws.send(JSON.stringify({ number }))
    })
  })
  const carry = (ws: WebSocket, phone: { id: string; name: string }): void => {
      const mine = lines.get(phone.id) ?? new Set<WebSocket>()
      lines.set(phone.id, mine)
      if (mine.size >= LINES_EACH) mine.values().next().value!.terminate()
      mine.add(ws)
      // A phone that leaves the house says nothing. Without an answer to a ping its line is closed.
      let there = true
      const ping = setInterval(() => { if (!there) return ws.terminate(); there = false; ws.ping() }, 30_000)
      ws.on('pong', () => { there = true })
      ws.on('close', () => { clearInterval(ping); mine.delete(ws); if (!mine.size) { if (lines.get(phone.id) === mine) lines.delete(phone.id); o.onHere(phone.id, false) } })
      talk(ws, { behind: 16 * 2 ** 20, ...o.line(phone) })
      o.onHere(phone.id, true)
  }

  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(o.port, o.home.address, () => { server.off('error', no); ok() }) })
  server.on('error', (e) => console.error('phone door:', message(e)))
  port = (server.address() as { port: number }).port
  const cut = (id: string): void => { for (const ws of lines.get(id) ?? []) ws.terminate() }
  return {
    port, cut, here: (id) => !!lines.get(id)?.size,
    close: () => new Promise((done) => { for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(() => done()); server.closeAllConnections(); for (const s of open) s.destroy() }),
  }
}
