import type { Readable, Writable } from 'node:stream'

type Params = Record<string, unknown>
type Listener = (params: Params, session: string | undefined) => void
/** What carries the messages, one text each. */
export interface Wire { write(text: string): void; listen(text: (t: string) => void, closed: () => void): void }

/**
 * Two pipes that only this app holds, to a browser with a window of its own.
 * A port would be open to every program on this computer, so none is used.
 */
export function pipes(out: Writable, input: Readable): Wire {
  let rest: Buffer[] = []
  return {
    write: (text) => { out.write(`${text}\0`) },
    listen: (text, closed) => {
      input.on('data', (data: Buffer) => {
        let from = 0
        for (let at = data.indexOf(0); at >= 0; at = data.indexOf(0, from)) {
          rest.push(data.subarray(from, at))
          text(Buffer.concat(rest).toString('utf8'))
          rest = []
          from = at + 1
        }
        if (from < data.length) rest.push(data.subarray(from))
      })
      for (const s of [out, input]) { s.on('error', closed); s.on('close', closed) }
    },
  }
}

/** The line to a browser: a question with a number gets the answer with the same number, and what happens there comes by itself. */
export class Link {
  #wire: Wire
  #next = 1
  #waiting = new Map<number, { resolve: (v: Params) => void; reject: (e: Error) => void; timer: NodeJS.Timeout; method: string }>()
  #listeners = new Map<string, Set<Listener>>()
  closed = false
  onClose: () => void = () => {}

  constructor(wire: Wire) {
    this.#wire = wire
    wire.listen((t) => this.#take(t), () => this.close())
  }

  send<T = Params>(method: string, params: Params = {}, session?: string, limitMs = 15_000): Promise<T> {
    if (this.closed) return Promise.reject(new Error('The browser is closed.'))
    const id = this.#next++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { this.#waiting.delete(id); reject(new Error('The page doesn\'t react.')) }, limitMs)
      this.#waiting.set(id, { resolve: resolve as (v: Params) => void, reject, timer, method })
      this.#wire.write(JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) }))
    })
  }
  on(method: string, listener: Listener): () => void {
    const set = this.#listeners.get(method) ?? new Set()
    this.#listeners.set(method, set.add(listener))
    return () => set.delete(listener)
  }
  close(): void {
    if (this.closed) return
    this.closed = true
    for (const w of this.#waiting.values()) { clearTimeout(w.timer); w.reject(new Error('The browser was closed.')) }
    this.#waiting.clear()
    this.onClose()
  }

  #take(text: string): void {
    let m: { id?: number; method?: string; params?: Params; sessionId?: string; result?: Params; error?: { message?: string } }
    try { m = JSON.parse(text) as typeof m } catch { return }
    if (m.id !== undefined) {
      const w = this.#waiting.get(m.id)
      if (!w) return
      this.#waiting.delete(m.id)
      clearTimeout(w.timer)
      if (m.error) w.reject(new Error(`${m.error.message ?? 'The browser refused'} (${w.method})`))
      else w.resolve(m.result ?? {})
    } else if (m.method) for (const l of this.#listeners.get(m.method) ?? []) l(m.params ?? {}, m.sessionId)
  }
}
