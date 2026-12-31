/** One round of the ring in milliseconds, as in logo.css: a quarter to the right, back, a quarter to the left, back. */
export const ROUND = 3_400
const LEGS = [[0.03, 0.22, 0, 90], [0.28, 0.47, 90, 0], [0.53, 0.72, 0, -90], [0.78, 0.97, -90, 0]] as const

/** The curve of the turn, cubic-bezier(0.65, 0, 0.2, 1): slow, quick, slow. */
function ease(x: number): number {
  const at = (t: number, a: number, b: number): number => 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3
  let low = 0, high = 1
  for (let i = 0; i < 20; i++) { const t = (low + high) / 2; if (at(t, 0.65, 0.2) < x) low = t; else high = t }
  return at(low, 0, 1)
}
/** How far the ring is turned after so many milliseconds, in degrees. */
export function angleAt(ms: number): number {
  const x = (ms % ROUND) / ROUND
  let angle = 0
  for (const [from, to, a, b] of LEGS) { if (x < from) break; angle = a + (b - a) * ease(Math.min(1, (x - from) / (to - from))) }
  return angle
}

// The sheet in resources/ring-on-dark.png and ring-on-light.png: every position from -90 to 90 degrees, then the ring coming in, then the logo alone.
export const STEP = 5, MIDDLE = 90 / STEP, COMING = 2 * MIDDLE + 1, COMES = 5, ALONE = COMING + COMES
const FADE = 300

/** Which picture of the sheet is due. The ring comes in, turns, and leaves only from its place at the top. */
export class Turn {
  #still: boolean
  #on = false; #began = 0; #until = -Infinity
  constructor(still: boolean) { this.#still = still }
  set(on: boolean, now: number): void {
    if (on === this.#on) return
    // While the ring still ends its turn or leaves, it just goes on.
    if (on && this.at(now) === ALONE) this.#began = now
    this.#on = on
    this.#until = on ? Infinity : Math.max(0, this.#still ? now - this.#began - FADE : Math.ceil((now - this.#began - FADE) / (ROUND / 2)) * (ROUND / 2))
  }
  at(now: number): number {
    const t = now - this.#began - FADE
    if (!this.#on && t >= this.#until + FADE) return ALONE
    if (t < 0) return COMING + Math.min(COMES - 1, Math.floor(((t + FADE) / FADE) * COMES))
    if (t >= this.#until) return COMING + COMES - 1 - Math.min(COMES - 1, Math.floor(((t - this.#until) / FADE) * COMES))
    return MIDDLE + (this.#still ? 0 : Math.round(angleAt(t) / STEP))
  }
}
