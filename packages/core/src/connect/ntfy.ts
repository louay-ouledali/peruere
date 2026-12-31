import { asked, object, read, type Ends } from './door.ts'
import { SaidNo, type Brought, type Line } from './line.ts'

/** ntfy (docs.ntfy.sh/publish, read on 29 December 2026): one message to the topic the user typed. Nothing is ever read from there. The key is the topic. */
const NAME = 'ntfy', TOPIC = /^[-_A-Za-z0-9]{1,64}$/, MOST = 4_000

export class Ntfy implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each message stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #topic(): Promise<string> {
    const t = await this.#e.key()
    if (!TOPIC.test(t)) throw new SaidNo('A topic has only letters, numbers, - and _, at most 64 of them.')
    return t
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const topic = await this.#topic(), address = await this.#e.address()
    if (action === 'check') {
      const r = await asked(NAME, this.#e.fetch, `${address}/v1/health`, { headers: {}, signal })
      if (object(read(NAME, r.text))['healthy'] !== true) throw new SaidNo('There is no ntfy server at this address.')
      return { text: 'The server answers.' }
    }
    if (action !== 'send') throw new SaidNo(`${NAME} can only send.`)
    const message = i['text']!
    if (Buffer.byteLength(message) > MOST) throw new SaidNo(`A message has at most ${MOST} letters. Make it shorter.`)
    await asked(NAME, this.#e.fetch, address, { method: 'POST', headers: {}, body: { topic, message, ...(i['title'] ? { title: i['title'].slice(0, 200) } : {}) }, signal })
    return {}
  }
}
