import type { Client, FetchLike } from '@modelcontextprotocol/client'
import { BRAND } from '@app/shared'
import { USER_AGENT } from '../web/net.ts'
import type { SignIn } from '../web/signin.ts'
import { Gone, SaidNo, type Brought, type Item, type Key, type Line, type OpenLine } from './line.ts'

type Obj = Record<string, unknown>
const object = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {}), word = (v: unknown, most = 300): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, most) : undefined)
/** The library is large, so it is loaded only when somebody uses it. */
const library = (): Promise<typeof import('@modelcontextprotocol/client')> => import('@modelcontextprotocol/client')
const MOST = 8 * 2 ** 20
/** One thing a server can do, as it says itself. */
export interface Offered { name: string; about: string; schema: Obj }

const HOME = /^(localhost|127\.0\.0\.1|\[::1\])$/
/** An address the app may use: locked on its way, unless it is on this computer. */
export function addressOf(said: string): URL {
  let at: URL
  try { at = new URL(said.trim()) } catch { throw new Error('This is no address. It begins with https://.') }
  if (at.username || at.password) throw new Error('Leave the name and the password out of the address.')
  if (at.protocol !== 'https:' && !(at.protocol === 'http:' && HOME.test(at.hostname))) throw new Error('Only addresses with https:// can be used, or a server on this computer.')
  at.hash = ''
  return at
}
/** Goes only where it may, never follows a redirect, and stops reading when an answer has no end. */
const door = (may: (at: URL) => boolean): FetchLike => async (url, init) => {
  const at = new URL(String(url)), headers = new Headers(init?.headers)
  if (!may(at)) throw new Error('The server sent the app to another address.')
  headers.set('user-agent', USER_AGENT)
  const r = await fetch(at, { ...init, headers, redirect: 'error' })
  let read = 0
  const body = r.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform: (piece, c) => { if ((read += piece.length) > MOST) c.error(new Error('This answer is too long.')); else c.enqueue(piece) } }))
  return new Response([101, 204, 205, 304].includes(r.status) ? null : body ?? null, { status: r.status, statusText: r.statusText, headers: r.headers })
}

