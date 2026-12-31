import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream, existsSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { freemem } from 'node:os'
import { dirname, join } from 'node:path'
import { thinkRoom } from '@app/shared'
import type { AnswerStats, Effort, EngineStatus, Fit, Gpu, Halt, InstalledEngine, InstalledModel, ModelSpec } from '@app/shared'
import type { Placed, Runnable } from '../tuning/place.ts'
import { answerLimit, effortBody, guessedBy, levelFor } from './args.ts'
import { heatOf, HeatWatch, type Thermometer } from './heat.ts'
import { kindOf, type Kind } from './kinds.ts'
import { MemoryWatch, roomToResume, type Free } from './memory.ts'
import { meant, narrow, sent } from './few.ts'
import { Prepared, sharedStart, WORTH_MS, WORTH_TOKENS } from './prepared.ts'
import { callWatch, circles, ONCE, ROUND, StillWatch, Stuck } from './still.ts'
import { processTools, type ProcessTools } from './windows.ts'
import { http, serverEvents, type Reply } from '../util/http.ts'
import { message } from '../util/text.ts'
import { isUnkept } from '../util/unkept.ts'

export interface Loadable { model: InstalledModel; shape: Runnable; sampling: ModelSpec['sampling']; hasDraftHead: boolean; /** Loads the part that sees pictures too. */ pictures?: boolean }
export interface Turn {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  reasoning_content?: string
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
  tool_call_id?: string
  /** Only in messages of the user, and only for models that see. */
  pictures?: { type: string; data: string }[]
}
export interface Call { id: string; tool: string; input: string }
export interface Answer { text: string; thinking: string; calls: Call[]; stats: AnswerStats; cut: boolean }
/** What the model may use, as JSON Schema. `room` is the longest answer besides thinking, in tokens. `exact` takes the likeliest words, without any chance in it. */
export interface Extras { bot?: boolean; tools?: { type: 'function'; function: { name: string; description: string; parameters: unknown } }[]; /** Names of tools that stay out where only little fits at once. */ spare?: ReadonlySet<string>; room?: number; exact?: boolean; /** The user's own limit for a thought, in seconds. */ seconds?: number | null; /** Only these tools stand in front of the model, and all others go through one. */ few?: ReadonlySet<string>; /** See `narrow`. */ late?: ReadonlySet<string> }

/** The way servers that speak the OpenAI language take a picture. */
export function withPictures(t: Turn): object {
  const { pictures, ...plain } = t
  return pictures?.length ? { ...plain, content: [{ type: 'text', text: t.content }, ...pictures.map((p) => ({ type: 'image_url', image_url: { url: `data:${p.type};base64,${p.data}` } }))] } : plain
}
/** What a picture of at most 1,280 dots takes in the window, about. */
export const PICTURE_TOKENS = 1_300

const HELP_LIMIT_MS = 20_000
const START_LIMIT_MS = 5 * 60_000
const CUT = 'The engine stopped in the middle of the answer.'

const NO_MEMORY = 'Your computer was almost out of memory, so the app stopped the model. You can let it carry on. Then the computer may get slow, and other programs may close. Closing programs yourself, a smaller window or a smaller model helps too.'
const tooHot = (limit: number): string => `Your graphics card was hotter than ${limit} °C for more than a minute and a half, so the app stopped the model. Let the computer cool down before you go on.`

/** The app itself stopped the model, to protect the computer. */
export class Halted extends Error {
  halt: Halt
  constructor(halt: Halt, text: string) { super(text); this.halt = halt }
}
export class ChatRestoreFailed extends Error {}
/** What the tests replace, so nobody has to fill a real memory or heat a real card. */
export interface Senses { free?: () => Free; thermometer?: () => Promise<Thermometer | null>; tickMs?: number; /** Between two looks at an answer that is silent. */ stillMs?: number; heatMs?: number; worthMs?: number; /** Whether the screen was off at some time since then, which slows many cards down. */ dark?: (since: number) => Promise<boolean> }

/** Runs one engine as a separate program, watches it, and talks to it. If it dies, the app stays. */
const COUNTS_KEPT = 4
/** So many chats the engine is trusted to hold beside the open one. What was put aside longer ago it may have dropped. */
const BEGUN_KEPT = 4

