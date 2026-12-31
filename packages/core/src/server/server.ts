import { createServer, type IncomingMessage } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { WebSocketServer, type WebSocket } from 'ws'
import type { Api, Method } from '@app/shared'
import type { Service } from '../service.ts'
import { schemas } from './schemas.ts'
import { talk, TALKING } from './talk.ts'
import { PROTOCOL } from './protocol.ts'

export { PROTOCOL }

/**
 * The door between the service and its windows. It listens on this computer only and asks for a key that changes at every start.
 * The key comes in the WebSocket protocol list, because a browser can't send other headers and an address would end up in logs.
 * Web pages are refused by their origin, so a site open in a browser can't talk to the app even if it finds the port.
 */
export async function serve(service: Service, options: { key?: string; port?: number; origins?: (string | RegExp)[] } = {}): Promise<{ port: number; key: string; close(): Promise<void> }> {
  const key = options.key ?? randomBytes(32).toString('hex')
  const origins = options.origins ?? []
  const http = createServer((_, res) => { res.writeHead(404); res.end() })
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 2 ** 20, handleProtocols: (all) => (all.has(PROTOCOL) ? PROTOCOL : false) })

  http.on('upgrade', (req, socket, head) => {
    if (!hostOk(req) || !originOk(req.headers.origin, origins) || !keyOk(req, key)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws))
  })
  wss.on('connection', (ws: WebSocket) => {
    // The voice speaks only to the window that talks, or that waits for the name. After a cut it is known again by the next piece of sound.
    const talks = new Set<string>(), waits = new Set<string>()
    const leave = (): void => { service.live.want(ws, []); void service.here.want(ws, null) }
    talk(ws, {
      schemas,
      run: (method, input) => {
        if (method === 'live.want') return service.handlers[method](input as Api['live.want']['in'], ws)
        if (method === 'work.watch') return service.handlers[method](input as Api['work.watch']['in'], ws)
        if (TALKING.test(method)) talks.add((input as { id: string }).id)
        if (method === 'talk.wait') { const { id } = input as { id: string }; talks.add(id); waits.add(id) }
        return (service.handlers[method as Exclude<Method, 'live.want' | 'work.watch'>] as (v: unknown) => unknown)(input)
      },
      listen: (send) => service.onPush((topic, data) => {
        if (topic === 'live' && !service.live.wants(ws)) return
        if (topic === 'work.here' && !service.here.wants(ws, (data as { sessionId: string }).sessionId)) return
        if (topic.startsWith('talk.') && !talks.has((data as { id: string }).id)) return
        send(topic, data)
      }, true),
    })
    ws.on('close', leave)
    ws.on('error', leave)
    // Nobody waits for the name without a window that shows it.
    ws.on('close', () => { for (const id of waits) void service.talk.wake.stop({ id }) })
  })

  await new Promise<void>((resolve, reject) => { http.once('error', reject); http.listen(options.port ?? 0, '127.0.0.1', resolve) })
  return {
    port: (http.address() as { port: number }).port, key,
    close: () => new Promise((resolve) => { for (const c of wss.clients) c.terminate(); wss.close(); http.close(() => resolve()) }),
  }
}

function hostOk(req: IncomingMessage): boolean {
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')
}
function originOk(origin: string | undefined, allowed: (string | RegExp)[]): boolean {
  if (origin === undefined || origin === 'file://') return true
  return allowed.some((a) => (typeof a === 'string' ? a === origin : a.test(origin)))
}
function keyOk(req: IncomingMessage, key: string): boolean {
  const given = String(req.headers['sec-websocket-protocol'] ?? '').split(',').map((s) => s.trim()).find((s) => s.startsWith('key.'))?.slice(4) ?? ''
  const a = Buffer.from(given), b = Buffer.from(key)
  return a.length === b.length && timingSafeEqual(a, b)
}
