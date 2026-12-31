import type { Settings } from './settings.ts'
import { object, Problem } from './settings.ts'
import type { Counts } from './usage.ts'

export const unavailable = () => new Problem(503, "The model on the company's server isn't running.")

/** What is known of a model: how much it can read at once, and whether it sees pictures. */
export interface About { context?: number; sees?: boolean }
export interface Snapshot { models: string[]; slots: number; about?: Record<string, About> }
export interface Backend {
  probe(): Promise<Snapshot>
  chat(payload: Record<string, unknown>, salt: string, signal: AbortSignal): Promise<Response>
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function engine(config: Settings['engine']): Backend {
  const headers: Record<string, string> = {}
  if (config.key) headers.authorization = 'Bearer ' + config.key
  const request = async (path: string): Promise<Response> => {
    const reply = await fetch(config.address + path, { headers, redirect: 'error', signal: AbortSignal.timeout(4_000) })
    if (!reply.ok) {
      await reply.body?.cancel()
      throw unavailable()
    }
    return reply
  }
  const get = async (path: string): Promise<unknown> => (await request(path)).json()
  return {
    async probe() {
      if (config.kind !== 'other') await (await request('/health')).body?.cancel()
      const result = await get('/v1/models')
      const about: Record<string, About> = Object.create(null)
      const models = object(result) && Array.isArray(result.data) ? result.data.flatMap(entry => {
        if (!object(entry) || typeof entry.id !== 'string' || !/^[!-~]{1,300}$/.test(entry.id)) return []
        about[entry.id] = positive(entry.max_model_len) ? { context: entry.max_model_len } : {}
        return [entry.id]
      }) : []
      if (!models.length) throw unavailable()
      let slots = config.atOnce ?? (config.kind === 'vllm' ? 16 : 1)
      if (config.kind === 'llama.cpp') {
        try {
          const props = await get('/props')
          if (object(props)) {
            if (config.atOnce === undefined && positive(props.total_slots)) slots = props.total_slots
            const usual = props.default_generation_settings, context = object(usual) && positive(usual.n_ctx) ? usual.n_ctx : undefined
            const sees = object(props.modalities) && props.modalities.vision === true
            for (const id of models) about[id] = { ...about[id], ...(context ? { context } : {}), ...(sees ? { sees } : {}) }
          }
        } catch { /* Use one slot. */ }
      }
      return { models: [...new Set(models)], slots, about }
    },
    async chat(payload, salt, signal) {
      try {
        return await fetch(config.address + '/v1/chat/completions', {
          method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
          redirect: 'error', signal,
          body: JSON.stringify(config.kind === 'vllm' ? { ...payload, cache_salt: salt } : payload),
        })
      } catch {
        if (signal.aborted) throw signal.reason
        throw unavailable()
      }
    },
  }
}

export function inspect(value: unknown, counts: Counts): void {
  if (!object(value)) return
  if (value.error != null) throw new Problem(502, 'The engine could not finish the answer.')
  if (!object(value.usage)) return
  const { prompt_tokens, completion_tokens } = value.usage
  if (typeof prompt_tokens === 'number' && Number.isSafeInteger(prompt_tokens) && prompt_tokens >= 0) counts.read = prompt_tokens
  if (typeof completion_tokens === 'number' && Number.isSafeInteger(completion_tokens) && completion_tokens >= 0) counts.written = completion_tokens
}

export class Events {
  #parts: Uint8Array[] = []
  #size = 0
  #lineLength = 0
  #last = 0
  #counts: Counts
  /** The engine said itself that the answer is over. A connection that only closes doesn't. */
  whole = false

  constructor(counts: Counts) { this.#counts = counts }

  *feed(bytes: Uint8Array): Iterable<Buffer> {
    let start = 0
    let cursor = 0
    for (let end = bytes.indexOf(10); end >= 0; end = bytes.indexOf(10, cursor)) {
      this.#lineLength += end - cursor
      if (end > cursor) this.#last = bytes[end - 1]!
      cursor = end + 1
      if (this.#lineLength === 0 || (this.#lineLength === 1 && this.#last === 13)) {
        this.#append(bytes.subarray(start, cursor))
        start = cursor
        yield this.finish()
      }
      this.#lineLength = 0
    }
    this.#lineLength += bytes.length - cursor
    if (bytes.length > cursor) this.#last = bytes[bytes.length - 1]!
    this.#append(bytes.subarray(start))
  }

  #append(bytes: Uint8Array): void {
    if (!bytes.length) return
    this.#size += bytes.length
    if (this.#size > 32 * 1024 * 1024) throw new Problem(502, 'The engine sent an answer event that was too large.')
    this.#parts.push(bytes)
  }

  finish(): Buffer {
    const frame = Buffer.concat(this.#parts, this.#size)
    this.#parts = []
    this.#size = 0
    const lines = frame.toString('utf8').split(/\r?\n/)
    if (lines.some(line => /^event: ?error\s*$/.test(line))) throw new Problem(502, 'The engine could not finish the answer.')
    const data = lines.filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).replace(/^ /, '')).join('\n')
    if (data === '[DONE]') this.whole = true
    else if (data) {
      let value: unknown
      try { value = JSON.parse(data) } catch { throw new Problem(502, 'The engine sent an unreadable answer.') }
      inspect(value, this.#counts)
      const choice: unknown = object(value) && Array.isArray(value.choices) ? value.choices[0] : undefined
      if (object(choice) && choice.finish_reason != null) this.whole = true
    }
    return frame
  }
}
