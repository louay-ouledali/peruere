import { asked, list, MANY, object, read, some, word, type Ends, type Obj } from './door.ts'
import { counted } from './glance.ts'
import { Gone, SaidNo, type Brought, type Item, type Line } from './line.ts'
import { plainOf } from './miniflux.ts'

/** Wallabag's interface (doc.wallabag.org/developer and EntryRestController.php, MIT, read on 29 December 2026). Articles are listed, read and added, never changed or deleted. */
const NAME = 'Wallabag', ARTICLE = /^b:(\d{1,12})$/

export class Wallabag implements Line {
  #e: Ends
  #token: { value: string; until: number } | null = null
  #signing: Promise<string> | null = null
  keeps?: string
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  /**
   * The password is used once, to connect. What is kept is the token that renews itself: the server
   * (FOSOAuthServerBundle with oauth2-php) gives a new one each time and drops the old. It lasts 14 days unused, unless the server says else.
   */
  async #signed(signal: AbortSignal): Promise<string> {
    if (this.#token && this.#token.until > this.#e.now()) return this.#token.value
    // Two questions at once must not both spend the same token.
    this.#signing ??= this.#sign(signal).finally(() => { this.#signing = null })
    return this.#signing
  }
  async #sign(signal: AbortSignal): Promise<string> {
    const { client, secret } = await this.#e.client!(), key = await this.#e.key(), first = this.#e.first && !this.keeps
    const body = Buffer.from(new URLSearchParams({ client_id: client, client_secret: secret, ...(first ? { grant_type: 'password', username: this.#e.user, password: key } : { grant_type: 'refresh_token', refresh_token: this.keeps ?? key }) }).toString())
    const r = await asked(NAME, this.#e.fetch, `${await this.#e.address()}/oauth/v2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal, fine: [400, 401] })
    const got = object(read(NAME, r.text)), value = word(got['access_token'], 4_000), next = word(got['refresh_token'], 4_000)
    if (r.status !== 200 || !value) throw new Gone(first ? `${NAME} doesn't accept the name, the password or the client. Look at them and enter them again.` : `The sign-in at ${NAME} has ended. Enter the password again.`)
    if (first && !next) throw new SaidNo(`${NAME} gave nothing to stay signed in with, so it was not connected.`)
    if (next) { this.keeps = next; if (!this.#e.first) await this.#e.renewed!(next) }
    this.#token = { value, until: this.#e.now() + Math.max(60, Number(got['expires_in']) || 3_600) * 1_000 - 60_000 }
    return value
  }
  async #ask(path: string, signal: AbortSignal, body?: Obj): Promise<unknown> {
    const r = await asked(NAME, this.#e.fetch, `${await this.#e.address()}/api/${path}`, { ...(body ? { method: 'POST' as const, body } : {}), headers: { authorization: `Bearer ${await this.#signed(signal)}` }, signal })
    return read(NAME, r.text)
  }
  async glance(signal: AbortSignal): Promise<string | null> {
    return counted(Number(object(await this.#ask('entries.json?archive=0&perPage=1&detail=metadata', signal))['total']), (n) => `${n} unread articles`)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    switch (action) {
      case 'list_articles': {
        const all = object(await this.#ask('entries.json?sort=created&order=desc&perPage=30&detail=metadata', signal))
        return { items: list(object(all['_embedded'])['items']).map((x) => articleOf(x, 0)) }
      }
      case 'read_article': {
        const id = ARTICLE.exec(i['item'] ?? '')?.[1]
        if (!id) throw new SaidNo('Give the number of an article. list_articles shows them.')
        return { items: [articleOf(object(await this.#ask(`entries/${id}.json`, signal)), MANY)] }
      }
      case 'add_article': {
        const url = i['text']!.trim()
        if (!/^https?:\/\/\S{1,2000}$/i.test(url)) throw new SaidNo('Give the address of the article, beginning with http or https.')
        await this.#ask('entries.json', signal, { url })
        return {}
      }
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }
}
function articleOf(x: Obj, most: number): Item {
  return { id: `b:${Number(x['id'])}`, title: word(x['title']) ?? 'Without a title', ...some({ by: word(x['domain_name']), date: word(x['created_at'])?.slice(0, 10), text: most ? word(plainOf(String(x['content'] ?? '').slice(0, 400_000)), most) : undefined, address: word(x['url'], 2_000) }) }
}
