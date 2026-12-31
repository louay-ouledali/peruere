import type { Hardware } from '@app/shared'

/** A screen as the window sees it, in real dots. */
export interface Screen { width: number; height: number; /** 1.5 for 150%. */ scale: number; hz: number; /** Built into the computer. */ inside: boolean; main: boolean }

const SHAPES: [name: string, shape: number][] = [['16:9', 16 / 9], ['16:10', 1.6], ['3:2', 1.5], ['4:3', 4 / 3], ['5:4', 1.25], ['21:9', 64 / 27], ['32:9', 32 / 9]]
/** The shape as it is called in shops, also when the dots don't fit it exactly. A screen that stands upright is turned around. */
export function shapeOfScreen(width: number, height: number): string {
  const is = Math.max(width, height) / Math.max(1, Math.min(width, height)), [name, shape] = SHAPES.toSorted((a, b) => Math.abs(a[1] - is) - Math.abs(b[1] - is))[0]!
  const good = Math.abs(shape - is) / is < 0.03 ? name : `${is.toFixed(2)}:1`
  return height > width ? good.split(':').toReversed().join(':') : good
}
/** Windows counts memory in steps of 1,024, shops count disks in steps of 1,000. */
const memory = (bytes: number): string => `${(bytes / 2 ** 30).toFixed(bytes < 10 * 2 ** 30 ? 1 : 0)} GB`
const disk = (bytes: number): string => (bytes >= 1e12 ? `${(bytes / 1e12).toFixed(1)} TB` : `${Math.round(bytes / 1e9)} GB`)

/** What the AI gets to know about this computer. No name, no number of a device and nothing about the user, because a model elsewhere may read it. */
export function computerLines(hw: Hardware, screens: Screen[]): string {
  const { cpu, memory: m, power } = hw
  return [
    'This computer, only read, nothing was changed:',
    `- System: ${hw.osName}, ${cpu.arch}`,
    `- Processor: ${cpu.name}, ${cpu.physicalCores} cores${cpu.performanceCores ? `, ${cpu.performanceCores} of them fast ones` : ''}, ${cpu.threads} threads`,
    `- Memory: ${memory(m.totalBytes)}, ${memory(m.freeBytes)} free now${m.speedMTs ? `, ${m.speedMTs} MT/s` : ''}`,
    ...hw.gpus.map((g) => `- Graphics: ${g.name}${g.shared ? ', uses the memory of the computer' : g.vramBytes ? `, ${memory(g.vramBytes)} of its own` : ''}${g.driver ? `, driver ${g.driver}` : ''}`),
    ...(screens.length ? screens.toSorted((a, b) => Number(b.main) - Number(a.main)).map((s) => `- Screen${screens.length > 1 ? s.main ? ' (main)' : ' (further)' : ''}: ${s.width} x ${s.height} dots, ${shapeOfScreen(s.width, s.height)}${s.hz ? `, ${Math.round(s.hz)} Hz` : ''}, shown at ${Math.round(s.scale * 100)}%${s.inside ? ', built in' : ''}`) : ['- Screen: not known, because no window of the app is open.']),
    ...hw.disks.map((d) => `- Disk ${d.mount}: ${disk(d.totalBytes)}, ${disk(d.freeBytes)} free${d.kind === 'unknown' ? '' : `, ${d.kind === 'nvme' ? 'NVMe' : d.kind.toUpperCase()}`}${d.removable ? ', removable' : ''}`),
    ...(power.hasBattery ? [`- Battery: ${power.batteryPercent === null ? 'level not known' : `${power.batteryPercent}%`}${power.pluggedIn === null ? '' : power.pluggedIn ? ', plugged in' : ', not plugged in'} when the app looked`] : []),
  ].join('\n')
}
