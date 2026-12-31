import { statfsSync } from 'node:fs'
import { freemem } from 'node:os'
import { signedGroup } from './linux.ts'

/**
 * The few Windows calls the app needs for its own engine process: limit its RAM, tie its life to ours,
 * and see how much memory Windows can still promise. None of them touches a driver or a system setting.
 */
export interface ProcessTools {
  /** Hard limit on the RAM of one process. Memory-mapped pages above it stay cached, but count as free for others. */
  limitRam(pid: number, bytes: number): boolean
  /** Gives back the RAM the process isn't using right now. What it needs again comes back by itself. */
  trim(pid: number): boolean
  /** Ends the process when this one ends, even after a crash. */
  tie(pid: number): boolean
  ramOf(pid: number): number | null
  /** A group for one command. Ending it ends every program the command started, even one that hid itself from its parent. The promise is there when all of them are gone, or after three seconds. */
  group(pid: number, /** What the command carries on Linux, see linux.ts. */ sign?: string): { end(): Promise<void> } | null
  /** RAM free now, and memory that can still be reserved, with what the page file can grow by. */
  free(): { ram: number; reservable: number }
}

const none: ProcessTools = { limitRam: () => false, trim: () => false, tie: () => false, group: () => null, ramOf: () => null, free: () => ({ ram: freemem(), reservable: Number.POSITIVE_INFINITY }) }

/** The disk a page file lies on. */
export interface Disk { bytes: number; free: number }
/**
 * How much larger the page files can still get. Windows lets one that it manages itself grow to three times the RAM, at most an
 * eighth of the drive (learn.microsoft.com, "How to determine the appropriate page file size", read on 25 December 2026).
 * What a model puts on the graphics card counts against RAM and page file too, so without this a large model always looked like trouble.
 * `setting` is the list from the registry, like "?:\\pagefile.sys" or "D:\\pagefile.sys 4096 8192". `now` is the size of all page files.
 */
export function roomToGrow(setting: string[], ram: number, now: number, disk: (drive: string) => Disk | null): number {
  let most = 0, free = 0
  for (const line of setting) {
    const [, letter, , max] = /^(.):\\\S+(?:\s+(\d+)\s+(\d+))?\s*$/.exec(line.trim()) ?? []
    const d = letter && disk(letter === '?' ? (process.env.SystemDrive ?? 'C:') : `${letter}:`)
    if (!d) continue
    most += Number(max ?? 0) > 0 ? Number(max) * 1_048_576 : Math.min(Math.max(3 * ram, 4e9), d.bytes / 8)
    // The disk keeps some room for everything else.
    free += Math.max(0, d.free - 10e9)
  }
  return Math.max(0, Math.min(most - now, free))
}

