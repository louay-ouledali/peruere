import { asked, list, MANY, object, read, some, word, type Ends, type Obj } from './door.ts'
import { counted } from './glance.ts'
import { SaidNo, type Brought, type Item, type Line } from './line.ts'

/** Paperless-ngx's REST interface (docs.paperless-ngx.com/api, read on 29 December 2026), at version 9, which both of the supported ones understand. Only read. */
const NAME = 'Paperless', DOCUMENT = /^q:(\d{1,12})$/

export class Paperless implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(path: string, signal: AbortSignal): Promise<unknown> {
    const r = await asked(NAME, this.#e.fetch, `${await this.#e.address()}/api/${path}`, { headers: { authorization: `Token ${await this.#e.key()}`, accept: 'application/json; version=9' }, signal })
    return read(NAME, r.text)
  }
  async glance(signal: AbortSignal): Promise<string | null> {
    return counted(Number(object(await this.#ask('documents/?is_in_inbox=true&page_size=1', signal))['count']), (n) => `${n} waiting in the inbox`)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    switch (action) {
      case 'list_documents': case 'search_documents': {
        const q = new URLSearchParams({ page_size: '20', ...(action === 'list_documents' ? { ordering: '-added' } : { query: i['text']! }) })
        const all = object(await this.#ask(`documents/?${q}`, signal)), total = Number(all['count']), items = list(all['results']).map((x) => documentOf(x, 300))
        return { items, ...(total > items.length ? { text: `${total} documents, ${items.length} are here.` } : {}) }
      }
      case 'read_document': {
        const id = DOCUMENT.exec(i['item'] ?? '')?.[1]
        if (!id) throw new SaidNo('Give the number of a document. search_documents shows them.')
        return { items: [documentOf(object(await this.#ask(`documents/${id}/`, signal)), MANY)] }
      }
    }
    throw new SaidNo(`${NAME} can only be read here.`)
  }
}
function documentOf(d: Obj, most: number): Item {
  return { id: `q:${Number(d['id'])}`, title: word(d['title']) ?? 'Without a title', ...some({ date: word(d['created'])?.slice(0, 10), text: word(d['content'], most) }) }
}
