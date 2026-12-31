/** RAM free now, and memory the system can still promise. */
export interface Free { ram: number; reservable: number }

const STOP = { ram: 0.9e9, reservable: 1e9 }
const WARN = { ram: 1.6e9, reservable: 2e9 }
/** Has to be free again before the warning goes away, so it doesn't flicker. */
const CLEAR = { ram: 2.2e9, reservable: 2.8e9 }
const under = (f: Free, limit: Free): boolean => f.ram < limit.ram || f.reservable < limit.reservable

/** Leave the usual warning margin when bringing a model back without a new request. */
export function roomToResume(free: Free, ram: number, commit = ram): boolean {
  return free.ram - ram >= WARN.ram && free.reservable - commit >= WARN.reservable
}

/** Decides from readings twice a second. A short dip does nothing: a warning needs 2 seconds, a stop needs 4. */
export class MemoryWatch {
  #warn = 0
  #stop = 0
  #low = false
  see(free: Free): { low: boolean; stop: boolean } {
    this.#warn = under(free, WARN) ? this.#warn + 1 : 0
    this.#stop = under(free, STOP) ? this.#stop + 1 : 0
    if (this.#warn >= 4) this.#low = true
    else if (!under(free, CLEAR)) this.#low = false
    return { low: this.#low, stop: this.#stop >= 8 }
  }
}
