import { cleanSpeech, heardNothing, plainMarks } from '../talk/heard.ts'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join } from 'node:path'
import type { InstalledEngine, VoiceSettings } from '@app/shared'
import { explain, freePort } from '../engine/engine.ts'
import { processTools } from '../engine/windows.ts'
import { message } from '../util/text.ts'
import { level, RATE, wav } from './sound.ts'

export interface SpeechPlan { engine: InstalledEngine; /** The model, and the part that hears. */ files: [string, string]; bytes: number; where: VoiceSettings['where']; rawLanguage?: boolean; hints?: boolean; maxSeconds?: number }
export type Command = (program: string, args: string[]) => { program: string; args: string[] }

/** Room for the longest piece of sound, about 13 tokens per second, and its words. */
const WINDOW = 4_096

/** Auto locks after two matching, substantial observations. */
export class SpeechLanguage {
  #last = ''
  value: string
  constructor(value: string) { this.value = value }
  heard(language: string, sound: Int16Array, text: string): void {
    if (this.value !== 'auto' || sound.length < 4 * RATE || (text.match(/\p{L}/gu)?.length ?? 0) < 20) return
    const name = language.trim().toLowerCase()
    if (!/^[\p{L}][\p{L}\s-]{0,39}$/u.test(name) || name === 'none' || name === 'unknown') return
    if (this.#last === name) this.value = name
    this.#last = name
  }
}
const START_LIMIT_MS = 90_000
export const speechMemory = (bytes: number): number => Math.ceil(bytes * 1.2 + 1.2e9)

export function speechArgs(plan: SpeechPlan, port: number): string[] {
  const place = plan.where === 'card' ? ['-ngl', '99'] : ['-ngl', '0', '--device', 'none', '--no-mmproj-offload']
  // Half of the threads are about the real cores. More would only slow down the language model next to it.
  const threads = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2)))
  return ['-m', plan.files[0], '--mmproj', plan.files[1], '-c', String(WINDOW), '-np', '1', '--jinja', ...(plan.rawLanguage ? ['--skip-chat-parsing'] : []), '--host', '127.0.0.1', '--port', String(port), '--no-webui', '--no-slots', '--offline', '-cram', '0', '-lm', 'mmap', '-fit', 'off', '-t', String(threads), ...place]
}

