import { dayOf, type DayEvent } from '@app/shared'
import { ask, Calendars, first, has, inside, sender, type Send } from './caldav.ts'
import { MANY, some, type Ends } from './door.ts'
import { SaidNo, type Brought, type Item, type Line } from './line.ts'

/** Nextcloud over WebDAV (docs.nextcloud.com, read on 29 December 2026) and CalDAV (see caldav.ts), with an app password. Nothing is deleted or written over. */
const NAME = 'Nextcloud', TEXTS = /\.(txt|md|markdown|csv|tsv|json|yaml|yml|xml|html?|log|ics|vcf|tex|rst|org|ini|toml)$/i

/** A path inside the user's files, checked: no step up, no signs that can't be seen. */
function inPath(path: string): string {
  if (path.split('/').some((p) => p === '..' || p === '.') || /[\p{Cc}\p{Cf}\\]/u.test(path) || path.length > 1_000) throw new SaidNo('This is not there.')
  return path.split('/').filter(Boolean).map(encodeURIComponent).join('/')
}

export class Nextcloud implements Line {
  #e: Ends
  #send: Send
  #calendars: Calendars
  dates(from: number, to: number, signal: AbortSignal): Promise<DayEvent[]> { return this.#calendars.between(from, to, signal) }
  constructor(e: Ends) { this.#e = e; this.#send = sender(NAME, e); this.#calendars = new Calendars(NAME, this.#send, e, async () => `${await e.address()}/remote.php/dav/`) }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #files(path: string): Promise<string> { return `${await this.#e.address()}/remote.php/dav/files/${encodeURIComponent(this.#e.user)}/${inPath(path)}` }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const item = i['item'] ?? ''
    switch (action) {
      case 'list_files': {
        if (item && !item.startsWith('d:')) throw new SaidNo('Give the number of a folder, or none for the top.')
        return this.#list(item.slice(2), signal, i['all'] ? 1_000 : 40)
      }
      case 'read_file': {
        if (!item.startsWith('f:')) throw new SaidNo('Give the number of a file. list_files shows them.')
        const path = item.slice(2)
        if (!TEXTS.test(path)) throw new SaidNo('Only text files can be read here. Tell the user where it is.')
        const r = await this.#send(await this.#files(path), 'GET', signal, { headers: { accept: '*/*' } })
        return { items: [{ id: item, title: path.split('/').at(-1)!, text: r.text.replace(/^\ufeff/, '').slice(0, MANY) }] }
      }
      case 'add_file': {
        const name = i['title']!.trim()
        if (!name || /[\\/\p{Cc}\p{Cf}]/u.test(name) || name.startsWith('.') || name.length > 200) throw new SaidNo('Give a plain name for the file, without a folder.')
        if (item && !item.startsWith('d:')) throw new SaidNo('Give the number of a folder, or none for the top.')
        const url = await this.#files(`${item.slice(2)}/${name}`), taken = `There is a “${name}” already. Nothing is written over, so choose another name.`
        if ((await this.#send(url, 'PROPFIND', signal, { body: ask('<d:resourcetype/>'), headers: { depth: '0' }, fine: [404] })).status !== 404) throw new SaidNo(taken)
        if ((await this.#send(url, 'PUT', signal, { body: i['text']!, headers: { 'if-none-match': '*', 'content-type': 'text/plain; charset=utf-8' }, fine: [412] })).status === 412) throw new SaidNo(taken)
        return {}
      }
      case 'list_events': return this.#calendars.events(i, signal)
      case 'add_event': return this.#calendars.add(i, signal)
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }

  async #list(folder: string, signal: AbortSignal, most: number): Promise<Brought> {
    const url = await this.#files(folder), r = await this.#send(url, 'PROPFIND', signal, { body: ask('<d:resourcetype/><d:getcontentlength/><d:getlastmodified/>'), headers: { depth: '1' } })
    const root = `/remote.php/dav/files/${encodeURIComponent(this.#e.user)}/`, own = folder.split('/').filter(Boolean).join('/')
    const items = inside(r.text, 'response').flatMap((x): Item[] => {
      let path: string
      try { const at = new URL(first(x, 'href'), url).pathname; path = decodeURIComponent(at.slice(at.indexOf(root) + root.length)).replace(/\/$/, ''); if (!at.includes(root)) return []; inPath(path) } catch { return [] }
      if (!path || path === own) return []
      const dir = has(inside(x, 'resourcetype')[0] ?? '', 'collection'), size = Number(first(x, 'getcontentlength')), changed = new Date(first(x, 'getlastmodified'))
      return [{ id: `${dir ? 'd' : 'f'}:${path}`, title: `${path.split('/').at(-1)!}${dir ? '/' : ''}`, ...some({ date: Number.isNaN(changed.getTime()) ? undefined : dayOf(changed), text: dir ? 'Folder' : `${size || 0} bytes` }) }]
    })
    return { items: items.slice(0, most), ...(items.length > most ? { text: `${items.length} entries, the first ${most} are here.` } : {}) }
  }
}
