import { once } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { type About, type Backend, Events, inspect, unavailable } from './engine.ts'
import { bearer, body, failure, json } from './http.ts'
import { Line } from './line.ts'
import type { People, Session } from './people.ts'
import { prompt } from './prompt.ts'
import { Problem, type Settings } from './settings.ts'
import type { Counts, Usage } from './usage.ts'

export class Door {
  line: Line
  models: string[] = []
  #about: Record<string, About> = {}
  #requests = new Set<AbortController>()
  #probe: Promise<void> | undefined
  #doubting: Promise<void> | undefined
  #stopping = false
  #checked = false
  #backend: Backend
  #people: People
  #usage: Usage
  #config: Settings
  #server: string
  #log: (message: string) => void
  #now: () => number

  constructor(config: Settings, server: string, backend: Backend, people: People, usage: Usage,
    log: (message: string) => void, now = Date.now) {
    this.#config = config
    this.#server = server
    this.#backend = backend
    this.#people = people
    this.#usage = usage
    this.#log = log
    this.#now = now
    this.line = new Line(config.engine.atOnce ?? (config.engine.kind === 'vllm' ? 16 : 1), config.perPerson, now)
  }

  #offline(): void {
    if (!this.#checked || this.line.available) this.#log('Engine gone.')
    this.#checked = true
    this.line.available = false
    this.models = []
    for (const controller of this.#requests) controller.abort(unavailable())
  }

  check(): Promise<void> {
    if (this.#stopping || this.line.running.size) return Promise.resolve()
    this.#probe ??= this.#check().finally(() => { this.#probe = undefined })
    return this.#probe
  }

  async #check(): Promise<void> {
    try {
      const result = await this.#backend.probe()
      if (this.#stopping || this.line.running.size) return
      this.models = result.models
      this.#about = result.about ?? {}
      this.line.slots = result.slots
      if (!this.line.available) this.#log('Engine there.')
      this.#checked = true
      this.line.available = true
      this.line.tick()
    } catch {
      if (!this.#stopping && !this.line.running.size) this.#offline()
    }
  }

  /** One answer broke. The others only end when the engine really doesn't answer any more. */
  #doubt(): void {
    this.#doubting ??= this.#backend.probe().then(() => {}, () => { if (!this.#stopping) this.#offline() })
      .finally(() => { this.#doubting = undefined })
  }

  stop(): void {
    this.#stopping = true
    this.line.available = false
    for (const controller of this.#requests) controller.abort(new Problem(503, 'The server is stopping.'))
  }

  state() {
    return {
      engine: this.line.available ? this.#config.engine.kind : null,
      model: this.models[0] ?? null, slots: this.line.slots, running: this.line.running.size,
      waiting: this.line.waiting.length, people: this.#people.recent(),
    }
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const path = req.url?.split('?')[0]
      if (req.method === 'POST' && path === '/join') {
        const { code, device } = await body(req, 8192)
        if (typeof code !== 'string' || typeof device !== 'string' || !device.trim() || device.length > 200) {
          throw new Problem(400, 'Send an invitation code and a device name up to 200 characters.')
        }
        const joined = this.#people.join(code, device, req.socket.remoteAddress)
        this.#log('Joined.')
        json(res, 200, { ...joined, server: this.#server })
        return
      }
      const models = req.method === 'GET' && path === '/v1/models'
      const status = req.method === 'GET' && path === '/v1/line'
      const chat = req.method === 'POST' && path === '/v1/chat/completions'
      if (!models && !status && !chat) throw new Problem(404, 'This door does not exist.')
      const session = this.#people.authenticate(bearer(req))
      if (!session) throw new Problem(401, 'A valid device key is needed.')
      if (status) { json(res, 200, this.line.status(session.person)); return }
      if (!this.line.available) throw unavailable()
      if (models) {
        json(res, 200, { object: 'list', data: this.models.map(id => {
          const { context, sees } = this.#about[id] ?? {}, most = this.#config.longest.tokens
          return {
            id, object: 'model', owned_by: 'company', max_completion_tokens: context ? Math.min(most, context) : most,
            ...(context ? { max_model_len: context } : {}), ...(sees ? { capabilities: { vision: true } } : {}),
          }
        }) })
        return
      }
      await this.#chat(req, res, session)
    } catch (error) {
      failure(res, error)
    }
  }

  async #chat(req: IncomingMessage, res: ServerResponse, session: Session): Promise<void> {
    const raw = await body(req)
    if (res.destroyed) return
    if (!this.line.available) throw unavailable()
    const { clean, model, stream } = prompt(raw, this.models, this.#config.longest.tokens, this.#config.engine.kind === 'llama.cpp')
    const bot = req.headers['x-peruere-by'] === 'bot'
    const controller = new AbortController()
    const { signal } = controller
    const disconnect = () => controller.abort(new Problem(499, 'The client went away.'))
    res.once('close', disconnect)
    const untrack = this.#people.track(session.device, controller)
    const counts: Counts = { read: 0, written: 0 }
    let started: number | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    const ticket: { release: (() => void) | null } = { release: null }
    let position = 0
    const comment = () => {
      if (!stream || !position || started !== undefined || signal.aborted || res.destroyed || res.writableNeedDrain) return
      this.#streamHeaders(res)
      res.write(': waiting ' + position + '\n\n')
    }
    const heartbeat = setInterval(() => {
      if (started !== undefined || !stream) return
      const before = position
      this.line.refresh()
      if (before === position) comment()
    }, 15_000)
    /** Counts first and frees the place then, so the next one is chosen by what was really used. */
    const free = () => {
      const release = ticket.release
      ticket.release = null
      try {
        if (release && started !== undefined) this.line.charge(session.person, counts.read, counts.written)
      } finally {
        release?.()
      }
    }
    signal.addEventListener('abort', free, { once: true })
    this.#requests.add(controller)
    try {
      await new Promise<void>((resolve, reject) => {
        if (signal.aborted) { reject(signal.reason); return }
        const cancel = () => reject(signal.reason)
        signal.addEventListener('abort', cancel, { once: true })
        ticket.release = this.line.add(session.person, bot, () => {
          signal.removeEventListener('abort', cancel)
          started = this.#now()
          timeout = setTimeout(() => controller.abort(new Problem(504, 'The answer reached the time limit.')),
            this.#config.longest.minutes * 60_000)
          resolve()
        }, place => { position = place; comment() })
        if (!ticket.release) {
          signal.removeEventListener('abort', cancel)
          res.setHeader('Retry-After', '15')
          reject(new Problem(429, 'Too many requests are waiting for this person.'))
        }
      })
      signal.throwIfAborted()
      await this.#answer(res, clean, session.salt, signal, stream, counts)
    } catch (error) {
      if (signal.aborted) {
        if (signal.reason instanceof Problem) throw signal.reason
        throw new Problem(401, 'This device key was removed.')
      }
      if (error instanceof Problem && error.status === 503) this.#doubt()
      throw error
    } finally {
      clearInterval(heartbeat)
      clearTimeout(timeout)
      res.off('close', disconnect)
      signal.removeEventListener('abort', free)
      this.#requests.delete(controller)
      untrack()
      try {
        free()
        if (started !== undefined) this.#usage.add(session.person, model, counts, Math.max(0, this.#now() - started) / 1000, bot)
      } finally {
        controller.abort()
      }
    }
  }

  #streamHeaders(res: ServerResponse, status = 200): void {
    if (!res.headersSent) res.writeHead(status, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
  }

  async #answer(res: ServerResponse, clean: Record<string, unknown>, salt: string, signal: AbortSignal,
    stream: boolean, counts: Counts): Promise<void> {
    const reply = await this.#backend.chat(clean, salt, signal)
    signal.throwIfAborted()
    if (!reply.ok) {
      await reply.body?.cancel()
      if (reply.status === 503) throw unavailable()
      throw new Problem(reply.status, 'The engine could not answer this request.')
    }
    if (!stream) {
      let value: unknown
      try { value = await reply.json() } catch (error) {
        if (error instanceof TypeError && !signal.aborted) throw unavailable()
        throw new Problem(502, 'The engine sent an unreadable answer.')
      }
      signal.throwIfAborted()
      inspect(value, counts)
      json(res, reply.status, value)
      return
    }
    if (!reply.body || !reply.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')) {
      throw new Problem(502, 'The engine did not send an answer stream.')
    }
    const events = new Events(counts)
    const reader = reply.body.getReader()
    const write = async (value: Uint8Array) => {
      signal.throwIfAborted()
      this.#streamHeaders(res, reply.status)
      if (!res.write(value)) await once(res, 'drain', { signal })
    }
    try {
      for (;;) {
        const { done, value } = await reader.read().catch(() => { throw unavailable() })
        signal.throwIfAborted()
        if (done) break
        for (const frame of events.feed(value)) await write(frame)
      }
      const tail = events.finish()
      if (tail.length) await write(tail)
      if (!events.whole) throw new Problem(502, 'The engine stopped in the middle of the answer.')
      this.#streamHeaders(res, reply.status)
      res.end()
    } finally {
      void reader.cancel().catch(() => {})
    }
  }
}
