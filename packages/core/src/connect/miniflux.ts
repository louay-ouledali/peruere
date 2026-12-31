import { asked, list, MANY, object, read, some, word, type Ends, type Obj } from './door.ts'
import { counted } from './glance.ts'
import { SaidNo, type Brought, type Item, type Line } from './line.ts'

/** Miniflux's interface /v1 (miniflux.app/docs/api.html, read on 29 December 2026). Entries are only read and marked as read. */
const NAME = 'Miniflux', ENTRY = /^n:(\d{1,15})$/

export class Miniflux implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(path: string, signal: AbortSignal, body?: Obj): Promise<unknown> {
    const r = await asked(NAME, this.#e.fetch, `${await this.#e.address()}/v1/${path}`, { ...(body ? { method: 'PUT' as const, body } : {}), headers: { 'x-auth-token': await this.#e.key() }, signal })
    return r.status === 204 ? null : read(NAME, r.text)
  }
  async glance(signal: AbortSignal): Promise<string | null> {
    return counted(Number(object(await this.#ask('entries?status=unread&limit=1', signal))['total']), (n) => `${n} unread entries`)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const entry = (): string => { const m = ENTRY.exec(i['item'] ?? ''); if (!m) throw new SaidNo('Give the number of an entry. list_unread shows them.'); return m[1]! }
    switch (action) {
      case 'list_unread': case 'search_entries': {
        const q = new URLSearchParams({ limit: '30', order: 'published_at', direction: 'desc', ...(action === 'list_unread' ? { status: 'unread' } : { search: i['text']! }) })
        const all = object(await this.#ask(`entries?${q}`, signal)), total = Number(all['total']), items = list(all['entries']).map((x) => entryOf(x, false))
        return { items, ...(total > items.length ? { text: `${total} in all, the newest ${items.length} are here.` } : {}) }
      }
      case 'read_entry': return { items: [entryOf(object(await this.#ask(`entries/${entry()}`, signal)), true)] }
      case 'mark_read': await this.#ask('entries', signal, { entry_ids: [Number(entry())], status: 'read' }); return {}
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }
}
/** The words of a piece of a page, without its marks. */
export const plainOf = (html: string): string => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, n: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': '\'', nbsp: ' ' }[n]!)).replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*/g, '\n\n').trim()
function entryOf(x: Obj, whole: boolean): Item {
  const text = plainOf(String(x['content'] ?? '').slice(0, 400_000)).slice(0, whole ? MANY : 300)
  return { id: `n:${Number(x['id'])}`, title: word(x['title']) ?? 'Without a title', ...some({ by: word(object(x['feed'])['title']), date: word(x['published_at'])?.slice(0, 10), text: text || undefined, address: word(x['url'], 2_000) }) }
}