/** One server that speaks the Model Context Protocol, over the official library. The app tells it nothing about itself and offers it nothing. */
export class Server {
  #address: () => Promise<string>
  #key: Key | null
  #name: string
  #client: Client | null = null
  /** `address` may hold a secret, so it is asked for only when it is needed and stands in no message. */
  constructor(name: string, address: () => Promise<string>, key: Key | null) { this.#name = name; this.#address = address; this.#key = key }

  async connect(signal: AbortSignal): Promise<void> {
    const { Client, StreamableHTTPClientTransport } = await library(), at = addressOf(await this.#address()), key = this.#key
    const client = new Client({ name: BRAND.id, version: '1' }, { capabilities: {}, versionNegotiation: { mode: 'auto' }, logger: {} })
    await this.#told(client.connect(new StreamableHTTPClientTransport(at, { fetch: door((to) => to.origin === at.origin), reconnectionOptions: { maxRetries: 0, initialReconnectionDelay: 1_000, maxReconnectionDelay: 1_000, reconnectionDelayGrowFactor: 1 }, ...(key ? { authProvider: { token: key } } : {}) }), { signal, timeout: 20_000 }), signal)
    this.#client = client
  }
  async close(): Promise<void> { const c = this.#client; this.#client = null; await c?.close() }
  #ready(): Client { if (!this.#client) throw new Error('This line is closed.'); return this.#client }

  async offered(signal: AbortSignal): Promise<Offered[]> {
    const client = this.#ready(), all: Offered[] = []
    for (let cursor: string | undefined, n = 0; n < 10; n++) {
      const page = await this.#told(client.listTools(cursor ? { cursor } : {}, { signal, timeout: 20_000 }), signal)
      for (const t of page.tools) if (/^[\w./-]{1,128}$/.test(t.name) && all.length < 200 && !all.some((x) => x.name === t.name)) all.push({ name: t.name, about: (t.description ?? t.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 1_000), schema: object(t.inputSchema) })
      if (!(cursor = page.nextCursor)) break
    }
    return all
  }
  async ask(name: string, input: Obj, signal: AbortSignal): Promise<{ text: string; data: unknown }> {
    const r = await this.#told(this.#ready().callTool({ name, arguments: input }, { signal, timeout: 90_000 }), signal), parts = Array.isArray(r.content) ? r.content : []
    const text = parts.map((p) => (p.type === 'text' ? p.text : p.type === 'resource' && 'text' in p.resource ? p.resource.text : p.type === 'resource_link' ? `${p.title ?? p.name}: ${p.uri}` : p.type === 'image' || p.type === 'audio' ? `[${p.type === 'image' ? 'A picture' : 'Sound'}, which can't be shown here]` : '')).filter(Boolean).join('\n')
    if (r.isError) throw new SaidNo(`${this.#name} said no: ${text.slice(0, 600) || 'without a reason.'}`)
    let data: unknown = r.structuredContent
    if (data === undefined) try { data = JSON.parse(text) } catch { /* plain words */ }
    return { text: text || (data === undefined ? '' : JSON.stringify(data)), data }
  }
  /** What went wrong, in three kinds. The words of the library could hold the address, so they aren't passed on. */
  async #told<T>(run: Promise<T>, signal: AbortSignal): Promise<T> {
    try { return await run } catch (e) {
      signal.throwIfAborted()
      const { UnauthorizedError, SdkHttpError, ProtocolError } = await library(), status = e instanceof SdkHttpError ? e.status : 0
      if (e instanceof UnauthorizedError || status === 401) throw new Gone(this.#key ? `The sign-in at ${this.#name} has ended.` : `${this.#name} wants to know who you are.`)
      if (status === 403) throw new Gone(`${this.#name} doesn't let you in.`)
      if (status === 429) throw new SaidNo(`${this.#name} was asked too often. Wait a minute, then try it once more.`)
      if (e instanceof ProtocolError) throw new SaidNo(`${this.#name} said no: ${e.message.slice(0, 300)}`)
      throw new Error(`${this.#name} could not be reached.`)
    }
  }
}

/** Where a server lets people sign in, as it says itself. null: it says nothing, so it wants a key. */
export async function wayInto(address: URL, signal: AbortSignal): Promise<SignIn | null> {
  const { discoverOAuthServerInfo } = await library(), here = HOME.test(address.hostname), safe = (at: URL): boolean => at.protocol === 'https:' || (here && at.protocol === 'http:' && HOME.test(at.hostname)), ask = door(safe)
  const found = await discoverOAuthServerInfo(address, { fetchFn: (url, init) => ask(url, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) }) }).catch(() => null), all = object(found?.authorizationServerMetadata), resource = object(found?.resourceMetadata)
  const at = (k: string): string | undefined => { const v = word(all[k], 2_000); try { return v && safe(new URL(v)) ? v : undefined } catch { return undefined } }, begin = at('authorization_endpoint'), token = at('token_endpoint'), register = at('registration_endpoint'), revoke = at('revocation_endpoint'), issuer = word(all['issuer'], 2_000)
  if (!begin || !token || new URL(begin).search) return null
  // Without this proof somebody else could use the answer.
  if (Array.isArray(all['code_challenge_methods_supported']) && !all['code_challenge_methods_supported'].includes('S256')) return null
  // What the key is for. The address itself may hold a secret, so only its plain part is ever named.
  const said = word(resource['resource'], 2_000), named = said && URL.canParse(said) && new URL(said).origin === address.origin ? said : `${address.origin}${address.pathname}`
  const scopes = Array.isArray(resource['scopes_supported']) ? resource['scopes_supported'].filter((s) => typeof s === 'string' && /^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/.test(s)).slice(0, 40) : []
  return { how: 'browser', begin, token, site: new URL(begin).host, resource: named, ...(register ? { register } : {}), ...(revoke ? { revoke } : {}), ...(issuer ? { issuer } : {}), ...(scopes.length ? { scope: scopes.join(' ') } : {}) }
}

// Notion

const props = (t: Offered): Obj => object(t.schema['properties'])
/** The first of these names that the tool really has. Its documents don't name all of them, and they change. */
const named = (t: Offered, ...names: string[]): string | null => names.find((n) => Object.hasOwn(props(t), n)) ?? null
const choices = (t: Offered, field: string): unknown[] => { const p = object(props(t)[field]), all = [p, ...(Array.isArray(p['anyOf']) ? p['anyOf'] : []), ...(Array.isArray(p['oneOf']) ? p['oneOf'] : [])].map(object); return all.flatMap((x) => [...(Array.isArray(x['enum']) ? x['enum'] : []), ...('const' in x ? [x['const']] : [])]) }
type Input = Readonly<Record<string, string>>
/** Our actions, and how each is said there. null: it can't be said with what the tool takes today, so it isn't tried. */
const NOTION: Record<string, { tool: string; input: (i: Input, t: Offered) => Obj | null }> = {
  search_pages: { tool: 'notion-search', input: (i, t) => { const q = named(t, 'query', 'text', 'q'), most = named(t, 'page_size', 'limit', 'max_results'); return q === null ? null : { [q]: i['text'], ...(most ? { [most]: 12 } : {}), ...(choices(t, 'query_type').includes('internal') ? { query_type: 'internal' } : {}) } } },
  read_page: { tool: 'notion-fetch', input: (i, t) => { const id = named(t, 'id', 'page_id', 'url'); return id === null ? null : { [id]: i['item'] } } },
  create_page: { tool: 'notion-create-pages', input: (i, t) => (named(t, 'pages') ? { pages: [{ properties: { title: i['title'] }, content: i['text'] ?? '' }], ...(i['item'] ? { parent: { page_id: i['item'] } } : {}) } : null) },
  add_to_page: { tool: 'notion-update-page', input: (i, t) => {
    // Only a command that adds. One that puts new text in place of the old is never used instead.
    const id = named(t, 'page_id', 'id'), how = ['insert_content', 'append_content', 'append'].find((c) => choices(t, 'command').includes(c)), text = named(t, 'content', 'markdown', 'new_str', 'text')
    return id && how && text ? { [id]: i['item'], command: how, [text]: i['text'] } : null
  } },
  comment: { tool: 'notion-create-comment', input: (i, t) => {
    const id = named(t, 'page_id'), text = named(t, 'markdown', 'text', 'content', 'comment', 'body')
    return (id || named(t, 'parent')) && (text || named(t, 'rich_text')) ? { ...(id ? { [id]: i['item'] } : { parent: { page_id: i['item'] } }), ...(text ? { [text]: i['text'] } : { rich_text: [{ type: 'text', text: { content: i['text'] } }] }) } : null
  } },
}
const PAGE = /^[\w-]{8,64}$/
function itemOf(v: unknown): Item[] {
  const o = object(v), address = word(o['url'], 2_000), id = word(o['id'], 200) ?? /([\da-f]{32})(?:[?#]|$)/i.exec(address ?? '')?.[1]
  if (!id || !PAGE.test(id)) return []
  const text = word(o['highlight'], 2_000) ?? word(o['snippet'], 2_000) ?? word(o['text'], 60_000), date = (word(o['timestamp']) ?? word(o['page_last_edited_at']) ?? word(o['last_edited_time']))?.slice(0, 40)
  return [{ id, title: word(o['title'], 200) ?? 'A page', ...(address ? { address: address.startsWith('http') ? address : `https://www.notion.so/${id.replace(/-/g, '')}` } : {}), ...(date ? { date } : {}), ...(text ? { text } : {}) }]
}
export class Notion implements Line {
  #server: Server
  #tools: Offered[] = []
  constructor(key: Key, address = 'https://mcp.notion.com/mcp') { this.#server = new Server('Notion', async () => address, key) }
  async connect(signal: AbortSignal): Promise<void> { await this.#server.connect(signal); this.#tools = await this.#server.offered(signal) }
  close(): Promise<void> { return this.#server.close() }
  async call(action: string, i: Input, signal: AbortSignal): Promise<Brought> {
    const how = NOTION[action], tool = this.#tools.find((t) => t.name === how?.tool), input = how && tool ? how.input(i, tool) : null
    if (!tool || !input) throw new SaidNo('Notion doesn\'t offer this to other programs at the moment. Tell the user.')
    const { text, data } = await this.#server.ask(tool.name, input, signal), all = object(data)
    if (action === 'search_pages') { const items = (Array.isArray(all['results']) ? all['results'] : []).flatMap(itemOf); return items.length || Array.isArray(all['results']) ? { items } : { text } }
    if (action === 'read_page') { const [page] = itemOf({ ...all, id: i['item'] }); return page?.text ? { items: [page] } : { text } }
    return {}
  }
}
/** A server of the user. Its input is whatever the server wants, so it travels in one piece. */
export class Own implements Line {
  #server: Server
  tools: Offered[] = []
  constructor(name: string, address: () => Promise<string>, key: Key | null) { this.#server = new Server(name, address, key) }
  async connect(signal: AbortSignal): Promise<void> { await this.#server.connect(signal); this.tools = await this.#server.offered(signal) }
  close(): Promise<void> { return this.#server.close() }
  async call(action: string, i: Input, signal: AbortSignal): Promise<Brought> { return action ? { text: (await this.#server.ask(action, object(JSON.parse(i['input'] ?? '{}')), signal)).text } : {} }
}
/** The services of the app that need the library. */
export const throughLibrary: OpenLine = (service, key) => (service === 'notion' ? new Notion(key) : null)
