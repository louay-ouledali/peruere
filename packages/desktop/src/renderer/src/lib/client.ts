import type { Api, OwnerProof, PocketApi, Push, ServerFrame, Topic } from '@app/shared'
import { PROTOCOL } from '@app/core/protocol'

type All = Api & PocketApi
type Waiting = { resolve(v: unknown): void; reject(e: Error): void }

/** One open line to the service. What carries it is not the client's business: a socket here, the phone's own link there, a relay one day. */
export interface Line { send(text: string): void; close(): void }
/** Opens a line. `closed` is said once, when a line that was open is gone. */
export type Carrier = (on: { text(text: string): void; closed(): void }) => Promise<Line>

/** A line over the browser's own socket. */
export const overSocket = (where: () => Promise<{ url: string; protocols: string[] }>): Carrier => async (on) => {
  const { url, protocols } = await where()
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, protocols)
    let open = false
    ws.onopen = () => { open = true; resolve({ send: (text) => ws.send(text), close: () => ws.close() }) }
    ws.onclose = () => { if (open) on.closed(); else reject(new Error('The background service is not answering.')) }
    ws.onmessage = (e) => on.text(String(e.data))
  })
}
/** The owner has to show that it is them, and this side can't ask. */
class NeedsOwner extends Error {}

/** One connection to the service. It comes back on its own after a cut, and tells the app when it does. */
export class Client {
  #line: Line | null = null
  #next = 1
  #waiting = new Map<number, Waiting>()
  #listeners = new Map<Topic, Set<(data: never) => void>>()
  #opening: Promise<Line> | null = null
  /** One question for the finger at a time. */
  #finger: Promise<unknown> = Promise.resolve()
  onState: (connected: boolean) => void = () => {}
  /** Told each request that goes out, so the window knows what was used. */
  onAsk: (method: keyof All) => void = () => {}
  /** The window gets the address from the desktop app. A phone brings its own way. */
  carrier: Carrier = overSocket(async () => { const { port, key } = await window.bridge.service(); return { url: `ws://127.0.0.1:${port}`, protocols: [PROTOCOL, `key.${key}`] } })
  /** Asks the owner of the phone for a yes to exactly this request. The window has none: whoever sits there is the owner. */
  owner: ((method: string, text: string) => Promise<OwnerProof>) | null = null
  /** Comes back by itself after a cut. */
  lasting = true

  connect(): Promise<Line> {
    if (this.#line) return Promise.resolve(this.#line)
    return (this.#opening ??= this.#open().finally(() => { this.#opening = null }))
  }
  async #open(): Promise<Line> {
    let mine: Line | null = null, gone = false
    const line = await this.carrier({
      text: (text) => { if (!gone) this.#receive(JSON.parse(text) as ServerFrame) },
      closed: () => { gone = true; if (mine && this.#line === mine) this.#cut() },
    })
    if (gone) throw new Error('The background service is not answering.')
    mine = line
    this.#line = line
    this.onState(true)
    return line
  }
  #cut(): void {
    this.#line = null
    this.onState(false)
    for (const w of this.#waiting.values()) w.reject(new Error('The connection to the service was cut. Try again.'))
    this.#waiting.clear()
    if (this.lasting) this.#again()
  }
  /** Closes a line that no longer answers. */
  drop(): void { const line = this.#line; if (!line) return; this.#cut(); line.close() }
  #again(delay = 400): void {
    setTimeout(() => { this.connect().catch(() => this.#again(Math.min(delay * 2, 5_000))) }, delay)
  }
  #receive(frame: ServerFrame): void {
    if ('topic' in frame) { for (const l of this.#listeners.get(frame.topic) ?? []) l(frame.data as never); return }
    const w = this.#waiting.get(frame.id)
    if (!w) return
    this.#waiting.delete(frame.id)
    if (frame.ok) w.resolve(frame.result)
    else w.reject(frame.needs === 'owner' ? new NeedsOwner(frame.error) : new Error(frame.error))
  }
  async #send(method: string, rest: { params?: unknown; proof?: OwnerProof }): Promise<unknown> {
    const line = await this.connect(), id = this.#next++
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject })
      try { line.send(JSON.stringify({ id, method, ...rest })) } catch (e) { this.#waiting.delete(id); reject(e as Error) }
    })
  }

  async ask<M extends keyof All>(method: M, ...[params]: void extends All[M]['in'] ? [params?: All[M]['in']] : [params: All[M]['in']]): Promise<All[M]['out']> {
    this.onAsk(method)
    try { return await this.#send(method, { params }) as All[M]['out'] } catch (e) {
      const { owner } = this
      if (!(e instanceof NeedsOwner) || !owner) throw e
      // The computer says when the finger is needed. The proof is made for these exact words, and asked for once.
      const text = JSON.stringify(params ?? null), turn = this.#finger.then(() => owner(method, text))
      this.#finger = turn.catch(() => {})
      return await this.#send(method, { proof: await turn }) as All[M]['out']
    }
  }
  on<T extends Topic>(topic: T, run: (data: Push[T]) => void): () => void {
    const set = this.#listeners.get(topic) ?? new Set()
    this.#listeners.set(topic, set)
    set.add(run as (data: never) => void)
    return () => set.delete(run as (data: never) => void)
  }
}
export const client = new Client()
