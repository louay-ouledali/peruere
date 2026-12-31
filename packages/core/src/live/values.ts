import { LIVE_LIMITS, type LivePush, type LiveValue, type Reading } from '@app/shared'

export type Readings = LivePush['live']['readings']
type Cpu = { times: { user: number; nice: number; sys: number; idle: number; irq: number } }
export interface ValueSources {
  platform: string
  cpus(): Cpu[]
  totalmem(): number
  freemem(): number
  onCard(): boolean
  heat(): number | null
  cardUse(): Promise<number | null>
  modelRam(): number | null
  disk(): Promise<{ blocks: number; bfree: number; bsize: number }>
  battery(): number | 'none' | null
  now(): number
  wait(ms: number): Promise<void>
}

const ASLEEP = 'No model is on the card now, and asking would wake it.'
const UNKNOWN = "It can't be read on this computer."
const units: Record<LiveValue, Reading['unit']> = {
  card_heat: 'celsius', card_use: 'percent', processor_use: 'percent', processor_heat: 'celsius',
  ram: 'bytes', model_ram: 'bytes', disk: 'bytes', battery: 'percent',
}
const missing = (key: LiveValue, why = UNKNOWN): Reading => ({ value: null, unit: units[key], why })
const cpu = (all: Cpu[]) => all.reduce(({ total, idle }, { times: t }) => ({
  total: total + t.user + t.nice + t.sys + t.idle + t.irq, idle: idle + t.idle,
}), { total: 0, idle: 0 })

export class LiveValues {
  #o: ValueSources
  #turn = Promise.resolve()
  #cpu: { at: number; sample: ReturnType<typeof cpu> } | undefined
  #slow = new Map<LiveValue, { at: number; reading: Reading }>()
  constructor(sources: ValueSources) { this.#o = sources }

  read(show: readonly LiveValue[]): Promise<Readings> {
    const next = this.#turn.then(async () => {
      const readings: Readings = {}
      for (const key of new Set(show)) readings[key] = await this.#reading(key)
      return readings
    })
    this.#turn = next.then(() => {}, () => {})
    return next
  }

  async #reading(key: LiveValue): Promise<Reading> {
    const slow = key === 'battery' || key === 'disk', old = this.#slow.get(key)
    if (slow && old && this.#o.now() - old.at < LIVE_LIMITS.slow) return old.reading
    const reading = await this.#one(key).catch(() => missing(key))
    if (slow) this.#slow.set(key, { at: this.#o.now(), reading })
    return reading
  }

  async #one(key: LiveValue): Promise<Reading> {
    const o = this.#o, unit = units[key]
    switch (key) {
      case 'card_heat':
      case 'card_use': {
        if (!o.onCard()) return missing(key, ASLEEP)
        const value = key === 'card_heat' ? o.heat() : await o.cardUse()
        return value === null ? missing(key, o.onCard() ? UNKNOWN : ASLEEP) : { value, unit }
      }
      case 'processor_use': {
        const now = o.now()
        let before = this.#cpu?.sample
        // Too fresh says nothing, and since long ago is no "right now".
        if (!this.#cpu || now - this.#cpu.at < 300 || now - this.#cpu.at > 5 * LIVE_LIMITS.every) {
          before = cpu(o.cpus())
          await o.wait(300)
        }
        const after = cpu(o.cpus())
        this.#cpu = { at: o.now(), sample: after }
        if (!before) return missing(key)
        const total = after.total - before.total
        return total > 0 ? { value: Math.min(100, Math.max(0, 100 * (1 - (after.idle - before.idle) / total))), unit } : missing(key)
      }
      case 'processor_heat': return missing(key, o.platform === 'win32' ? "Windows doesn't give apps the processor's temperature." : UNKNOWN)
      case 'ram': {
        const of = o.totalmem()
        return { value: of - o.freemem(), of, unit }
      }
      case 'model_ram': {
        const value = o.modelRam()
        return value === null ? missing(key, 'No model memory can be read now.') : { value, of: o.totalmem(), unit }
      }
      case 'disk': {
        const { blocks, bfree, bsize } = await o.disk()
        return { value: (blocks - bfree) * bsize, of: blocks * bsize, unit }
      }
      case 'battery': {
        const value = o.battery()
        return typeof value === 'number' ? { value, unit } : missing(key, value === 'none' ? 'This computer has no battery.' : UNKNOWN)
      }
    }
  }
}
