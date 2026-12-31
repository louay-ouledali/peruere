import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdtemp, mkdir, realpath, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { isSafeName, move, readState, writeState } from './files.ts'
import { unpack } from './unpack.ts'

const fileSchema = z.object({
  path: z.string().refine((value) => value.split('/').every(isSafeName)),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})
const partSchema = z.object({
  id: z.string().refine(isSafeName), kind: z.string(), version: z.string().refine(isSafeName),
  source: z.string(), license: z.string(), files: z.array(fileSchema).min(1),
})
export type BundledPart = Omit<z.infer<typeof partSchema>, 'files'> & {
  files: (z.infer<typeof fileSchema> & { at: string; name: string })[]
}

/** What was summed up once and hasn't changed since. Nearly a gigabyte isn't read again at every start. */
type Seen = Record<string, string>
const seenSchema = z.record(z.string(), z.string())

async function verified(root: string, file: z.infer<typeof fileSchema>, seen: Seen, now: Seen): Promise<boolean> {
  try {
    const at = path.join(root, ...file.path.split('/'))
    const info = await lstat(at)
    if (!info.isFile() || info.size !== file.bytes || await realpath(at) !== at) return false
    const mark = `${file.sha256} ${info.size} ${info.mtimeMs}`
    if (seen[at] !== mark) {
      const sum = createHash('sha256')
      for await (const chunk of createReadStream(at)) sum.update(chunk)
      if (sum.digest('hex') !== file.sha256) return false
    }
    now[at] = mark
    return true
  } catch { return false }
}

export async function readBundle(resources?: string, seenFile?: string): Promise<BundledPart[]> {
  if (!resources) return []
  const root = await realpath(path.join(resources, 'bundled')).catch(() => null)
  if (!root) return []
  const list = readState(path.join(root, 'parts.json'))
  if (!Array.isArray(list)) return []
  const seen = (seenFile && seenSchema.safeParse(readState(seenFile)).data) || {}, now: Seen = {}
  const parts: BundledPart[] = []
  for (const entry of list) {
    const { data: part } = partSchema.safeParse(entry)
    if (!part || parts.some((p) => p.kind === part.kind && p.id === part.id)) continue
    const names = part.files.map((file) => path.posix.basename(file.path))
    if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) continue
    const checks = await Promise.all(part.files.map((file) => verified(root, file, seen, now)))
    if (checks.every(Boolean)) parts.push({ ...part, files: part.files.map((file, i) => ({ ...file, at: path.join(root, file.path), name: names[i]! })) })
  }
  if (seenFile && JSON.stringify(now) !== JSON.stringify(seen)) writeState(seenFile, now)
  return parts
}

/** Match what the runtime needs without moving the files or relying on their manifest order. */
export function bundledFiles(part: BundledPart | undefined, files: { name: string; bytes: number; sha256?: string }[]): string[] | null {
  const found = files.map((file) => part?.files.find((f) => f.name === file.name && f.bytes === file.bytes && (!file.sha256 || f.sha256 === file.sha256))?.at)
  return found.every((file): file is string => file !== undefined) ? found : null
}

export const archive = (file: string): boolean => /\.(zip|tar\.gz|tgz)$/i.test(file)
export const bundleKey = (part: BundledPart): string => createHash('sha256').update(part.files.map((f) => f.sha256).sort().join('')).digest('hex').slice(0, 20)

/** Materialize an archive in a versioned cache. Publish only after the required executable is found. */
export async function bundledProgram(part: BundledPart, folder: string, find: (folder: string) => Promise<string>): Promise<{ folder: string; program: string }> {
  const files = part.files.filter((file) => archive(file.name))
  if (!files.length) {
    const directory = path.dirname(part.files[0]!.at)
    return { folder: directory, program: await find(directory) }
  }
  const target = path.join(folder, bundleKey(part))
  try { return { folder: target, program: await find(target) } } catch (error) {
    if (await stat(target).catch(() => null)) throw error
  }
  await mkdir(folder, { recursive: true })
  const temp = await mkdtemp(path.join(folder, 'unpacking-'))
  try {
    const fresh = path.join(temp, 'files')
    await unpack(files.map((file) => file.at), fresh)
    const program = await find(fresh)
    try { await move(fresh, target) } catch { return { folder: target, program: await find(target) } }
    return { folder: target, program }
  } finally { await rm(temp, { recursive: true, force: true }) }
}