export class Engine {
  #child: ChildProcess | null = null
  #tools: ProcessTools | null = null
  #port = 0
  #key = ''
  #kind: Kind = kindOf({ engine: 'llama.cpp' })
  /** How the engine that runs was started to guess ahead. */
  guessing = 'unknown'
  /** The last few counts of the model that is loaded. The same request is counted before it is put together and again when it is sent. */
  #counted = new Map<string, number>()
  #tail: string[] = []
  #stopping = false
  /** Counts up with every stop, so a start that has no program yet hears of it too. */
  #stops = 0
  #changes = 0
  #why: Error | null = null
  /** The model the user lets carry on although memory is low. Forgotten when it is unloaded. */
  #carries: string | null = null
  #senses: Senses
  #note: (text: string) => void = () => {}
  /** The card's last temperature, or null when nothing runs on it. */
  heat: number | null = null
  #meter: Thermometer | null = null
  /** How busy the card is, of 100. Only while a model is on it, so nobody wakes it with this question. */
  async cardUse(): Promise<number | null> { return this.heat === null ? null : await this.#meter?.use?.().catch(() => null) ?? null }
  /** Overload in the settings: warn about memory, but never stop for it. */
  overload: () => boolean = () => false
  #loaded: { target: Loadable; fit: Fit; engine: InstalledEngine; placed: Placed } | null = null
  #starting: Promise<void> | null = null
  /** Tokens per second in the last longer answer of this model. */
  #pace: number | null = null
  /** Nothing was read since the model was loaded. */
  #blank = false
  /** The starts of conversations met since then: where each is kept, or null for one that is short or quickly read. `met`: in how many chats. */
  #starts = new Map<string, { name: string; tokens: number[]; met: number } | null>()
  #settings: string[] = []
  #prepared: Prepared
  #logFolder: string
  #command: (program: string, args: string[]) => { program: string; args: string[] }
  status: EngineStatus = { state: 'stopped', modelId: null, contextTokens: null, backend: null, fit: null }
  onChange: (s: EngineStatus) => void = () => {}

  /** `command` lets the tests run a stand-in instead of a real engine. */
  constructor(logFolder: string, command = (program: string, args: string[]) => ({ program, args }), senses: Senses = {}) { this.#logFolder = logFolder; this.#command = command; this.#senses = senses; this.#prepared = new Prepared(join(logFolder, 'prepared')) }

  #set(change: Partial<EngineStatus>): void {
    this.status = { ...this.status, error: undefined, ...change }
    this.onChange(this.status)
  }
  get pid(): number | null { return this.#child?.pid ?? null }
  /** Why the last start failed: only the 8 bits of the conversation were in the way. */
  get refusedBits(): boolean { return this.status.state === 'failed' && refusesBits(this.#tail) }
  ram(): number | null { return this.#child?.pid && this.#tools ? this.#tools.ramOf(this.#child.pid) : null }

  /** True when the running engine can serve this model with this window, and see pictures if needed. */
  /** The exact settings of the ready model, for temporary measurements that put it back. */
  get loadedPlan(): Parameters<Engine['start']> | null {
    if (this.status.state !== 'ready' || !this.#loaded) return null
    const { engine, target, fit, placed } = this.#loaded
    return [engine, target, fit, placed]
  }

  serves(modelId: string, contextTokens: number, pictures = false): boolean {
    return !this.#why && (!pictures || !!this.#loaded?.target.pictures) && (this.status.state === 'ready' || this.status.state === 'answering') && this.status.modelId === modelId && this.status.contextTokens === contextTokens
  }

  /** Asks a version of the engine for its help text, and refuses it when it lacks something the app needs. Nothing is loaded for that. */
  async check(engine: InstalledEngine, target: Loadable, fit: Fit, placed: Placed): Promise<void> {
    const kind = kindOf(engine), args = kind.args({ model: target.model, tuning: fit.tuning, placed, backend: engine.backend, experts: target.shape.layout.expertBytes > 0, drafts: target.hasDraftHead, draft: target.shape.draft, port: 1, fixedBytes: target.shape.kvFixedBytes, pictures: true, keepIn: '.' })
    const known = `${engine.id} ${engine.version}`, help = this.#helps.get(known) ?? await this.#help(engine)
    this.#helps.set(known, help)
    // The file with the key is added at the start, so it is asked for here as well.
    const missing = kind.lacks(kind.keyInEnvironment ? args : [...args, '--api-key-file'], help)
    if (missing.length) throw new Error(`The engine ${engine.version} doesn't know ${missing.length === 1 ? 'something' : `${missing.length} things`} the app needs (${missing.slice(0, 4).join(', ')}). It works only with a newer version of the app. Keep the engine you have.`)
  }
  #helps = new Map<string, string>()
  async #help(engine: InstalledEngine): Promise<string> {
    const program = join(engine.folder, engine.program)
    if (!existsSync(program)) throw new Error('The engine files are missing. Download the engine again in the store.')
    const run = this.#command(program, ['--help'])
    return new Promise((resolve, reject) => {
      const no = (cause?: unknown): void => reject(new Error(`The engine ${engine.version} doesn't start on this computer.`, { cause }))
      let text = ''
      const child = spawn(run.program, run.args, { cwd: dirname(program), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: HELP_LIMIT_MS })
      const keep = (b: Buffer): void => { if (text.length < 1e6) text += b.toString('utf8') }
      child.stdout.on('data', keep); child.stderr.on('data', keep)
      child.once('error', no)
      child.once('close', (code) => { if (code === 0 && text.trim()) resolve(text); else no() })
    })
  }

  async start(engine: InstalledEngine, target: Loadable, fit: Fit, placed: Placed): Promise<void> {
    const change = ++this.#changes
    if (this.#starting) await this.#starting.catch(() => {})
    if (change !== this.#changes) throw new Error('Loading was superseded.')
    if (this.#carries !== target.model.id) this.#carries = null
    await this.#end()
    if (change !== this.#changes) throw new Error('Loading was superseded.')
    this.#starting = this.#start(engine, target, fit, placed).catch((error: unknown) => {
      // What goes wrong before the program runs, such as a folder that can't be written, must not leave it starting for ever.
      if (!this.#child && this.status.state === 'starting') this.#set({ state: 'failed', error: message(error), low: null, heat: null })
      throw error
    }).finally(() => { this.#starting = null })
    return this.#starting
  }

  async #start(engine: InstalledEngine, target: Loadable, fit: Fit, placed: Placed): Promise<void> {
    const program = join(engine.folder, engine.program)
    if (!existsSync(program)) throw new Error('The engine files are missing. Download the engine again in the store.')
    this.#set({ state: 'starting', modelId: target.model.id, contextTokens: fit.tuning.contextTokens, backend: engine.backend, fit, low: null, heat: null })
    const stops = this.#stops
    this.#tools = await processTools()
    this.#port = await freePort()
    if (stops !== this.#stops) throw new Error('Loading was stopped.')
    this.#key = randomBytes(24).toString('hex')
    this.#tail = []
    this.#why = null
    this.#stopping = false
    this.#kind = kindOf(engine)
    const args = this.#kind.args({ model: target.model, tuning: fit.tuning, placed, backend: engine.backend, experts: target.shape.layout.expertBytes > 0, drafts: target.hasDraftHead, draft: target.shape.draft, port: this.#port, fixedBytes: target.shape.kvFixedBytes, pictures: target.pictures, keepIn: this.#prepared.open(), free: freemem() })
    // How much RAM is put aside for other chats differs from start to start and changes nothing in what was read.
    this.#settings = [engine.id, engine.version, ...args.filter((x, i) => !['--port', '-cram'].includes(args[i - 1]!))]
    this.guessing = guessedBy(args)
    const log = createWriteStream(join(this.#logFolder, 'engine.log'))
    log.on('error', () => {})
    const keyFile = this.#kind.keyInEnvironment ? null : join(this.#logFolder, `engine-${randomBytes(6).toString('hex')}.key`)
    if (keyFile) writeFileSync(keyFile, `${this.#key}\n`, { mode: 0o600 })
    const run = this.#command(program, keyFile ? [...args, '--api-key-file', keyFile] : args)
    const child = spawn(run.program, run.args, { cwd: dirname(program), env: { ...process.env, ...(keyFile ? {} : { LLAMA_API_KEY: this.#key }) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    this.#child = child
    const keep = (chunk: Buffer): void => { if (!this.#unkept) log.write(chunk); this.#tail.push(...chunk.toString('utf8').split(/\r?\n/).filter(Boolean)); this.#tail.splice(0, Math.max(0, this.#tail.length - 60)) }
    child.stdout!.on('data', keep)
    child.stderr!.on('data', keep)
    const gone = new Promise<never>((_, reject) => {
      child.once('error', (e) => reject(new Error(`The engine could not start: ${message(e)}`)))
      child.once('exit', (code) => {
        log.end()
        if (this.#child === child) { this.#child = null; this.heat = null }
        const error = this.#why ?? new Error(explain(code, this.#tail))
        // A model that went away by itself is unloaded too, so the user is asked again.
        if (!this.#stopping && !this.#why) this.#carries = null
        if (this.#stopping) this.#set({ state: 'stopped', modelId: null, contextTokens: null, backend: null, fit: null, low: null, heat: null })
        else this.#set({ state: 'failed', error: error.message, low: null, heat: null })
        reject(error)
      })
    })
    gone.catch(() => {})
    if (child.pid) {
      this.#tools.tie(child.pid)
      if (fit.tuning.ramLimitBytes) this.#tools.limitRam(child.pid, fit.tuning.ramLimitBytes)
    }
    const note = (text: string): void => { if (!this.#unkept) log.write(`\nApp: ${text}\n`) }
    this.#note = note
    this.#watchMemory(child, note)
    if (engine.backend !== 'cpu' && placed.placement !== 'processor' && placed.card) void this.#watchHeat(child, placed.card, note)
    try {
      await Promise.race([this.#ready(child), gone])
    } catch (error) {
      if (this.#child === child) { this.#why ??= error instanceof Error ? error : new Error(message(error)); child.kill() }
      if (!this.#stopping) this.#set({ state: 'failed', error: message(error), low: null, heat: null })
      throw error
    } finally { if (keyFile) try { rmSync(keyFile, { force: true }) } catch { /* This key opens only this one run. */ } }
    this.#loaded = { target, fit, engine, placed }
    this.#blank = true
    this.#starts.clear()
    this.#pace = null
    // On the card the file is no longer needed in RAM. Windows keeps it ready as long as nobody else wants the room.
    if (child.pid && placed.placement === 'card') this.#tools.trim(child.pid)
    this.#set({ state: 'ready' })
  }

  async #ready(child: ChildProcess): Promise<void> {
    const end = Date.now() + START_LIMIT_MS
    while (this.#child === child && Date.now() < end) {
      try {
        const r = await fetch(`http://127.0.0.1:${this.#port}/health`, { signal: AbortSignal.timeout(2_000) })
        if (r.ok) return
      } catch { /* not listening yet */ }
      await new Promise((r) => setTimeout(r, 250))
    }
    if (this.#child === child) throw new Error('The model took more than 5 minutes to load.')
  }

  /** The user knows that memory is short and wants the answer anyway. Holds for this model until it is unloaded. */
  carryOn(modelId: string): void {
    this.#carries = modelId
    if (this.status.low && this.status.modelId === modelId) this.#set({ low: { goesOn: true } })
  }

  #halt(child: ChildProcess, why: Halted, note: (text: string) => void): void {
    if (this.#child !== child || this.#stopping || this.#why) return
    note(why.message)
    this.#why = why
    child.kill()
  }

  /** Warns when memory gets short, and stops the engine before the computer freezes, unless the user lets it carry on. */
  #watchMemory(child: ChildProcess, note: (text: string) => void): void {
    const watch = new MemoryWatch()
    const every = this.#senses.tickMs ?? 500
    const timer = setInterval(() => {
      if (this.#child !== child) return clearInterval(timer)
      const free = this.#senses.free?.() ?? this.#tools!.free()
      const goesOn = this.overload() || (this.#carries !== null && this.#carries === this.status.modelId)
      const before = this.status.low
      const { low, stop } = watch.see(free)
      if (low && !before) note(`Memory is low. RAM free: ${free.ram} bytes. Can still be reserved: ${free.reservable} bytes.`)
      if (stop && !goesOn) { clearInterval(timer); return this.#halt(child, new Halted('memory', NO_MEMORY), note) }
      if (low !== !!before || (low && before!.goesOn !== goesOn)) this.#set({ low: low ? { goesOn } : null })
    }, every)
    timer.unref()
  }

  /** Receives the readings from the engine's existing temperature watch. */
  onHeat?: (degrees: number | null, limit: number) => void

  /** Reads the card's temperature while the engine runs on it, and nothing more. No setting can switch this stop off. */
  async #watchHeat(child: ChildProcess, card: Gpu, note: (text: string) => void): Promise<void> {
    const meter = await (this.#senses.thermometer?.() ?? heatOf(card)).catch(() => null)
    if (this.#child !== child) return meter?.close()
    const limit = meter?.limit ?? null
    if (!meter || limit === null) return this.#set({ heat: { watched: false, hot: false, limit: 0, from: 'default' } })
    this.#meter = meter
    const watch = new HeatWatch(limit)
    const look = async (): Promise<void> => {
      const degrees = await meter.read().catch(() => null)
      if (this.#child !== child) return meter.close()
      this.heat = degrees
      this.onHeat?.(degrees, limit)
      const { watched, hot, stop } = watch.see(degrees)
      if (stop) { this.#halt(child, new Halted('heat', tooHot(limit)), note); return meter.close() }
      const h = this.status.heat
      if (!h || h.watched !== watched || h.hot !== hot) this.#set({ heat: { watched, hot, limit, from: meter.from } })
      setTimeout(() => void look(), this.#senses.heatMs ?? 3_000).unref()
    }
    await look()
  }

  /** Unloads the model. */
  async stop(): Promise<void> { this.#carries = null; this.#changes++; this.#stops++; await this.#end() }

  async pictureBreak(): Promise<((heatStopped: boolean, stillWanted: (modelId: string) => boolean) => Promise<void>) | undefined> {
    const plan = this.loadedPlan
    const wasHot = this.status.heat?.hot
    const change = this.#changes + 1
    if (this.status.state !== 'stopped') await this.stop()
    if (!plan) return
    let used = false
    const [engine, { model }, { tuning }, { card, placement, memory }] = plan
    const wanted = (check: (id: string) => boolean) => this.#changes === change && this.status.state === 'stopped' && check(model.id)
    return async (heatStopped, stillWanted) => {
      if (used) return
      used = true
      if (!wanted(stillWanted)) return
      if (card && placement !== 'processor' && engine.backend !== 'cpu') {
        const meter = await (this.#senses.thermometer?.() ?? heatOf(card)).catch(() => null)
        const degrees = await meter?.read().catch(() => null) ?? null
        meter?.close()
        if (!wanted(stillWanted)) return
        if (degrees === null ? heatStopped || wasHot : meter && degrees > meter.limit) {
          throw new Halted('heat', 'The chat model stayed unloaded because the graphics card needs to cool down.')
        }
      }
      const tools = this.#tools ?? await processTools()
      if (!wanted(stillWanted)) return
      const free = this.#senses.free?.() ?? tools.free()
      const shared = card?.shared ? memory.modelOnCard + memory.contextOnCard + memory.workOnCard : 0
      const commit = memory.contextInRam + shared
      if (!roomToResume(free, Math.min(memory.modelInRam, tuning.ramLimitBytes ?? Infinity) + commit, commit)) {
        throw new Halted('memory', 'The chat model stayed unloaded because there is too little free memory.')
      }
      await this.start(...plan)
    }
  }

  async #end(): Promise<void> {
    const child = this.#child
    this.#loaded = null
    this.#counted.clear()
    this.#begun.clear()
    if (!child) { if (this.status.state !== 'stopped') this.#set({ state: 'stopped', modelId: null, contextTokens: null, backend: null, fit: null, low: null, heat: null }); return }
    this.#stopping = true
    const ended = new Promise<void>((r) => child.once('exit', () => r()))
    child.kill()
    const hard = setTimeout(() => child.kill('SIGKILL'), 8_000)
    await ended
    clearTimeout(hard)
  }

  async #post(path: string, body: unknown, signal?: AbortSignal): Promise<Reply> {
    const r = await http(`http://127.0.0.1:${this.#port}${path}`, { headers: { authorization: `Bearer ${this.#key}` }, body, signal })
    if (r.status !== 200) {
      const text = await r.text()
      let detail = text.slice(0, 300)
      try { detail = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? detail } catch { /* not JSON */ }
      throw new Error(`The model refused the request: ${detail}`)
    }
    return r
  }

  /** How far the engine is with what it does right now, or null when it can't say. */
  async #where(): Promise<{ at: string; writing: boolean } | null> {
    const r = await fetch(`http://127.0.0.1:${this.#port}/slots`, { headers: { authorization: `Bearer ${this.#key}` }, signal: AbortSignal.timeout(4_000) })
    if (!r.ok) return null
    const slot = ((await r.json()) as { is_processing?: boolean; id_task?: number; n_prompt_tokens_processed?: number; next_token?: { n_decoded?: number } | { n_decoded?: number }[] }[]).find((s) => s.is_processing)
    if (!slot) return null
    const next = Array.isArray(slot.next_token) ? slot.next_token[0] : slot.next_token, written = next?.n_decoded ?? 0
    return { at: `${slot.id_task} ${slot.n_prompt_tokens_processed} ${written}`, writing: written > 0 }
  }
  /** Ends an engine that no longer moves and starts it again just as it was. */
  async #afresh(signal: AbortSignal): Promise<void> {
    const l = this.#loaded
    if (!l) throw new Error(CUT)
    this.#note('The engine stood still in the middle of an answer, so it was started anew.')
    await this.start(l.engine, l.target, l.fit, l.placed)
    signal.throwIfAborted()
    this.#set({ state: 'answering' })
  }

  async count(all: Turn[], asked: Extras = {}): Promise<number> {
    const less = asked.few && asked.tools ? narrow(asked.tools, asked.few, asked.late) : null, extras = less ? { ...asked, tools: less.tools } : asked, turns = less ? sent(all, less.behind) : all
    const body = { messages: turns.map(({ pictures: _, ...t }) => t), ...(extras.tools ? { tools: extras.tools } : {}) }
    const pictures = turns.reduce((n, t) => n + (t.pictures?.length ?? 0), 0), same = `${pictures} ${JSON.stringify(body)}`
    let tokens = this.#counted.get(same)
    if (tokens === undefined) {
      const ask = async <T>(path: string, what: unknown): Promise<T> => (await this.#post(path, what)).json<T>()
      tokens = (this.#kind.counts ? (await ask<{ input_tokens: number }>('/v1/chat/completions/input_tokens', body)).input_tokens
        : (await ask<{ tokens: number[] }>('/tokenize', { content: (await ask<{ prompt: string }>('/apply-template', body)).prompt, add_special: true, parse_special: true })).tokens.length) + PICTURE_TOKENS * pictures
      if (this.#counted.size >= COUNTS_KEPT) this.#counted.delete(this.#counted.keys().next().value!)
      this.#counted.set(same, tokens)
    }
    return tokens
  }

  /** The beginnings of the chats that were read last, the newest at the end. */
  #begun = new Set<string>()
  /**
   * Whether this chat begins in a way the engine has not read yet: a new one, one from before, or one whose notes just took the place of what was said. Then it shares nothing but the
   * instructions with what the engine holds. What it has read stays with the engine, also while another chat is open.
   */
  #unread(turns: Turn[], extras: Extras): boolean {
    if (!extras.tools?.length || turns[0]?.role !== 'system' || turns[1]?.role !== 'user') return false
    const begins = createHash('sha256').update(JSON.stringify([turns[0].content, extras.tools, turns[1].content])).digest('hex')
    const known = this.#begun.delete(begins)
    if (this.#begun.size >= BEGUN_KEPT) this.#begun.delete(this.#begun.values().next().value!)
    this.#begun.add(begins)
    return !known || turns.length === 2
  }
  /**
   * The first request after loading and of every chat that begins anew: takes the fixed start from the disk, or reads it and keeps it there for the next time.
   * The engine keeps only the newest states of a chat to go back to. After a few steps the one behind the start is gone, and a new chat would read everything again.
   * When anything goes wrong, the request itself reads everything as usual.
   */
  async #ahead(turns: Turn[], effort: Effort, extras: Extras, signal: AbortSignal): Promise<void> {
    const { target } = this.#loaded!, blank = this.#blank
    this.#blank = false
    const [first] = turns
    if (first?.role !== 'system') return
    let name = ''
    try {
      const ask = async <T>(path: string, body: unknown): Promise<T> => (await this.#post(path, body, signal)).json<T>()
      const { max_tokens: _, ...how } = { max_tokens: 0, ...effortBody(effort, target.shape, target.sampling) }
      const same = createHash('sha256').update(JSON.stringify([first.content, extras.tools ?? null, how])).digest('hex')
      let start = this.#starts.get(same)
      if (start === null) return
      if (!start) {
        const cut = async (text: string): Promise<number[]> => {
          const { prompt } = await ask<{ prompt: string }>('/apply-template', { messages: [first, { role: 'user', content: text }], ...(extras.tools ? { tools: extras.tools, parallel_tool_calls: true } : {}), ...how })
          return (await ask<{ tokens: number[] }>('/tokenize', { content: prompt, add_special: true, parse_special: true })).tokens
        }
        const tokens = sharedStart(await cut('Alpha'), await cut('9 zebras'))
        if (tokens.length < WORTH_TOKENS) { this.#starts.set(same, null); return }
        start = { name: this.#prepared.name(target.model.files, this.#settings, tokens), tokens, met: 0 }
        this.#starts.set(same, start)
      }
      start.met++
      name = start.name
      const { tokens } = start
      if (this.#prepared.has(name)) {
        // Taking a state back throws away what the engine holds. Something else in between makes it put the chat before aside, for when the user returns to it.
        if (!blank) await ask('/completion', { prompt: tokens.slice(0, 1), n_predict: 0, cache_prompt: true })
        const r = await ask<{ n_restored: number }>('/slots/0?action=restore', { filename: name })
        if (r.n_restored !== tokens.length) throw new Error(`The kept start has ${r.n_restored} tokens instead of ${tokens.length}.`)
      } else if (blank || start.met > 1) {
        // Each folder has a start of its own, and most are met once. A file is made for one that comes back.
        const began = performance.now(), { timings } = await ask<{ timings?: { prompt_n?: number } }>('/completion', { prompt: tokens, n_predict: 0, cache_prompt: true, ...(blank ? { id_slot: 0 } : {}) })
        // The engine still had most of it, so this says nothing about how long it takes.
        if ((timings?.prompt_n ?? tokens.length) < tokens.length / 2) return
        if (performance.now() - began < (this.#senses.worthMs ?? WORTH_MS)) { this.#starts.set(same, null); return }
        const r = await ask<{ n_saved: number }>('/slots/0?action=save', { filename: name })
        if (r.n_saved !== tokens.length) throw new Error(`The start was kept with ${r.n_saved} tokens instead of ${tokens.length}.`)
      }
      if (this.#prepared.has(name)) this.#prepared.used(name)
    } catch (error) {
      if (name) this.#prepared.forget(name)
      if (signal.aborted || this.#why) throw error
      this.#note(`The start of the conversation could not be kept or taken back: ${message(error)}`)
    }
  }
  /** So many answers of chats that aren't kept are being written. Until they are through the log rests, because an engine may quote what it could not read. */
  #unkept = 0
  /** Answers a conversation, piece by piece. Stopping keeps what was written. */
  async chat(...all: Parameters<Engine['answer']>): Promise<Answer> {
    if (!isUnkept()) return this.answer(...all)
    this.#unkept++
    // The last lines come a moment after the answer.
    try { return await this.answer(...all) } finally { setTimeout(() => { this.#unkept-- }, 2_000).unref() }
  }
  /** Only for `chat`. */
  async answer(turns: Turn[], effort: Effort, onDelta: (d: { text?: string; thinking?: string }) => void, signal: AbortSignal, extras: Extras = {}): Promise<Answer> {
    const { few, late, ...rest } = extras
    if (!few || !extras.tools) return this.#answer(turns, effort, onDelta, signal, rest)
    const { tools, behind } = narrow(extras.tools, few, late), answer = await this.#answer(sent(turns, behind), effort, onDelta, signal, { ...rest, tools })
    return { ...answer, calls: meant(answer.calls, behind) }
  }
  async #answer(turns: Turn[], effort: Effort, onDelta: (d: { text?: string; thinking?: string }) => void, signal: AbortSignal, extras: Extras): Promise<Answer> {
    if (!this.#loaded) throw new Error('No model is running.')
    const { target, fit, engine } = this.#loaded, { efforts, think } = target.shape, level = levelFor(effort, efforts)
    const started = Date.now()
    this.#set({ state: 'answering' })
    let text = '', thinking = '', finish: string | null = null
    const calls: Call[] = []
    /** The tokens of the whole request. One engine only says how many of them it read anew. */
    let whole = 0
    let timings: Record<string, number> = {}
    // The limit in tokens goes by the speed of this computer. When that breaks down in the middle, the clock ends the thought.
    const late = new AbortController(), seconds = level === 'off' ? null : extras.seconds
    let clock: NodeJS.Timeout | undefined, hurried = 0
    const hear = async (body: object, stop: AbortSignal, sign: () => void, round: () => never): Promise<void> => {
      const r = await this.#post('/v1/chat/completions', body, stop), tooLong = callWatch(extras.tools)
      let looked = 6_000
      for await (const data of serverEvents(r.body)) {
        if (data === '[DONE]') break
        sign()
        const chunk = JSON.parse(data) as { error?: { message?: string }; timings?: Record<string, number>; choices?: { finish_reason?: string | null; delta?: { content?: string | null; reasoning_content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[] }
        if (chunk.error) throw new Error(chunk.error.message ?? 'The model stopped with an error.')
        if (chunk.timings) timings = chunk.timings
        const c = chunk.choices?.[0]
        if (c?.finish_reason) finish = c.finish_reason
        for (const piece of c?.delta?.tool_calls ?? []) {
          clearTimeout(clock)
          const call = (calls[piece.index ?? 0] ??= { id: '', tool: '', input: '' })
          call.id ||= piece.id ?? ''
          call.tool += piece.function?.name ?? ''
          call.input += piece.function?.arguments ?? ''
          if (tooLong(call)) round()
        }
        const t = c?.delta?.content || undefined, h = c?.delta?.reasoning_content || undefined
        if (!t && !h) continue
        if (t) clearTimeout(clock)
        else if (seconds && !clock) clock = setTimeout(() => late.abort(), seconds * 2_000)
        text += t ?? ''
        thinking += h ?? ''
        onDelta({ text: t, thinking: h })
        // A text may repeat itself because somebody wants it so. A thought that does goes nowhere.
        if (h && thinking.length > looked) { looked = thinking.length + 1_000; if (circles(thinking, 6_000)) round() }
      }
      // Without a finish reason the engine went away in the middle of a sentence.
      if (!finish) throw new Error(CUT)
    }
    /** The same with a watch on it, so an engine that stands still and a model that goes round in circles are noticed. */
    const watched = async (stop: AbortSignal, run: (stop: AbortSignal, sign: () => void, round: () => never) => Promise<void>): Promise<void> => {
      // One part of a text takes as long as this computer reads. Six times that, and it isn't reading any more.
      const every = this.#senses.stillMs ?? 1_500, part = fit.tuning.batchTokens / Math.max(1, fit.speed.read) * 6_000
      const broken = new AbortController()
      const watch = new StillWatch(() => this.#where(), () => broken.abort(new Stuck('still')), every, engine.engine === 'llama.cpp' ? 40 : 200, Math.min(200, Math.max(14, Math.ceil(part / every))))
      try { await run(AbortSignal.any([stop, broken.signal]), () => watch.sign(), () => { const e = new Stuck('circles'); broken.abort(e); throw e }) } catch (error) {
        throw broken.signal.aborted && !stop.aborted ? broken.signal.reason : error
      } finally { watch.end() }
    }
    const listen = (body: object, stop: AbortSignal): Promise<void> => watched(stop, (s, sign, round) => hear(body, s, sign, round))
    try {
      // Asked first in any case, because it remembers this beginning.
      const unread = this.#unread(turns, extras)
      if (this.#blank || unread) await watched(signal, (stop) => this.#ahead(turns, effort, extras, stop)).catch(async (error: unknown) => { if (!(error instanceof Stuck) || signal.aborted) throw error; await this.#afresh(signal) })
      const request = async (list: Turn[], at: Effort, most: number): Promise<object> => ({
        messages: list.map(withPictures), ...(extras.tools ? { tools: extras.tools, parallel_tool_calls: true } : {}), stream: true, cache_prompt: true, max_tokens: answerLimit(most, fit.tuning.contextTokens - (whole = await this.count(list, extras)), extras.room),
        ...effortBody(at, target.shape, target.sampling, { most, tools: !!extras.tools }), ...(extras.exact ? { temperature: 0 } : {}),
      })
      const first = await request(turns, level, thinkRoom(level, { think, seconds, write: this.#pace ?? fit.speed.write }))
      try { await listen(first, seconds ? AbortSignal.any([signal, late.signal]) : signal) } catch (error) {
        if (error instanceof Stuck && !signal.aborted && !this.#why) {
          const { how } = error
          clearTimeout(clock)
          if (how === 'still') await this.#afresh(signal); else this.#note('The model wrote the same thing over and over, so it was asked once more.')
          // What is on the screen stays there. The rest of it comes when the user lets it carry on.
          if (text && how === 'still') throw new Error(CUT, { cause: error })
          calls.length = 0; finish = null; if (thinking) thinking += '\n\n'
          await listen(how === 'still' ? await request(turns, level, thinkRoom(level, { think, seconds, write: this.#pace ?? fit.speed.write })) : await request(withNote(turns, ONCE), thinking ? efforts[0]! : level, thinking ? 0 : thinkRoom(level, { think, seconds, write: this.#pace ?? fit.speed.write })), signal)
        } else if (!late.signal.aborted || signal.aborted || this.#why || text || calls.length) throw error
        else {
          this.#note(`The model thought for more than ${seconds! * 2} seconds, so it was asked for the answer.`)
          hurried = Math.max(1, Math.round(thinking.length / 3.6))
          const so = thinking; thinking = `${so}\n\n`; finish = null
          await listen(await request(hurry(turns, so), efforts[0]!, 0), signal)
        }
      }
    } catch (error) {
      if (signal.aborted) throw error
      if (this.#why) throw this.#why
      // Twice in one answer: the engine is made ready for the next question all the same.
      if (error instanceof Stuck) { if (error.how === 'still') await this.#afresh(signal).catch(() => {}); throw new Error(error.how === 'still' ? CUT : ROUND, { cause: error }) }
      if (message(error) !== CUT && (error as { code?: string }).code !== 'ECONNRESET') throw error
      throw new Error(CUT)
    } finally {
      clearTimeout(clock)
      if (this.status.state === 'answering') this.#set({ state: 'ready' })
    }
    const dark = await this.#senses.dark?.(started) ?? false
    if (!dark && (timings.predicted_n ?? 0) >= 60 && timings.predicted_per_second) this.#pace = timings.predicted_per_second
    const stats: AnswerStats = {
      readTokens: timings.prompt_n ?? 0, cachedTokens: timings.cache_n ?? (this.#kind.counts ? 0 : Math.max(0, whole - (timings.prompt_n ?? whole))), writtenTokens: (timings.predicted_n ?? 0) + hurried,
      readPerSecond: Math.round(timings.prompt_per_second ?? 0), writePerSecond: Math.round((timings.predicted_per_second ?? 0) * 10) / 10, seconds: (Date.now() - started) / 1000, ...(hurried ? { hurried: true as const } : {}), ...(dark ? { dark: true as const } : {}),
    }
    return { text, thinking, calls: calls.filter((c) => c?.tool), stats, cut: finish === 'length' }
  }
}

/** The same conversation for a model that thought for too long: it sees the end of its own thoughts and is asked for the answer. */
export function hurry(turns: Turn[], thought: string): Turn[] {
  const note = `(This note comes from the app. You have thought about this for long enough.${thought.trim() ? ` The end of your thoughts so far:\n${thought.trim().slice(-3_000)}\n` : ''} Now give your answer, or make the call you need, without thinking any further.)`
  return withNote(turns, note)
}
/** A note of the app behind the last message, where the model reads it before it answers. */
function withNote(turns: Turn[], note: string): Turn[] {
  const last = turns.at(-1)
  return last?.role === 'user' ? [...turns.slice(0, -1), { ...last, content: `${last.content}\n\n${note}` }] : [...turns, { role: 'user', content: note }]
}

/** The engine can't keep this model's conversation at fewer bits. */
const refusesBits = (tail: string[]): boolean => /quantized [KV] cache was requested|[KV] cache type \S+ with block size/i.test(tail.join('\n'))
/** Turns the last lines of the engine's log into a sentence the user can act on. */
export function explain(code: number | null, tail: string[]): string {
  const log = tail.join('\n')
  if (/out of memory|failed to allocate|unable to allocate|ErrorOutOfDeviceMemory|bad_alloc/i.test(log)) return 'The model did not fit in memory. Choose a smaller window or model, or close other programs.'
  if (/unknown model architecture/i.test(log)) return 'This engine is too old for this model. Update the engine in the store.'
  if (/failed to (load|open)|invalid magic|tensor .* (not found|out of)|corrupt/i.test(log)) return 'The model file could not be read. It may be damaged: download it again.'
  if (/couldn't bind|address already in use/i.test(log)) return 'The engine could not open its local port. Try again.'
  return `The engine stopped unexpectedly (code ${code ?? 'unknown'}). The details are in the engine log.`
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)) })
  })
}
