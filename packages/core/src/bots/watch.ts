import { programName, type Bot, type Seen } from '@app/shared'
import { aroundWhy, botWhy, frontWhy, LOOK_EVERY, tidy, veiled, VEILED, type Around, type Front } from './glance.ts'
import type { SeenList } from './seen.ts'

export interface WatchOptions {
  list: SeenList
  bots: () => Bot[]
  now: () => Date
  around: () => Promise<Around>
  /** The window in front. null: it can't be told. */
  front: () => Promise<Front | null>
  /** One small picture of that window alone, as PNG. It is never written anywhere. */
  picture: (hwnd: string) => Promise<Buffer | null>
  /** The model of this bot, when it runs on this computer, is loaded and can see. */
  sight: (bot: Bot) => string | null
  /** One sentence about the picture, by that model. */
  describe: (model: string, png: Buffer) => Promise<string>
  pausedUntil: () => number
  pause: (until: number) => void
  onChange: (botId: string | null) => void
  /** The user took something away. */
  onForget?: () => void
}

/** Looks now and then, only for bots the user turned this on for. It never writes to the user. */
export class ScreenWatch {
  #o: WatchOptions
  #last = -Infinity
  /** The window of the last picture and what was said about it, so an unchanged title is never pictured again. */
  #pictured: { key: string; model: string; said: string } | null = null
  /** Counts up with every forgetting, so a look that is under way keeps nothing of before. */
  #forgot = 0
  #working = false
  /** Why the last try didn't look, when it was not about the bot itself. */
  #why: string | null = null
  constructor(o: WatchOptions) { this.#o = o }

  get #paused(): boolean { return this.#o.pausedUntil() > this.#o.now().getTime() }
  #may(): Bot[] { const now = this.#o.now(), paused = this.#paused; return this.#o.bots().filter((b) => !botWhy(b, paused, now)) }

  async tick(): Promise<void> {
    if (this.#working || !this.#may().length) return
    const at = this.#o.now().getTime()
    if (at - this.#last < LOOK_EVERY) return
    this.#working = true
    try { await this.#look(at) } catch { this.#why = 'The last try did not work.' /* Nothing about a window goes into a log. */ } finally { this.#working = false }
  }
  async #look(at: number): Promise<void> {
    const forgot = this.#forgot
    const around = aroundWhy(await this.#o.around())
    if (around) { this.#why = around; return }
    const front = await this.#o.front(), allowed = this.#may().filter((b) => !frontWhy(front, b.never))
    if (!front || !allowed.length) { this.#why = frontWhy(front, this.#may()[0]?.never); return }
    this.#why = null
    this.#last = at
    const key = `${front.program}\n${front.title}`, veil = veiled(front.program), said = new Map<string, string>()
    for (const bot of allowed) {
      const model = bot.screen === 'picture' && !veil ? this.#o.sight(bot) : null
      if (!model || said.has(model)) continue
      said.set(model, this.#pictured?.key === key && this.#pictured.model === model ? this.#pictured.said : await this.#say(front, model, key, forgot))
    }
    if (forgot !== this.#forgot) return
    const now = this.#o.now(), program = tidy(programName(front.program))
    // Asked again: the model takes its time, and the user may have changed their mind.
    for (const bot of this.#may()) {
      if (!allowed.some((b) => b.id === bot.id) || frontWhy(front, bot.never)) continue
      const sentence = bot.screen === 'picture' ? said.get(this.#o.sight(bot) ?? '') : undefined
      const words = veil ? VEILED : tidy(sentence || front.title)
      if (!words) continue
      this.#o.list.add(bot.id, program, words, now)
      this.#o.onChange(bot.id)
    }
  }
  async #say(front: Front, model: string, key: string, forgot: number): Promise<string> {
    const png = await this.#o.picture(front.hwnd)
    if (!png) return ''
    try {
      // The window may have turned into another one meanwhile, such as a private tab. Then the picture is thrown away unseen.
      const still = await this.#o.front()
      if (!still || still.hwnd !== front.hwnd || still.title !== front.title || still.program !== front.program) return ''
      const said = await this.#o.describe(model, png)
      if (forgot !== this.#forgot) return ''
      this.#pictured = { key, model, said }
      return said
    } finally { png.fill(0) }
  }

  get(bot: Bot): { entries: Seen[]; looks: boolean; why?: string; paused?: string } {
    const now = this.#o.now(), until = this.#o.pausedUntil(), why = botWhy(bot, this.#paused, now) ?? this.#why
    return { entries: this.#o.list.list(bot.id, now), looks: !why, ...(why ? { why } : {}), ...(this.#paused ? { paused: new Date(until).toISOString() } : {}) }
  }
  /** For all bots. 0 minutes goes on. */
  pause(minutes: number): void { this.#o.pause(minutes > 0 ? this.#o.now().getTime() + minutes * 60_000 : 0); this.#o.onChange(null) }
  forget(botId: string, id?: string): void {
    this.#forgot++
    this.#pictured = null
    this.#o.list.forget(botId, id)
    this.#o.onForget?.()
    this.#o.onChange(botId)
  }
}