/** Runs the speech model as a program of its own, next to the language model. It goes away when nobody has spoken for a while. */
export class Speech {
  #child: ChildProcess | null = null
  #port = 0
  #key = ''
  #running: { of: string; ready: Promise<void> } | null = null
  #idle: NodeJS.Timeout | null = null
  #busy = 0
  #command: Command
  #idleMs: number
  constructor(command: Command = (program, args) => ({ program, args }), idleMs = 3 * 60_000) { this.#command = command; this.#idleMs = idleMs }
  get pid(): number | null { return this.#child?.pid ?? null }

  /** Loads the model, unless it is there already. */
  async start(plan: SpeechPlan): Promise<void> {
    const of = JSON.stringify(plan)
    if (this.#running?.of !== of) {
      await this.stop()
      // Someone else may have started it in the meantime.
      if (this.#running?.of !== of) {
        const run = { of, ready: this.#start(plan) }
        this.#running = run
        run.ready.catch(() => { if (this.#running === run) this.#running = null })
      }
    }
    await this.#running!.ready
    this.#rest()
  }

  async #start(plan: SpeechPlan): Promise<void> {
    const program = join(plan.engine.folder, plan.engine.program)
    if (!existsSync(program)) throw new Error('The engine files are missing. Download the engine again in the store.')
    const tools = await processTools()
    const need = speechMemory(plan.bytes)
    const free = tools.free()
    if (plan.where === 'processor' && (free.ram < need || free.reservable < need)) throw new Error('There is not enough free memory to listen right now. Close other programs, or choose a smaller speech model.')
    this.#port = await freePort()
    this.#key = randomBytes(24).toString('hex')
    const run = this.#command(program, speechArgs(plan, this.#port))
    const child = spawn(run.program, run.args, { cwd: dirname(program), env: { ...process.env, LLAMA_API_KEY: this.#key }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    this.#child = child
    const tail: string[] = []
    const keep = (c: Buffer): void => { tail.push(...c.toString('utf8').split(/\r?\n/).filter(Boolean)); tail.splice(0, Math.max(0, tail.length - 60)) }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    const gone = new Promise<never>((_, reject) => {
      child.once('error', (e) => { if (this.#child === child) { this.#child = null; this.#running = null } reject(new Error(`The engine could not start: ${message(e)}`)) })
      child.once('exit', (code) => { if (this.#child === child) { this.#child = null; this.#running = null } reject(new Error(explain(code, tail))) })
    })
    gone.catch(() => {})
    if (child.pid) tools.tie(child.pid)
    await Promise.race([this.#ready(child), gone]).catch((e: unknown) => { child.kill(); throw e })
  }
  async #ready(child: ChildProcess): Promise<void> {
    for (const end = Date.now() + START_LIMIT_MS; this.#child === child && Date.now() < end;) {
      try { if ((await fetch(`http://127.0.0.1:${this.#port}/health`, { signal: AbortSignal.timeout(2_000) })).ok) return } catch { /* not listening yet */ }
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('The speech model took too long to load.')
  }

  /** The words in one piece of sound. */
  async words(sound: Int16Array, language: string | SpeechLanguage, expect: string, signal: AbortSignal): Promise<string> {
    const form = new FormData()
    form.set('file', new Blob([new Uint8Array(wav(level(sound)))], { type: 'audio/wav' }), 'speech.wav')
    form.set('temperature', '0')
    // Nobody speaks faster than this. It ends a model that repeats itself for ever.
    form.set('max_tokens', String(64 + Math.ceil(sound.length / RATE) * 20))
    const chosen = typeof language === 'string' ? language : language.value
    if (chosen !== 'auto') form.set('language', chosen)
    if (expect.trim()) form.set('prompt', expect.trim())
    this.#busy++
    try {
      const r = await fetch(`http://127.0.0.1:${this.#port}/v1/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${this.#key}` }, body: form, signal }).catch(async (e: unknown) => { signal.throwIfAborted(); await this.stop(); throw new Error('The speech model stopped. Try again.', { cause: e }) })
      if (r.status === 404) throw new Error('Your engine is too old to listen. Update it in the store.')
      if (!r.ok) throw new Error(`The speech model could not read the sound: ${(await r.text()).slice(0, 200)}`)
      const { text, language: detected } = (await r.json()) as { text?: string; language?: string }
      const prefix = /^\s*language ([^<\n]{1,40})(?:<asr_text>|\n)/i.exec(text ?? '')
      const words = (text ?? '').slice(prefix?.[0].length ?? 0).replaceAll('<asr_text>', '').trim()
      // A noise, or our own list of names given back: nobody said that. It goes no further, neither to a chat nor to where one types.
      if (/^language none$/i.test(words) || heardNothing(words, expect.split(', '))) return ''
      if (typeof language !== 'string') language.heard(detected ?? prefix?.[1] ?? '', sound, words)
      return cleanSpeech(plainMarks(words))
    } finally { this.#busy--; this.#rest() }
  }

  #rest(): void {
    if (this.#idle) clearTimeout(this.#idle)
    this.#idle = setTimeout(() => { if (!this.#busy) void this.stop() }, this.#idleMs)
    this.#idle.unref()
  }
  async stop(): Promise<void> {
    if (this.#idle) clearTimeout(this.#idle)
    // One that is just being started has no program yet.
    const starting = this.#running
    this.#running = null
    if (starting && !this.#child) await starting.ready.catch(() => {})
    const child = this.#child
    this.#child = null
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const ended = new Promise<void>((r) => child.once('exit', () => r()))
    child.kill()
    const hard = setTimeout(() => child.kill('SIGKILL'), 5_000)
    await ended
    clearTimeout(hard)
  }
}
