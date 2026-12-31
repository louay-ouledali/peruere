import { stat } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { SETUP_STEPS, type SetupPlan, type SetupProgress } from '@app/shared'
import { freeSpace, readState, writeState } from './store/files.ts'
import { downloadRoom } from './store/downloads.ts'

const selections = z.array(z.string().min(1).max(270)).max(32)
const progress = z.strictObject({
  step: z.enum(SETUP_STEPS), name: z.string().trim().max(80),
  level: z.enum(['vibe', 'between', 'advanced']), patience: z.enum(['fast', 'balanced', 'patient']),
  selected: selections.nullable(), microphone: z.enum(['unchecked', 'heard', 'quiet']),
})
const empty = z.undefined().or(z.null()).or(z.strictObject({}))
const phrase = z.string().trim().min(1).max(60).nullable()
export const setupSchemas = {
  'setup.get': empty, 'setup.restart': empty, 'setup.finish': empty, 'setup.details': empty,
  'setup.save': progress.partial(),
  'setup.download': z.strictObject({ selected: selections }),
  'setup.wake': z.strictObject({ enabled: z.boolean(), phrase }),
  'setup.wake.try': z.strictObject({ phrase, sound: z.string().min(4).max(350_000) }),
  'setup.voice.try': z.strictObject({ id: z.string().min(1).max(220), name: z.string().trim().max(80).optional() }),
}

export class Setup {
  #file: string
  #saved: SetupProgress | null
  constructor(folder: string) {
    this.#file = path.join(folder, 'setup.json')
    this.#saved = progress.extend({ active: z.boolean() }).safeParse(readState(this.#file)).data ?? null
  }
  get(level: SetupProgress['level'] | null, patience: SetupProgress['patience']): SetupProgress {
    return this.#saved ?? { active: level === null, step: 'hello', name: '', level: level ?? 'between', patience, selected: null, microphone: 'unchecked' }
  }
  save(next: SetupProgress): SetupProgress {
    writeState(this.#file, next)
    return this.#saved = next
  }
}

export interface SetupDownload { folder: string; bytes: number; archive?: boolean }

async function diskOf(folder: string): Promise<{ at: string; device: number } | null> {
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    try { return { at, device: (await stat(at)).dev } } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || path.dirname(at) === at) return null
    }
  }
}

export async function planSetup(jobs: SetupDownload[], room: typeof freeSpace = freeSpace): Promise<SetupPlan> {
  const disks = new Map<number | string, { folder: string; required: number; free: number | null }>()
  for (const job of jobs) {
    if (!job.bytes) continue
    const disk = await diskOf(job.folder)
    // On Windows stat.dev can be zero. Keep distinct drive roots distinct there.
    const key = disk ? (process.platform === 'win32' ? path.parse(disk.at).root.toLowerCase() : disk.device) : job.folder
    const kept = disks.get(key)
    const needed = downloadRoom(job.bytes, job.archive ?? false)
    if (kept) kept.required += needed - downloadRoom(0)
    else disks.set(key, { folder: job.folder, required: needed, free: disk ? await room(disk.at) : null })
  }
  const all = [...disks.values()]
  return { bytes: jobs.reduce((sum, job) => sum + job.bytes, 0), disks: all, canDownload: all.every((d) => d.free !== null && d.free >= d.required) }
}
