import { randomBytes } from 'node:crypto'
import { asked, list, MANY, object, read, some, word, type Ends, type Obj } from './door.ts'
import { Gone, SaidNo, type Brought, type Item, type Line } from './line.ts'

/** The Zotero web interface, version 3 (zotero.org/support/dev/web_api/v3, read on 29 December 2026). Nothing is changed or deleted, only added. */
const NAME = 'Zotero', AT = 'https://api.zotero.org', KEY = /^s:([A-Z0-9]{8})$/

export class Zotero implements Line {
  #e: Ends
  #user: number | null = null
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(url: string, signal: AbortSignal, body?: unknown): Promise<unknown> {
    const r = await asked(NAME, this.#e.fetch, url, { ...(body ? { method: 'POST' as const, body } : {}), headers: { 'zotero-api-version': '3', 'zotero-api-key': await this.#e.key(), ...(body ? { 'zotero-write-token': randomBytes(16).toString('hex') } : {}) }, signal })
    return read(NAME, r.text)
  }
  /** Whose library the key opens. Zotero says it to whoever has the key. */
  async #library(signal: AbortSignal): Promise<string> {
    if (this.#user === null) {
      const id = object(await this.#ask(`${AT}/keys/${encodeURIComponent(await this.#e.key())}`, signal))['userID']
      if (typeof id !== 'number' || !Number.isInteger(id)) throw new Gone(`${NAME} doesn't say whose key this is. Make a new one there and enter it again.`)
      this.#user = id
    }
    return `${AT}/users/${this.#user}`
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const library = await this.#library(signal)
    switch (action) {
      case 'search_sources': {
        const q = new URLSearchParams({ limit: '30', sort: 'dateModified', direction: 'desc', itemType: '-attachment', ...(i['text'] ? { q: i['text'], qmode: 'titleCreatorYear' } : {}) })
        return { items: list(await this.#ask(`${library}/items/top?${q}`, signal)).map((x) => itemOf(x, false)) }
      }
      case 'read_source': {
        const key = KEY.exec(i['item'] ?? '')?.[1]
        if (!key) throw new SaidNo('Give the number of a source. search_sources shows them.')
        return { items: [itemOf(object(await this.#ask(`${library}/items/${key}`, signal)), true)] }
      }
      case 'add_source': {
        // A link in the words makes it a web page with that address. The rest is its summary.
        const text = i['text'] ?? '', url = /https?:\/\/[^\s<>"]+/.exec(text)?.[0]?.replace(/[.,;)]+$/, ''), rest = (url ? text.replace(url, '') : text).trim()
        const made = object(await this.#ask(`${library}/items`, signal, [{ itemType: url ? 'webpage' : 'document', title: i['title']!, ...(url ? { url } : {}), ...(rest ? { abstractNote: rest } : {}) }]))
        if (Object.keys(object(made['failed'])).length) throw new SaidNo(`${NAME} did not take it. The key may not be allowed to write.`)
        return {}
      }
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }
}
function itemOf(x: Obj, whole: boolean): Item {
  const d = object(x['data']), who = list(d['creators']).map((c) => word(c['name'], 100) ?? [word(c['firstName'], 60), word(c['lastName'], 60)].filter(Boolean).join(' ')).filter(Boolean).slice(0, 8).join(', ')
  const lines = [word(d['publicationTitle']), d['DOI'] ? `DOI: ${word(d['DOI'])}` : '', word(d['url'], 2_000), whole ? word(d['abstractNote'], MANY) : word(d['abstractNote'], 200), whole ? word(d['extra'], 2_000) : ''].filter(Boolean)
  return { id: `s:${String(x['key'])}`, title: word(d['title']) ?? 'Without a title', ...some({ by: who || undefined, date: word(d['date'], 40), text: lines.join('\n') || undefined, address: word(d['url'], 2_000) }) }
}
