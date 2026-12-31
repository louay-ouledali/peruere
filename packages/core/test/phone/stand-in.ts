import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { request } from 'node:https'
import { expect } from 'vitest'
import { WebSocket } from 'ws'
import type { ServerFrame } from '@app/shared'
import { LINE, PAIR, REQUEST } from '../../src/phone/proof.ts'
import { PROTOCOL } from '../../src/server/protocol.ts'
import type { Service } from '../../src/service.ts'

export const makePair = (curve = 'prime256v1'): { secret: KeyObject; open: string } => { const k = generateKeyPairSync('ec', { namedCurve: curve }); return { secret: k.privateKey, open: k.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') } }
export const by = (secret: KeyObject, text: string): string => sign('sha256', Buffer.from(text), secret).toString('base64')

export interface Reply { status: number; headers: Record<string, unknown>; text: string }
export interface Phone { id: string; phone: KeyObject; owner: KeyObject; pin: string }
export interface Line { ws: WebSocket; news: { topic: string; data: unknown }[]; ask(method: string, params?: unknown, proof?: unknown): Promise<any>; owner(method: string, params?: unknown): Promise<any> }
/** A phone made of nothing but the protocol: what the app does, and what an attacker could try. */
export function standIn(service: () => Service, sockets: () => WebSocket[]) {
  const at = (): URL => new URL(service().phones.status().link!)
  const call = (path: string, o: { method?: string; headers?: Record<string, string>; body?: unknown; from?: string } = {}): Promise<Reply> => new Promise((ok, no) => {
    const u = at(), q = request({ host: u.hostname, port: u.port, path, method: o.method ?? (o.body === undefined ? 'GET' : 'POST'), headers: { ...(o.body === undefined ? {} : { 'content-type': 'application/json' }), ...o.headers }, localAddress: o.from, agent: false, rejectUnauthorized: false }, (r) => { let text = ''; r.on('data', (d) => { text += String(d) }).on('end', () => ok({ status: r.statusCode!, headers: r.headers, text })) })
    q.on('error', no); q.end(o.body === undefined ? undefined : typeof o.body === 'string' ? o.body : JSON.stringify(o.body))
  })
  /** What a phone says when it brings a code. */
  const knock = (code: string, name = 'My phone', phone = makePair(), owner = makePair()): { code: string; name: string; keys: { phone: string; owner: string; byPhone: string; byOwner: string } } => {
    const text = PAIR(service().phones.status().pin!, code.replace('-', ''), { phone: phone.open, owner: owner.open })
    return { code, name, keys: { phone: phone.open, owner: owner.open, byPhone: by(phone.secret, text), byOwner: by(owner.secret, text) } }
  }
  const pair = async (name = 'My phone'): Promise<Phone> => {
    service().phones.pair()
    const phone = makePair(), owner = makePair(), { pin, pairing } = service().phones.status(), r = await call('/pair', { body: knock(pairing!.code, name, phone, owner) })
    expect(r.text).toContain('token')
    const { token, number } = JSON.parse(r.text) as { token: string; number: string }, a = service().phones.status().asking!
    expect(a).toMatchObject({ name, number }); expect((await call('/pair/wait', { body: { token } })).text).toBe('{"state":"waiting"}')
    service().phones.admit(a.id, true)
    const got = await call('/pair/wait', { body: { token } }), said = JSON.parse(got.text) as { state: string; phone: string }
    expect(said.state).toBe('in'); expect(got.headers['set-cookie']).toBeUndefined()
    return { id: said.phone, phone: phone.secret, owner: owner.secret, pin: pin! }
  }
  const line = (p: Phone, o: { id?: string; sign?: (number: string) => string; headers?: Record<string, string>; path?: string } = {}): Promise<Line> => new Promise((ok, no) => {
    const ws = new WebSocket(`wss://${at().host}${o.path ?? '/app'}`, [PROTOCOL], { rejectUnauthorized: false, headers: o.headers })
    sockets().push(ws)
    const open = new Map<number, (f: ServerFrame) => void>(), news: Line['news'] = []; let n = 0
    const ask = (method: string, params?: unknown, proof?: unknown): Promise<any> => new Promise((yes, bad) => { const id = ++n; open.set(id, (f) => { if ('ok' in f && f.ok) yes(f.result); else bad(Object.assign(new Error('error' in f ? f.error : ''), { needs: 'needs' in f ? f.needs : undefined })) }); ws.send(JSON.stringify({ id, method, params, proof })) })
    const owner = async (method: string, params: unknown = null): Promise<any> => { const { number } = await ask('pocket.number') as { number: string }, text = JSON.stringify(params); return ask(method, undefined, { number, text, by: by(p.owner, REQUEST(p.pin, number, method, text)) }) }
    ws.on('error', no); ws.on('close', (c) => no(new Error(`closed ${c}`)))
    ws.on('message', (raw) => {
      const f = JSON.parse(String(raw)) as ServerFrame & { number?: string; welcome?: string }
      if (f.number) ws.send(JSON.stringify({ phone: o.id ?? p.id, by: (o.sign ?? ((x) => by(p.phone, LINE(p.pin, x))))(f.number) }))
      else if (f.welcome) ok({ ws, news, ask, owner })
      else if ('topic' in f) news.push(f); else open.get(f.id)?.(f)
    })
  })
  return { at, call, knock, pair, line }
}
