import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

type Body = Record<string, any>
export interface Said { status?: number; headers?: Record<string, string>; json?: unknown; /** Server-sent events. */ sse?: unknown[]; /** One JSON per line. */ lines?: unknown[]; /** Breaks the connection after the last piece. */ cut?: boolean; /** Never ends by itself. */ hang?: boolean }
export type Route = (body: Body, n: number) => Said

/** Stands in for a provider. The answers in the tests are written after the official documentation. */
export async function fakeProvider(routes: Record<string, Route>) {
  const asked: { path: string; headers: IncomingMessage['headers']; body: Body }[] = []
  const server = createServer((q: IncomingMessage, r: ServerResponse) => {
    let text = ''
    q.on('data', (b: Buffer) => { text += b }).on('end', () => {
      const path = q.url!.split('?')[0]!, body = text ? JSON.parse(text) as Body : {}
      asked.push({ path, headers: q.headers, body })
      const route = routes[path]
      if (!route) { r.writeHead(404, { 'content-type': 'text/html' }).end('<html>Not found</html>'); return }
      const a = route(body, asked.filter((x) => x.path === path).length)
      r.writeHead(a.status ?? 200, { 'content-type': a.sse ? 'text/event-stream' : 'application/json', ...a.headers })
      if (a.json !== undefined) { r.end(JSON.stringify(a.json)); return }
      const all = (a.sse ? a.sse.map((e) => (typeof e === 'string' ? `${e}\n\n` : `event: x\ndata: ${JSON.stringify(e)}\n\n`)) : (a.lines ?? []).map((e) => `${JSON.stringify(e)}\n`)).join('')
      // In odd pieces, the way a network delivers it.
      const bytes = Buffer.from(all)
      for (let i = 0; i < bytes.length; i += 37) r.write(bytes.subarray(i, i + 37))
      if (a.cut) setTimeout(() => r.destroy(), 20)
      else if (!a.hang) r.end()
    })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  return {
    asked, routes, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    chats: (path: string) => asked.filter((a) => a.path === path).map((a) => a.body),
    close: () => new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections() }),
  }
}
