import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppEvent } from '@app/shared'
import { Connect, ServiceDesk } from '../../src/connect/connect.ts'
import { openSafe } from '../../src/connector/keys.ts'
import { straight, type Fetch } from '../../src/web/gate.ts'

export interface Asked { method: string; path: string; query: URLSearchParams; headers: IncomingMessage['headers']; body: string }
export interface Answer { status?: number; body?: unknown; /** Never answered. */ silent?: true }
export interface Rig {
  asked: Asked[]; kept: Record<string, unknown>; server: string
  answer: (a: Asked) => Answer
  all: Connect
  desk: (id: string) => ServiceDesk
  close: () => Promise<void>
}
/** A small server in place of a service, and the app's own door to it. `instead`: fixed addresses that lead to the server, too. */
export async function rig(instead: string[] = []): Promise<Rig> {
  const folder = mkdtempSync(join(tmpdir(), 'rig-'))
  const http = createServer((req, res) => {
    const parts: Buffer[] = []
    req.on('data', (d: Buffer) => parts.push(d)).on('end', () => {
      const at = new URL(req.url!, 'http://x'), a = { method: req.method!, path: at.pathname, query: at.searchParams, headers: req.headers, body: Buffer.concat(parts).toString('utf8') }
      r.asked.push(a)
      const said = r.answer(a)
      if (!said.silent) res.writeHead(said.status ?? 200).end(typeof said.body === 'string' ? said.body : JSON.stringify(said.body ?? {}))
    })
  })
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok))
  const server = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
  const fetch: Fetch = (url, o) => straight(instead.reduce((u, from) => u.replace(from, server), url), o)
  const r: Rig = {
    asked: [], kept: {}, server, answer: () => ({}), all: null as never,
    desk: (id) => { const events: AppEvent[] = []; return new ServiceDesk(r.all, 's1', r.all.chosen([id]), { events: () => events, joined: () => {} }) },
    close: async () => { await r.all.close(); http.closeAllConnections(); http.close(); rmSync(folder, { recursive: true, force: true }) },
  }
  r.all = new Connect({ read: () => r.kept, write: (k) => { r.kept = structuredClone(k) }, safe: () => openSafe(folder), fetch, guarded: fetch })
  return r
}
