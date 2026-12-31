/** Esc twice stops the AI, from wherever the user is. It asks the keyboard for the state of this one key, and doesn't listen to anything else. */
export class EscapeWatch {
  #timer: NodeJS.Timeout | null = null
  #down: (() => boolean) | null = null
  #held = false
  #last = 0
  #deafUntil = 0
  readonly works = process.platform === 'win32'
  onTwice: () => void = () => {}

  async start(): Promise<void> {
    if (!this.works || this.#timer) return
    this.#timer = setInterval(() => this.look(this.#down?.() ?? false, performance.now()), 30)
    this.#timer.unref()
    if (!this.#down) {
      try {
        const state = (await import('koffi')).default.load('user32.dll').func('int16 __stdcall GetAsyncKeyState(int32 key)')
        this.#down = () => ((state(0x1b) as number) & 0x8000) !== 0
      } catch (e) { console.error('escape:', e) }
    }
  }
  stop(): void { if (this.#timer) clearInterval(this.#timer); this.#timer = null; this.#held = false; this.#last = 0 }
  /** The app presses Esc itself now and then. That is not the user. */
  deaf(ms: number): void { this.#deafUntil = performance.now() + ms }
  look(down: boolean, now: number): void {
    if (down === this.#held) return
    this.#held = down
    if (!down || now < this.#deafUntil) return
    if (now - this.#last < 700) { this.#last = 0; this.onTwice() } else this.#last = now
  }
}
