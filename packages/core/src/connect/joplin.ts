import { asked, list, MANY, object, read, some, word, type Ends, type Obj } from './door.ts'
import { Gone, SaidNo, type Brought, type Item, type Line } from './line.ts'

/** Joplin's Data API, only on this computer (joplinapp.org/help/api/references/rest_api, read on 29 December 2026). Notes are read and added, never changed or deleted. */
const NAME = 'Joplin', AT = 'http://127.0.0.1:41184', NOTE = /^o:([0-9a-f]{32})$/

export class Joplin implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(path: string, params: Record<string, string>, signal: AbortSignal, body?: Obj): Promise<unknown> {
    // Joplin takes its token in the address only. It doesn't leave this computer.
    const url = `${AT}/${path}?${new URLSearchParams({ ...params, token: await this.#e.key() })}`
    let r
    try { r = await asked(NAME, this.#e.fetch, url, { ...(body ? { method: 'POST' as const, body } : {}), headers: {}, signal, fine: [403] }) } catch (e) {
      signal.throwIfAborted()
      if (e instanceof SaidNo || e instanceof Gone) throw e
      throw new SaidNo('Joplin does not answer. It has to be open, with the Web Clipper turned on in its settings.')
    }
    if (r.status === 403) throw new Gone('Joplin doesn\'t accept the key any more. Copy it again from the Web Clipper settings.')
    return read(NAME, r.text)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    switch (action) {
      case 'search_notes': {
        const all = object(await this.#ask('search', { query: i['text']!, fields: 'id,title,updated_time', limit: '30' }, signal))
        return { items: list(all['items']).map(noteOf), ...(all['has_more'] === true ? { text: 'There are more. Search with more words.' } : {}) }
      }
      case 'read_note': {
        const id = NOTE.exec(i['item'] ?? '')?.[1]
        if (!id) throw new SaidNo('Give the number of a note. search_notes shows them.')
        const n = object(await this.#ask(`notes/${id}`, { fields: 'id,title,updated_time,body' }, signal))
        return { items: [{ ...noteOf(n), text: word(n['body'], MANY) ?? 'This note is empty.' }] }
      }
      case 'add_note': await this.#ask('notes', {}, signal, { title: i['title']!, body: i['text']! }); return {}
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }
}
function noteOf(n: Obj): Item {
  const at = Number(n['updated_time'])
  return { id: `o:${String(n['id'])}`, title: word(n['title']) ?? 'Without a title', ...some({ date: at ? new Date(at).toISOString().slice(0, 10) : undefined }) }
}
