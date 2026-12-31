import { LIVE_LIMITS, type LiveApi, type LivePush, type LiveValue } from '@app/shared'
import type { Readings } from './values.ts'

type Part = LiveApi['live.want']['in']['parts'][number]
interface WatchOptions {
  read(show: LiveValue[]): Promise<Readings>
  now(): number
  push(data: LivePush['live']): void
  warn(part: Part, key: LiveValue, value: number): void
  error(error: unknown): void
}

export class LiveWatch {
  #o: WatchOptions
  #wishes = new Map<object, Part[]>()
  #warned = new Map<string, Part>()
  #timer: NodeJS.Timeout | undefined
  #reading = false
  constructor(options: WatchOptions) { this.#o = options }

  wants(connection: object): boolean { return this.#wishes.has(connection) }
  want(connection: object, parts: Part[]): void {
    const wanted = parts.filter((p) => p.show.length)
    if (wanted.length) this.#wishes.set(connection, wanted)
    else this.#wishes.delete(connection)
    for (const next of wanted) {
      const part = this.#warned.get(next.id)
      if (part && (next.show[0] !== part.show[0] || next.warnAt !== part.warnAt)) this.#warned.delete(next.id)
    }
    if (!this.#wishes.size) {
      clearInterval(this.#timer)
      this.#timer = undefined
    } else if (!this.#timer) {
      this.#timer = setInterval(() => void this.#tick(), LIVE_LIMITS.every)
      this.#timer.unref()
      // The first values come at once, not after the first wait.
      void this.#tick()
    }
  }

  close(): void {
    clearInterval(this.#timer)
    this.#timer = undefined
    this.#wishes.clear()
    this.#warned.clear()
  }

  #parts(): Map<string, Part> {
    const parts = new Map<string, Part>()
    for (const wish of this.#wishes.values()) for (const part of wish) parts.set(part.id, part)
    return parts
  }

  #wanted(): Set<LiveValue> {
    return new Set([...this.#wishes.values()].flatMap((parts) => parts.flatMap((part) => part.show)))
  }

  async #tick(): Promise<void> {
    if (this.#reading) return
    const show = [...this.#wanted()]
    if (!show.length) return
    this.#reading = true
    try {
      const readings = await this.#o.read(show), parts = this.#parts()
      if (!parts.size) return
      const wanted = this.#wanted()
      for (const key of show) if (!wanted.has(key)) delete readings[key]
      this.#o.push({ at: new Date(this.#o.now()).toISOString(), readings })
      for (const part of parts.values()) this.#warn(part, readings)
    } catch (error) { this.#o.error(error) }
    finally { this.#reading = false }
  }

  #warn(part: Part, readings: Readings): void {
    const key = part.show[0], at = part.warnAt
    if (!key || at === undefined) return
    const reading = readings[key]
    if (!reading || reading.value === null) return
    // Nobody thinks of a disk in percent: its limit is what is left, in GB.
    const value = reading.unit !== 'bytes' ? reading.value : !reading.of ? null : key === 'disk' ? (reading.of - reading.value) / 2 ** 30 : 100 * reading.value / reading.of
    if (value === null) return
    const past = key === 'battery' || key === 'disk' ? at - value : value - at
    if (past <= -LIVE_LIMITS.reset) this.#warned.delete(part.id)
    if (past < 0 || this.#warned.has(part.id)) return
    this.#o.warn(part, key, value)
    this.#warned.set(part.id, part)
  }
}
