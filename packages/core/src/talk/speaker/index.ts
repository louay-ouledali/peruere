import { fork, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Speaker, SpeakerFiles } from '../speaker.ts'
import type { NameFiles } from './name.ts'
import type { Ask, Reply } from './program.ts'

const START_MS = 60_000, SAY_MS = 60_000, HEAR_MS = 10_000, LATE = 'The voice took too long.'
type Plain<T> = T extends unknown ? Omit<T, 'id'> : never
interface Waiting { done: (r: Reply) => void; fail: (e: Error) => void }

/** One program: the voice or the ear. It gets none of the user's settings and keys, and may only read its own files. */
class Program {
  #child: ChildProcess
  #waiting = new Map<number, Waiting>()
  #next = 0
  #why = 'The voice stopped by itself. Start the talk again.'
  constructor(file: string, files: string[], onGone: () => void) {
    const { SystemRoot, PATH } = process.env
    this.#child = fork(file, [], {
      env: { ...(SystemRoot ? { SystemRoot } : {}), ...(PATH ? { PATH } : {}), ELECTRON_RUN_AS_NODE: '1' }, serialization: 'json', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
      execArgv: ['--permission', '--allow-addons', ...[...files, ...programIn(file).map((d) => path.join(d, '*'))].map((f) => `--allow-fs-read=${f}`)],
    } as Parameters<typeof fork>[2])
    this.#child.on('message', (r) => { const reply = r as Reply, w = this.#waiting.get(reply.id); if (reply.problem === undefined) w?.done(reply); else w?.fail(new Error(reply.problem)) })
    const gone = (): void => { for (const w of [...this.#waiting.values()]) w.fail(new Error(this.#why)); onGone() }
    this.#child.once('error', gone)
    this.#child.once('exit', gone)
  }
  get pid(): number | null { return this.#child.pid ?? null }

  ask(ask: Plain<Ask>, limitMs: number, late: string, signal?: AbortSignal): Promise<Reply> {
    return new Promise((resolve, reject) => {
      if (!this.#child.connected) { reject(new Error('The voice isn\'t running.')); return }
      const id = this.#next++
      const end = (): void => { clearTimeout(timer); signal?.removeEventListener('abort', stop); this.#waiting.delete(id) }
      const fail = (e: Error): void => { end(); reject(e) }
      const stop = (): void => fail(signal!.reason as Error)
      const timer = setTimeout(() => fail(new Error(late)), limitMs)
      signal?.addEventListener('abort', stop, { once: true })
      this.#waiting.set(id, { done: (r) => { end(); resolve(r) }, fail })
      this.#child.send({ id, ...ask } as Ask, (e) => { if (e) fail(new Error('The voice isn\'t running.')) })
    })
  }
  async stop(): Promise<void> {
    this.#why = 'The voice was stopped.'
    if (this.#child.exitCode !== null || this.#child.signalCode !== null) return
    const over = new Promise<void>((r) => { this.#child.once('exit', () => r()) })
    this.#child.kill('SIGKILL')
    await Promise.race([over, new Promise<void>((r) => { setTimeout(r, 5_000).unref() })])
  }
}

interface Running { of: string; voice: Program; ears: Program | null; ready: Promise<unknown> }

/** The voice and the ear, each in a program of its own, so the ear hears on while the voice calculates. */
export class VoiceProgram implements Speaker {
  #file: string
  #running: Running | null = null
  /** Sentences are spoken one after the other. Only one piece at a time goes to the program, so those nobody wants any more never reach it. */
  #line: Promise<unknown> = Promise.resolve()
  /** `program`: where the built app keeps `program.ts`. */
  constructor(program?: string) { this.#file = path.resolve(program ?? fileURLToPath(new URL('./program.ts', import.meta.url))) }
  get pids(): number[] { return this.#running ? [this.#running.voice.pid, this.#running.ears?.pid ?? null].filter((p) => p !== null) : [] }

  async start(files: SpeakerFiles, voiceOnly = false): Promise<void> {
    const of = JSON.stringify([files, voiceOnly])
    if (this.#running && this.#running.of !== of) await this.stop()
    const run = this.#running ??= this.#start(of, files, voiceOnly)
    await run.ready
  }
  #start(of: string, files: SpeakerFiles, voiceOnly: boolean): Running {
    const heard = [files.ears, ...(files.turn ? [files.turn] : [])], list = [files.model, files.voice, files.letters, ...files.words]
    if (!voiceOnly) list.push(...heard)
    if (!list.every((f) => existsSync(f))) throw new Error('A file of the voice is missing. Download the voice again.')
    const gone = (): void => { if (this.#running === run) void this.stop() }
    const voice = new Program(this.#file, list, gone), ears = voiceOnly ? null : new Program(this.#file, heard, gone)
    // Half of the threads are about the real cores. More would slow down the language model next to it.
    const threads = Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2))), late = 'The voice took too long to start.'
    const run: Running = { of, voice, ears, ready: Promise.all([voice.ask({ do: 'voice', files, threads }, START_MS, late), ears?.ask({ do: 'ears', files }, START_MS, late)]) }
    run.ready.catch(gone)
    return run
  }
  #now(): Running { if (!this.#running) throw new Error('The voice isn\'t running.'); return this.#running }

  say(text: string, speed: number, signal?: AbortSignal): Promise<Int16Array> {
    const run = async (): Promise<Int16Array> => {
      signal?.throwIfAborted()
      const { voice } = this.#now(), out: Buffer[] = []
      for (const piece of (await voice.ask({ do: 'split', text }, SAY_MS, LATE, signal)).pieces ?? []) out.push(Buffer.from((await voice.ask({ do: 'say', piece, speed }, SAY_MS, LATE, signal)).sound ?? '', 'base64'))
      return new Int16Array(new Uint8Array(Buffer.concat(out)).buffer)
    }
    const now = this.#line.then(run)
    this.#line = now.catch(() => {})
    return now
  }
  async hear(sound: Int16Array, fresh = false): Promise<number[]> {
    const ears = this.#now().ears
    if (!ears) throw new Error('The microphone is not running.')
    return (await ears.ask({ do: 'hear', sound: letters(sound), fresh }, HEAR_MS, 'Listening took too long.')).chances ?? []
  }
  async over(sound: Int16Array): Promise<number> { return (await this.#now().ears?.ask({ do: 'over', sound: letters(sound) }, HEAR_MS, 'Listening took too long.'))?.chances?.[0] ?? 1 }
  async stop(): Promise<void> {
    const run = this.#running
    this.#running = null
    await Promise.all([run?.voice.stop(), run?.ears?.stop()])
  }
}
const letters = (sound: Int16Array): string => Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength).toString('base64')

/** What waits for the name: a program of its own, which runs only as long as the microphone waits. */
export interface Listener { start(files: NameFiles, phrases: string[]): Promise<void>; /** Whether the name was said. */ hear(sound: Int16Array): Promise<boolean>; stop(): Promise<void> }
export class NameProgram implements Listener {
  #file: string
  #program: Program | null = null
  constructor(program?: string) { this.#file = path.resolve(program ?? fileURLToPath(new URL('./program.ts', import.meta.url))) }
  async start(files: NameFiles, phrases: string[]): Promise<void> {
    await this.stop()
    const list = [files.encoder, files.decoder, files.joiner, files.sounds]
    if (!list.every((f) => existsSync(f))) throw new Error('A file for hearing the name is missing. Download it again.')
    const program = this.#program = new Program(this.#file, list, () => { if (this.#program === program) this.#program = null })
    await program.ask({ do: 'name', files, phrases }, START_MS, 'Waiting for the name took too long to start.')
  }
  async hear(sound: Int16Array): Promise<boolean> {
    if (!this.#program) throw new Error('Nothing waits for the name.')
    return (await this.#program.ask({ do: 'called', sound: letters(sound) }, HEAR_MS, 'Listening took too long.')).heard === true
  }
  async stop(): Promise<void> { const p = this.#program; this.#program = null; await p?.stop() }
}
/** The folders of the program and of the package that runs the models, never the folder above: the data of the app may lie there. */
function programIn(file: string): string[] {
  const packed = process.env.APP_PACKED_APP
  if (packed) return [path.dirname(file), path.join(packed, 'node_modules', 'onnxruntime-node')]
  const at = file.lastIndexOf(`${path.sep}packages${path.sep}`), own = at < 0 ? path.dirname(file) : file.slice(0, at + 10)
  const need = createRequire(import.meta.url), dirs = [own]
  for (const p of ['onnxruntime-node', 'onnxruntime-common']) try { const main = need.resolve(p), i = main.lastIndexOf(`${path.sep}${p}${path.sep}`); dirs.push(main.slice(0, i + p.length + 1)) } catch { /* the start will tell */ }
  return dirs
}