let cached: ProcessTools | undefined
export async function processTools(): Promise<ProcessTools> {
  if (cached) return cached
  if (process.platform === 'linux') return (cached = { ...none, group: (_, sign) => (sign ? signedGroup(sign) : null) })
  if (process.platform !== 'win32' || process.arch !== 'x64') return (cached = none)
  try {
    const koffi = (await import('koffi')).default
    const k = koffi.load('kernel32.dll')
    const OpenProcess = k.func('void* __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)')
    const CloseHandle = k.func('bool __stdcall CloseHandle(void* h)')
    const SetWorkingSet = k.func('bool __stdcall SetProcessWorkingSetSizeEx(void* h, size_t min, size_t max, uint32 flags)')
    const MemoryInfo = k.func('bool __stdcall K32GetProcessMemoryInfo(void* h, _Out_ uint8* info, uint32 size)')
    const MemoryStatus = k.func('bool __stdcall GlobalMemoryStatusEx(_Inout_ uint8* status)')
    const CreateJob = k.func('void* __stdcall CreateJobObjectW(void* security, void* name)')
    const SetJob = k.func('bool __stdcall SetInformationJobObject(void* job, int kind, uint8* info, uint32 size)')
    const Assign = k.func('bool __stdcall AssignProcessToJobObject(void* job, void* process)')

    const Terminate = k.func('bool __stdcall TerminateJobObject(void* job, uint32 code)')

    const QueryJob = k.func('bool __stdcall QueryInformationJobObject(void* job, int kind, _Out_ uint8* info, uint32 size, void* length)')
    // How many programs of a group still run. Ending them is only begun when Windows says yes to it.
    const left = (job: unknown): number => { const b = Buffer.alloc(48); return QueryJob(job, 1, b, 48, null) ? b.readUInt32LE(40) : 0 }

    const RegGetValue = koffi.load('advapi32.dll').func('int __stdcall RegGetValueW(intptr key, str16 path, str16 name, uint32 flags, void* type, _Out_ uint8* data, _Inout_ uint32* size)')
    const pageFiles = (): string[] => {
      const data = Buffer.alloc(4_096), size = [data.length]
      const bad = RegGetValue(0x80000002, 'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management', 'PagingFiles', 0x20, null, data, size) // a list of texts
      return bad ? [] : data.toString('utf16le', 0, size[0]).split('\0').filter(Boolean)
    }
    const disk = (drive: string): Disk | null => { try { const s = statfsSync(`${drive}\\`); return { bytes: s.blocks * s.bsize, free: s.bavail * s.bsize } } catch { return null } }
    let grow = 0, looked = Number.NEGATIVE_INFINITY

    const newJob = (): unknown => {
      const job = CreateJob(null, null)
      if (!job) return null
      const info = Buffer.alloc(144) // JOBOBJECT_EXTENDED_LIMIT_INFORMATION on 64-bit
      info.writeUInt32LE(0x2000, 16) // end its processes when the last handle closes
      SetJob(job, 9, info, info.length)
      return job
    }
    const job = newJob()
    const withProcess = <T>(pid: number, access: number, fail: T, run: (h: unknown) => T): T => {
      const h = OpenProcess(access, false, pid)
      if (!h) return fail
      try { return run(h) } finally { CloseHandle(h) }
    }
    return (cached = {
      limitRam: (pid, bytes) => withProcess(pid, 0x0100 | 0x0400, false, (h) => SetWorkingSet(h, 200 << 20, Math.round(bytes), 0x4 | 0x2)),
      trim: (pid) => withProcess(pid, 0x0100 | 0x0400, false, (h) => SetWorkingSet(h, 0xffffffffffffffffn, 0xffffffffffffffffn, 0)),
      tie: (pid) => !!job && withProcess(pid, 0x0100 | 0x0001, false, (h) => Assign(job, h)),
      group: (pid) => {
        const own = newJob()
        if (!own) return null
        if (!withProcess(pid, 0x0100 | 0x0001, false, (h) => Assign(own, h))) { CloseHandle(own); return null }
        let over: Promise<void> | null = null
        const wait = async (): Promise<void> => { for (let i = 0; i < 150 && left(own) > 0; i++) await new Promise((ok) => { setTimeout(ok, 20) }); CloseHandle(own) }
        return { end: () => { if (!over) { Terminate(own, 1); over = wait() } return over } }
      },
      ramOf: (pid) => withProcess(pid, 0x1000, null as number | null, (h) => { const b = Buffer.alloc(80); b.writeUInt32LE(80, 0); return MemoryInfo(h, b, 80) ? Number(b.readBigUInt64LE(16)) : null }),
      free: () => {
        const b = Buffer.alloc(64)
        b.writeUInt32LE(64, 0)
        if (!MemoryStatus(b)) return none.free()
        const at = (n: number): number => Number(b.readBigUInt64LE(n))
        if (performance.now() - looked > 10_000) { looked = performance.now(); grow = roomToGrow(pageFiles(), at(8), at(24) - at(8), disk) }
        return { ram: at(16), reservable: at(32) + grow }
      },
    })
  } catch {
    return (cached = none)
  }
}
