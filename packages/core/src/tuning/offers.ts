import type { Hardware, Patience, ShopDetails, ShopOption } from '@app/shared'
import type { Found } from '../shelf.ts'
import { shapeOf } from './place.ts'
import { fit, PACE } from './tuner.ts'
import { modelUse } from '../store/use-here.ts'

/** Experts are read from the disk for each word. That makes the speed a gamble, so it isn't suggested, see `suggest`. */
const crawls = (o: ShopOption): boolean => { const l = o.facts?.layout; return !!l && !!o.fit && o.fit.memory.onDisk - l.lookupBytes > l.expertBytes * 0.1 }
/** The unshortened numbers. They take twice the room of 8 bits, and nobody notices the difference in the answers. */
const unshortened = (o: ShopOption): boolean => /^(B?F16|F32)$/.test(o.quant)
/** Below this, waiting is no fun for anybody. */
const SLOWEST = 2

/** Works out how every size of a model would run on this computer, and which one to take. */
export function offers(found: Found, hw: Hardware, patience: Patience): ShopDetails {
  const options = found.options.map((o): ShopOption => {
    const result = o.facts && !o.problem ? fit(shapeOf({ id: o.id, name: found.name, bytes: o.bytes, facts: o.facts }), hw) : null
    return { ...o, fit: result, useHere: modelUse(result?.placement) }
  })
  const disks = hw.disks.filter((d) => !d.removable)
  const free = disks.length ? Math.max(...disks.map((d) => d.freeBytes)) * 0.7 : Infinity
  const well = options.filter((o) => !o.problem && o.fit && o.fit.placement !== 'none' && !crawls(o) && (o.installed || o.bytes < free))
  const short = well.filter((o) => !unshortened(o))
  // The largest size keeps the most quality, so it wins as long as it is fast enough.
  const good = (short.length ? short : well).sort((a, b) => b.bytes - a.bytes)
  // When no size is that fast, the next lower pace counts. Taking the fastest instead would always end at the smallest and poorest one.
  const paces = [PACE[patience], PACE.balanced, PACE.patient, SLOWEST].filter((p) => p <= PACE[patience])
  const best = paces.flatMap((p) => good.find((o) => o.fit!.speed.write >= p) ?? [])[0]
  return { ...found, options, best: best?.id ?? null }
}
