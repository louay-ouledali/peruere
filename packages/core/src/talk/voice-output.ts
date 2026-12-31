import { HEART_VOICE } from '@app/shared'
import { message } from '../util/text.ts'
import type { Speaker, SpeakerFiles } from './speaker.ts'

interface OutputOptions {
  speaker: () => Speaker
  heart: () => Promise<Speaker>
  files: (id: string) => SpeakerFiles | null
  problem: (problem?: string) => void
}

/** Replacements are made at sentence boundaries. A candidate has to speak before the last good voice is released. */
export class VoiceOutput {
  #options: OutputOptions
  #queue: Promise<unknown> = Promise.resolve()
  #good: { id: string; speaker: Speaker } | null = null
  #failed: string | null = null

  constructor(options: OutputOptions) { this.#options = options }

  #next<T>(run: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(run)
    this.#queue = next.catch(() => {})
    return next
  }

  retry(): void { this.#failed = null }

  say(id: string, line: string, speed: number, signal?: AbortSignal, alternate = false): Promise<Int16Array> {
    return this.#next(async () => {
      signal?.throwIfAborted()
      if (id === HEART_VOICE) {
        const sound = await (await this.#options.heart()).say(line, speed, signal)
        signal?.throwIfAborted()
        if (sound.length && !alternate) { await this.#drop(); this.#options.problem() }
        return sound
      }
      const files = this.#options.files(id)
      if (!files) this.#options.problem(`The files for ${id} are missing.`)
      if (files && id !== this.#failed) {
        const previous = this.#good
        const candidate = previous?.id === id ? previous.speaker : this.#options.speaker()
        try {
          if (candidate !== previous?.speaker) await candidate.start(files, true)
          signal?.throwIfAborted()
          const sound = await candidate.say(line, speed, signal)
          signal?.throwIfAborted()
          if (!sound.length && candidate !== previous?.speaker) { await candidate.stop(); return this.#fallback(line, speed, signal) }
          this.#good = { id, speaker: candidate }
          this.#options.problem()
          if (previous && candidate !== previous.speaker) await previous.speaker.stop()
          return sound
        } catch (error) {
          if (candidate !== previous?.speaker) await candidate.stop()
          signal?.throwIfAborted()
          if (candidate === previous?.speaker) {
            this.#good = null
            await candidate.stop()
          }
          this.#failed = id
          this.#options.problem(`Could not use ${id}. ${message(error)}`)
        }
      }
      return this.#fallback(line, speed, signal)
    })
  }

  async #fallback(line: string, speed: number, signal?: AbortSignal): Promise<Int16Array> {
    const good = this.#good
    if (good && this.#options.files(good.id)) {
      try { return await good.speaker.say(line, speed, signal) } catch {
        signal?.throwIfAborted()
        this.#good = null
        await good.speaker.stop()
      }
    }
    return (await this.#options.heart()).say(line, speed, signal)
  }

  preview(id: string, line: string, speed: number): Promise<Int16Array> {
    return this.#next(async () => {
      if (id === HEART_VOICE) return (await this.#options.heart()).say(line, speed)
      const files = this.#options.files(id)
      if (!files) throw new Error('Install this voice first.')
      if (this.#good?.id === id) return this.#good.speaker.say(line, speed)
      const speaker = this.#options.speaker()
      try { await speaker.start(files, true); return await speaker.say(line, speed) } finally { await speaker.stop() }
    })
  }

  release(id?: string): Promise<void> {
    return this.#next(() => this.#drop(id))
  }

  async #drop(id?: string): Promise<void> {
    if (!this.#good || (id && this.#good.id !== id)) return
    const good = this.#good
    this.#good = null
    await good.speaker.stop()
  }
}
