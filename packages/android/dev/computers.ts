/** Computers of other kinds, for the walk through the setup: `LOOK_HW=weak|full|amd|linux|offline`. */
import type { Hardware } from '../../shared/src/index.ts'
import { AMD, LAPTOP, OLD_PC } from '../../core/test/tuning/samples.ts'

const free = (h: Hardware, bytes: number): Hardware => ({ ...h, disks: h.disks.map((d) => ({ ...d, freeBytes: bytes })) })
export function computer(kind: string | undefined): Hardware | null {
  if (kind === 'weak') return free(OLD_PC, 40e9)
  if (kind === 'full') return free(LAPTOP, 4e9)
  if (kind === 'amd') return AMD
  if (kind === 'linux') return { ...LAPTOP, os: 'linux', osName: 'Ubuntu 26.04', disks: LAPTOP.disks.map((d) => ({ ...d, mount: '/' })) }
  return null
}
