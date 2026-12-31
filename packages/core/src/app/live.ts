import { LIVE_LIMITS, LIVE_VALUES, type LiveValue, type Reading } from '@app/shared'
import { z } from 'zod'
import { define, type Tool } from '../agent/tool.ts'
import type { Readings } from '../live/values.ts'
import { bytes } from '../util/text.ts'

export const LIVE_NAMES: Record<LiveValue, string> = {
  card_heat: 'Graphics card', card_use: 'Card load', processor_use: 'Processor load', processor_heat: 'Processor temperature',
  ram: 'RAM', model_ram: 'Model RAM', disk: 'Disk', battery: 'Battery',
}
export type ReadLive = (show: readonly LiveValue[]) => Promise<Readings>

function words(key: LiveValue, reading: Reading | undefined): string {
  const name = LIVE_NAMES[key]
  if (!reading || reading.value === null) return `${name}: ${reading?.why ?? "It can't be read now."}`
  // How full a disk is asks nobody. What is left of it does.
  if (key === 'disk' && reading.of !== undefined) return `${name}: ${bytes(reading.of - reading.value)} left of ${bytes(reading.of)}`
  if (reading.unit === 'bytes') return `${name}: ${reading.value === 0 ? '0 bytes' : bytes(reading.value)}${reading.of === undefined ? '' : ` of ${bytes(reading.of)}`}`
  return `${name}: ${Math.round(reading.value)}${reading.unit === 'celsius' ? ' °C' : '%'}`
}
export const liveWords = (show: readonly LiveValue[], readings: Readings): string => show.map((key) => words(key, readings[key])).join('\n')

/** Whoever read the computer with the other tool hears here that it can stay in view. */
export const KEEPS = '\nTemperature, load, RAM, disk and battery can also stay in view beside the chat. If the user may want that, offer it in one short sentence, and after their yes call computer_now with keep.'

export const LIVE_TOOLS: Record<string, Tool> = {
  computer_now: define({
    about: 'Temperature, load, RAM, disk and battery of this computer right now. With keep they stay in view beside the chat.',
    input: z.object({
      what: z.array(z.enum(LIVE_VALUES)).min(1).max(LIVE_LIMITS.values),
      keep: z.boolean().optional().describe('Only when the user wants to keep an eye on it'),
      warn_at: z.number().optional().describe('Tell the user at this limit of the first value: degrees, percent, for the disk the GB that are left'),
    }),
    free: true, wish: () => ({}), line: () => 'Look at what the computer does now',
    run: async (i, d) => {
      if (!d.readLive) throw new Error("This computer can't be read here.")
      if (i.warn_at !== undefined && !i.keep) throw new Error('Use keep and warn_at together.')
      const what = [...new Set(i.what)], result = liveWords(what, await d.readLive(what))
      if (!i.keep) return d.beside?.open() ? `${result}\nIf the user may want to keep an eye on this, offer it in one short sentence. After their yes call this again with keep.` : result
      if (!d.beside?.open()) return `${result}\nThis chat has no side.`
      const show = what.filter((key) => key !== 'processor_heat')
      if (!show.length) return result
      if (i.warn_at !== undefined && show[0] !== what[0]) throw new Error("The processor's temperature can't be read, so nothing can warn about it. Name another value first, or leave warn_at out.")
      const n = d.beside.pinLive(LIVE_NAMES[show[0]!], { kind: 'values', show, ...(i.warn_at === undefined ? {} : { warnAt: i.warn_at }) })
      return `${result}\nIt stands beside the chat now, as number ${n}.`
    },
  }),
}
