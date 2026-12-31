import os from 'node:os'
import type { Hardware } from '@app/shared'
import { readLinux } from './linux.ts'
import { readMac } from './macos.ts'
import { readWindows, type Basics } from './windows.ts'

let last: Promise<Hardware> | null = null

/** Reads the computer once and remembers it. Only the free memory is looked up again, unless `fresh` asks for everything. */
export async function readHardware(opts: { fresh?: boolean } = {}): Promise<Hardware> {
  const kept = last && !opts.fresh
  if (!kept) {
    const reading = scan()
    last = reading
    reading.catch(() => { if (last === reading) last = null })
  }
  const hardware = structuredClone(await last!)
  // On the other systems this number leaves out memory that is only used as a cache.
  if (kept && hardware.os === 'windows') hardware.memory.freeBytes = os.freemem()
  return hardware
}

function scan(): Promise<Hardware> {
  const cpus = os.cpus()
  const basics: Basics = {
    osName: `${os.version()}`, arch: os.arch(), cpuName: cpus[0]?.model ?? '', threads: cpus.length || os.availableParallelism(),
    totalBytes: os.totalmem(), freeBytes: os.freemem(), now: new Date().toISOString(),
  }
  if (process.platform === 'win32') return readWindows(basics)
  if (process.platform === 'darwin') return readMac(basics)
  return readLinux(basics)
}
