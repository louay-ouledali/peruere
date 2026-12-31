import type { FromSide, ToSide } from '@app/shared'
import type { Wire } from './link.ts'

/** Forgetting deletes files, which takes a moment on a busy computer. */
const FORGET_MS = 20_000

/**
 * The browser beside the chat, seen from the service. The pages belong to the window, which runs in another process, so everything goes through the line between the two.
 * There is one wire at a time. Whatever still comes from an earlier one is dropped by its number.
 */
export class SideDoor {
  readonly #post: (m: ToSide) => void
  #count = 0
  #now: { n: number; text: (t: string) => void; closed: () => void } | null = null
  #forgets = new Map<number, { done: () => void; fail: (e: Error) => void }>()
  /** The window is there and can be seen. Without it, pages open in a browser with a window of its own. */
  there = false
  constructor(post: (m: ToSide) => void) { this.#post = post }

  hear(m: FromSide): void {
    if ('there' in m) { this.there = m.there; return }
    if ('forgot' in m) { const f = this.#forgets.get(m.forgot); this.#forgets.delete(m.forgot); if (m.why) f?.fail(new Error(m.why)); else f?.done(); return }
    if (m.n !== this.#now?.n) return
    if ('text' in m) this.#now.text(m.text)
    else { const { closed } = this.#now; this.#now = null; closed() }
  }
  wire(): Wire {
    const n = ++this.#count, before = this.#now
    this.#now = null
    before?.closed()
    return {
      write: (text) => { if (this.#now?.n === n) this.#post({ n, text }) },
      listen: (text, closed) => { this.#now = { n, text, closed }; this.#post({ open: n }) },
    }
  }
  /** Lets go of the pages without closing them. The user may still be reading there. */
  leave(): void { const now = this.#now; if (!now) return; this.#now = null; this.#post({ n: now.n, end: true }); now.closed() }
  /** Deletes the sign-ins, cookies and history of these pages. */
  forget(): Promise<void> {
    const n = ++this.#count
    return new Promise((resolve, reject) => {
      const end = (): void => { clearTimeout(timer); this.#forgets.delete(n) }
      const timer = setTimeout(() => { end(); reject(new Error('The browser beside the chat didn\'t answer. Try again.')) }, FORGET_MS)
      this.#forgets.set(n, { done: () => { end(); resolve() }, fail: (e) => { end(); reject(e) } })
      this.#post({ forget: n })
    })
  }
}
