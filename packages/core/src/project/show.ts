import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { KEPT_LIMITS } from '@app/shared'

const KEPT_MS = 3_600_000, MOST = 20, MOST_KEPT = 100
/** Scripts run, but the page has no origin of its own, may load and send nothing, and can open no window. `own` is the one address it may write what it remembers to. */
const rules = (own: string): string => ['sandbox allow-scripts allow-forms allow-modals allow-pointer-lock', 'default-src \'none\'', 'script-src \'unsafe-inline\' \'unsafe-eval\' blob:', 'style-src \'unsafe-inline\'', 'img-src data: blob:', 'media-src data: blob:', 'font-src data:', 'worker-src blob:', `connect-src ${own || '\'none\''}`, 'frame-src \'none\'', 'form-action \'none\'', 'base-uri \'none\'', 'frame-ancestors \'none\''].join('; ')
interface Page { body: string; until: number; keep?: (all: Record<string, string>) => void }

/** A page without an origin has no localStorage, and many small programs use it. This one lies in front of it. What it holds goes to the app, a moment after the last change. */
function remembering(memory: Record<string, string>, own: string): string {
  const safe = (x: unknown): string => JSON.stringify(x).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  return `<script>(()=>{const m=new Map(Object.entries(${safe(memory)}));let t=0;const send=()=>{t=0;const b=JSON.stringify(Object.fromEntries(m));fetch(${safe(own)},{method:'POST',mode:'no-cors',keepalive:b.length<20000,body:b}).catch(()=>{})},later=()=>{clearTimeout(t);t=setTimeout(send,300)};addEventListener('pagehide',()=>{if(t){clearTimeout(t);send()}});`
    + 'const s={getItem:k=>m.has(String(k))?m.get(String(k)):null,setItem:(k,v)=>{k=String(k);v=String(v);let n=k.length+v.length;for(const[a,b]of m)if(a!==k)n+=a.length+b.length;if(n>' + String(KEPT_LIMITS.memory / 2) + ')throw new DOMException("There is no more room.","QuotaExceededError");m.set(k,v);later()},removeItem:k=>{m.delete(String(k));later()},clear:()=>{m.clear();later()},key:i=>[...m.keys()][i]??null,get length(){return m.size}};'
    + 'const p=new Proxy(s,{get:(o,k)=>k in o?o[k]:typeof k===\'string\'&&m.has(k)?m.get(k):undefined,set:(o,k,v)=>{s.setItem(k,v);return true},deleteProperty:(o,k)=>{s.removeItem(k);return true},ownKeys:()=>[...m.keys()],getOwnPropertyDescriptor:(o,k)=>m.has(k)?{value:m.get(k),enumerable:true,configurable:true,writable:true}:undefined,has:(o,k)=>k in s||m.has(k)});'
    + 'for(const n of [\'localStorage\',\'sessionStorage\'])Object.defineProperty(window,n,{value:p,configurable:true});'
    + 'const r=v=>{if(v===null)return null;try{return JSON.parse(v)}catch{return v}};window.app={save:async(n,v)=>{s.setItem(n,JSON.stringify(v===undefined?null:v))},load:async n=>r(s.getItem(n)),all:async()=>Object.fromEntries([...m].map(([k,v])=>[k,r(v)]))}})()</script>'
}
/** Before every other script, but after the first line that says it is a page: without that a browser shows old rules. */
const withFirst = (body: string, first: string): string => { const m = /^\s*(?:<!--[^]*?-->\s*)*<!doctype[^>]*>/i.exec(body); return m ? m[0] + first + body.slice(m[0].length) : first + body }

/** Shows single pages the AI made, on this computer only, at addresses nobody can guess. It begins with the first page and ends with the app. */
export class ShowRoom {
  #pages = new Map<string, Page>()
  #server: Promise<{ server: Server; port: number }> | null = null
  #closed = false
  /** With `memory` the page can remember something. Such a page stays until the app closes. */
  async show(body: string, memory?: { all: Record<string, string>; keep: (all: Record<string, string>) => void }): Promise<string> {
    if (this.#closed) throw new Error('The app is closing.')
    const { port } = await (this.#server ??= this.#begin().catch((e: unknown) => { this.#server = null; throw e })), key = randomBytes(24).toString('base64url'), url = `http://127.0.0.1:${port}/${key}`
    this.#pages.set(key, memory ? { body: withFirst(body, remembering(memory.all, `${url}/keep`)), until: Infinity, keep: memory.keep } : { body, until: Date.now() + KEPT_MS })
    // A kept program that is still open must be able to write down what it remembers, so many tries don't push it out.
    for (const kind of [true, false]) { const all = [...this.#pages].filter(([, p]) => !p.keep === kind), over = all.length - (kind ? MOST : MOST_KEPT); all.forEach(([k, p], i) => { if (p.until < Date.now() || i < over) this.#pages.delete(k) }) }
    return url
  }
  #begin(): Promise<{ server: Server; port: number }> {
    const server = createServer((q, r) => this.#answer(q, r, (server.address() as AddressInfo).port))
    return new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', () => { server.unref(); ok({ server, port: (server.address() as AddressInfo).port }) }) })
  }
  #answer(q: IncomingMessage, r: ServerResponse, port: number): void {
    const [, key = '', more, ...rest] = (q.url ?? '').split('/'), page = this.#pages.get(key), no = (code: number): void => { r.writeHead(code, { 'content-type': 'text/plain' }).end('There is nothing here.') }
    // Another name for this address means that a page elsewhere is trying.
    if (q.headers.host !== `127.0.0.1:${port}` || !page || page.until < Date.now() || rest.length) { no(404); return }
    if (q.method === 'GET' && more === undefined) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': rules(page.keep ? `http://127.0.0.1:${port}/${key}/keep` : ''), 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'cross-origin-resource-policy': 'same-origin' }).end(page.body); return }
    if (q.method !== 'POST' || more !== 'keep' || !page.keep) { no(404); return }
    const parts: Buffer[] = []
    let size = 0
    q.on('data', (d: Buffer) => { size += d.length; if (size <= KEPT_LIMITS.memory * 4) parts.push(d) })
    q.on('end', () => {
      try {
        const text = Buffer.concat(parts).toString('utf8'), all = JSON.parse(text) as unknown
        if (text.length > KEPT_LIMITS.memory || !all || typeof all !== 'object' || Array.isArray(all) || Object.values(all).some((v) => typeof v !== 'string')) { no(413); return }
        page.keep!(all as Record<string, string>)
        r.writeHead(204).end()
      } catch { no(400) }
    })
    q.on('error', () => {})
  }
  async close(): Promise<void> { this.#closed = true; this.#pages.clear(); const s = await this.#server?.catch(() => null); if (s) { s.server.closeAllConnections(); await new Promise<void>((ok) => { s.server.close(() => ok()) }) } }
}
