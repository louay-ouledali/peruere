import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

type Tool = { name: string; description?: string; inputSchema: object }
/** A small server that speaks the protocol, on this computer. `keys`: who may come in. `page`: it lets people sign in by itself. */
export interface Stand { address: string; asked: { method: string; path: string; auth?: string; body: any }[]; tools: Tool[]; keys: string[] | null; page: boolean; answer: (name: string, input: any) => object | { status: number; to?: string; body?: string }; close(): Promise<void> }
export const ISSUES: Tool[] = [
  { name: 'find_issues', description: 'Finds issues.\n  Newest first.', inputSchema: { type: 'object', properties: { query: { type: 'string' }, state: { enum: ['open', 'closed'] }, count: { type: 'integer' } }, required: ['query'] } },
  { name: 'close_issue', description: 'Closes an issue.', inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } },
]
export async function stand(o: Partial<Pick<Stand, 'tools' | 'keys' | 'page' | 'answer'>> = {}): Promise<Stand> {
  const s: Stand = { address: '', asked: [], tools: ISSUES, keys: null, page: false, answer: () => ({ content: [{ type: 'text', text: 'Fine' }] }), ...o, close: () => new Promise((ok) => { door.close(() => ok()); door.closeAllConnections() }) }
  const json = (res: ServerResponse, status: number, body: object, head: Record<string, string> = {}): void => { res.writeHead(status, { 'content-type': 'application/json', ...head }).end(JSON.stringify(body)) }
  const on = (req: IncomingMessage, res: ServerResponse, text: string): void => {
    const root = s.address.slice(0, -4), path = new URL(req.url!, root).pathname, auth = req.headers.authorization, body = text.startsWith('{') ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text)); s.asked.push({ method: req.method!, path, body, ...(auth ? { auth } : {}) })
    if (s.page && path === '/.well-known/oauth-protected-resource/mcp') return json(res, 200, { resource: s.address, authorization_servers: [root], scopes_supported: ['issues'] })
    if (s.page && path === '/.well-known/oauth-authorization-server') return json(res, 200, { issuer: root, authorization_endpoint: `${root}/yes`, token_endpoint: `${root}/token`, registration_endpoint: `${root}/register`, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'] })
    if (s.page && path === '/register') return json(res, 201, { client_id: 'client-for-tests' })
    if (s.page && path === '/token') return json(res, 200, { access_token: s.keys![0], refresh_token: 'made-up-refresh', token_type: 'Bearer', expires_in: 3_600 })
    if (path !== '/mcp') return json(res, 404, {})
    if (s.keys && !s.keys.some((k) => auth === `Bearer ${k}`)) return json(res, 401, {}, { 'www-authenticate': 'Bearer' })
    if (req.method !== 'POST') return json(res, 405, {})
    const say = (result: object): void => json(res, 200, { jsonrpc: '2.0', id: body.id, result })
    if (body.id === undefined) { res.writeHead(202).end(); return }
    if (body.method === 'initialize') return say({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'Stand-in', version: '1' } })
    if (body.method === 'tools/list') return say({ tools: s.tools })
    if (body.method !== 'tools/call') return json(res, 200, { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'Method not found' } })
    const a = s.answer(body.params.name, body.params.arguments) as { status?: number; to?: string; body?: string }
    if (a.status) { res.writeHead(a.status, { 'content-type': 'application/json', ...(a.to ? { location: a.to } : {}) }).end(a.body ?? '{}'); return }
    say(a)
  }
  const door = createServer((req, res) => { let text = ''; req.on('data', (d) => { text += d }).on('end', () => on(req, res, text)) })
  await new Promise<void>((ok) => door.listen(0, '127.0.0.1', ok)); s.address = `http://127.0.0.1:${(door.address() as AddressInfo).port}/mcp`
  return s
}
