import { fork, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Trouble } from '../types.ts'
import type { Order, Real, Reply, Work } from './worker.ts'

/** The user is using the mouse or the keyboard right now. */
export class Busy extends Error {}
/** The program didn't answer in time. What was asked may have happened. */
export class Slow extends Trouble {}

/** The way to the process that touches windows. A test puts its own in place of it. */
export interface Line {
  ask<T>(what: Work | Real, args: unknown[], limitMs?: number): Promise<T>
  /** Stops at once whatever is going on, also in the middle of a word. */
  halt(): void
}

export class WorkerLine implements Line {
  #file: string
  #child: ChildProcess | null = null
  #open = new Map<number, { done: (r: Reply) => void; fail: (e: Error) => void }>()
  #count = 0
  /** The highest number of a thing so far. A new process goes on from there, so an old number never means something else. */
  #top = 0
  constructor(file = fileURLToPath(new URL('./worker.ts', import.meta.url))) { this.#file = file }

  #start(): ChildProcess {
    if (this.#child) return this.#child
    const child = fork(this.#file, [String(this.#top + 1)], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'], serialization: 'json' })
    child.on('message', (r: Reply) => {
      for (const t of (r.value as { things?: { n: number }[] } | null | undefined)?.things ?? []) this.#top = Math.max(this.#top, t.n)
      this.#open.get(r.id)?.done(r)
    })
    child.once('exit', () => this.#lost(child))
    child.once('error', () => this.#lost(child))
    child.unref()
    child.channel?.unref()
    return (this.#child = child)
  }
  #lost(child: ChildProcess): void {
    if (this.#child !== child) return
    this.#child = null
    for (const o of this.#open.values()) o.fail(new Trouble('The part that works with windows had to start again. Look again.'))
    this.#open.clear()
  }

  async ask<T>(what: Work | Real, args: unknown[], limitMs = 15_000): Promise<T> {
    const child = this.#start(), id = ++this.#count
    let timer: NodeJS.Timeout | undefined
    try {
      const reply = await new Promise<Reply>((done, fail) => {
        this.#open.set(id, { done, fail })
        timer = setTimeout(() => { this.#open.delete(id); fail(new Slow('The program doesn\'t answer. It may be busy, or it waits for something.')); this.halt() }, limitMs)
        child.send({ id, what, args } satisfies Order, (e) => { if (e) fail(new Trouble('The part that works with windows had to start again. Look again.')) })
      })
      if (reply.busy) throw new Busy()
      if (reply.problem !== undefined) throw new Trouble(reply.problem)
      return reply.value as T
    } finally { clearTimeout(timer); this.#open.delete(id) }
  }
  halt(): void { const child = this.#child; if (child) { this.#lost(child); child.kill('SIGKILL') } }
}
