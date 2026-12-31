import { createRequire } from 'node:module'

export interface WindowsCpu { cores: number; performanceCores: number | null; features: string[] }

/** Asks kernel32 what the system already knows about the processor. No device is touched. null when it can't be asked. */
export function readWindowsCpu(): WindowsCpu | null {
  try {
    const koffi = createRequire(import.meta.url)('koffi') as typeof import('koffi')
    const kernel = koffi.load('kernel32.dll')
    const relations = kernel.func('bool __stdcall GetLogicalProcessorInformationEx(int kind, _Out_ uint8_t *buffer, _Inout_ uint32_t *length)')
    const has = kernel.func('bool __stdcall IsProcessorFeaturePresent(uint32_t feature)')
    const states = kernel.func('uint64_t __stdcall GetEnabledXStateFeatures()')
    const length = [0]
    relations(0, null, length)
    const buffer = Buffer.alloc(Math.min(length[0] ?? 0, 1 << 20))
    if (!buffer.length || !relations(0, buffer, length)) return null
    const cores = parseCores(buffer)
    if (!cores.cores) return null
    const features = process.arch === 'arm64'
      ? [[19, 'neon'], [43, 'dotprod'], [46, 'sve']] as const
      : [[40, 'avx2'], [41, 'avx512']] as const
    const found: string[] = features.filter(([id]) => has(id)).map(([, name]) => name)
    // Bits 17 and 18: the two register sets of AMX, switched on by the system.
    if (process.arch === 'x64' && (BigInt(states()) & 0x60000n) === 0x60000n) found.push('amx')
    return { ...cores, features: found }
  } catch {
    return null
  }
}

/** Records of { int relation; uint32 size; uint8 flags; uint8 efficiencyClass; ... }, one per core. A higher class is a faster core. */
export function parseCores(buffer: Buffer): { cores: number; performanceCores: number | null } {
  const classes: number[] = []
  for (let at = 0; at + 10 <= buffer.length;) {
    const size = buffer.readUInt32LE(at + 4)
    if (size < 10 || at + size > buffer.length) break
    if (buffer.readInt32LE(at) === 0) classes.push(buffer.readUInt8(at + 9))
    at += size
  }
  const best = Math.max(0, ...classes)
  const fast = classes.filter((c) => c === best).length
  return { cores: classes.length, performanceCores: fast < classes.length ? fast : null }
}
