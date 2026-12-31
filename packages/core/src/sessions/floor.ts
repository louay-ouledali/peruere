/** Requests of other programs. A command of the agent may be the one asking, so they get in between two steps of a prompt instead of waiting for its end. */
export const OUTSIDE = 'other programs'
interface Waits { id: string; app: boolean; go: () => void }

/**
 * Only one prompt is worked on at a time, wherever its model runs, so the graphics card never has two things to do.
 * A prompt keeps the floor from its first step to its last. It gives it up while it waits for the user. People come before assistants, also between two steps of one.
 */
export class Floor {
  #now: string | null = null
  #steps = 0
  #line: Waits[] = []
  #tell: () => void
  constructor(tell: () => void = () => {}) { this.#tell = tell }

  /** Whose prompt is worked on. */
  get now(): string | null { return this.#now }
  /** Who comes after it, each once. */
  get line(): string[] { return [...new Set(this.#line.map((w) => w.id))].filter((id) => id !== this.#now) }

  /** Resolves when the next step of this prompt may begin. Every one that did needs a `leave`. */
  take(id: string, app: boolean, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(signal.reason as Error)
    if (id === OUTSIDE && this.#now !== null && this.#now !== id && !this.#steps) return Promise.resolve()
    const yields = app && !this.#steps && this.#line.some((w) => !w.app)
    if (this.#now === id && !yields) { this.#steps++; return Promise.resolve() }
    return new Promise((resolve, reject) => {
      const off = (): void => { this.#line = this.#line.filter((w) => w !== mine); this.#tell(); reject(signal.reason as Error) }
      const mine: Waits = { id, app, go: () => { signal.removeEventListener('abort', off); resolve() } }
      signal.addEventListener('abort', off, { once: true })
      this.#line.push(mine)
      if (this.#now === id) this.#now = null
      this.#next()
    })
  }
  /** One step is over. `stays`: its prompt goes on. */
  leave(id: string, stays: boolean): void {
    if (this.#now !== id) return
    this.#steps = Math.max(0, this.#steps - 1)
    if (!stays) this.rest(id)
  }
  /** The prompt is over, or it waits for the user. With a step still under way the last `leave` does it. */
  rest(id: string): void { if (this.#now === id && !this.#steps) { this.#now = null; this.#next() } }

  #next(): void {
    if (this.#now === null && this.#line.length) {
      const { id } = this.#line.find((w) => !w.app) ?? this.#line[0]!, mine = this.#line.filter((w) => w.id === id)
      this.#now = id; this.#steps = mine.length; this.#line = this.#line.filter((w) => w.id !== id)
      for (const w of mine) w.go()
    }
    this.#tell()
  }
}
