import type { Work } from '@app/core'

export type Request = 'prevent-app-suspension' | 'prevent-display-sleep'
interface Blocker { start(kind: Request): number; stop(id: number): void }

/**
 * Asks the system to stay awake while something works. Many laptops slow the graphics card down to a tenth as soon as the screen goes off,
 * so for a model on this computer the screen stays on too. Only a request while it lasts: no setting of the system changes.
 */
export class Awake {
  #blocker: Blocker
  #battery: () => boolean
  #now: { id: number; kind: Request } | null = null
  #work: Work = { busy: false, screen: 'never' }
  constructor(blocker: Blocker, battery: () => boolean) { this.#blocker = blocker; this.#battery = battery }
  get busy(): boolean { return this.#work.busy }
  set(work: Work): void { this.#work = work; this.look() }
  /** Also called when the plug goes in or out. */
  look(): void {
    const { busy, screen } = this.#work, kind: Request | null = !busy ? null : screen === 'always' || (screen === 'plugged' && !this.#battery()) ? 'prevent-display-sleep' : 'prevent-app-suspension'
    if (kind === (this.#now?.kind ?? null)) return
    // The new request begins before the old one ends, so there is no moment without any.
    const old = this.#now
    this.#now = kind ? { id: this.#blocker.start(kind), kind } : null
    if (old) this.#blocker.stop(old.id)
  }
}
