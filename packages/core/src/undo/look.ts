import type { BigIntStats, Dirent } from 'node:fs'
import { lstat, open, readdir, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import ignore, { type Ignore } from 'ignore'
import { codeOf, gigabytes } from '../store/files.ts'
import { hashOf, type Contents, type Writer } from './contents.ts'

/** What is remembered of a file: its sum, and how it looked on the disk, to see next time whether it could have changed. */
export interface Seen { hash: string; bytes: number; mode: number; stamp: string; changedAt: number }
export interface Look {
  files: Map<string, Seen>
  folders: Set<string>
  /** Paths that exist but aren't remembered, with everything below them. Nothing may be concluded about these. */
  unknown: Set<string>
  /** Paths that surely weren't there, with everything below them. Only filled when single files were asked for. */
  absent: Set<string>
  /** Only single files were asked for, or the folder was too large to look at all of it. A path that isn't listed may still exist. */
  partial: boolean
  skipped: { path: string; why: string }[]
}
export interface Limits { fileBytes: number; totalBytes: number; files: number }
export const LIMITS: Limits = { fileBytes: 25e6, totalBytes: 2e9, files: 50_000 }

/** Made again by a tool or kept by git itself: nobody misses these. */
const NEVER = new Set(['.git', '.hg', '.svn', 'node_modules', '__pycache__', '.venv', '.next', '.nuxt', '.svelte-kit', '.gradle', '.turbo', '.parcel-cache', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.DS_Store', 'Thumbs.db', 'desktop.ini'])
/** Usually build output, but only next to one of these files. Elsewhere it may be a folder of the user's own work. */
const OUTPUT: Record<string, RegExp> = {
  dist: /^(package\.json|pyproject\.toml|setup\.py)$/, build: /^(package\.json|pyproject\.toml|setup\.py|CMakeLists\.txt|build\.gradle(\.kts)?)$/, out: /^package\.json$/, coverage: /^package\.json$/,
  target: /^(Cargo\.toml|pom\.xml)$/, bin: /\.(cs|fs|vb)proj$/, obj: /\.(cs|fs|vb)proj$/, venv: /^(pyproject\.toml|requirements\.txt|setup\.py)$/,
}
const MINOR = /\.(log|tmp|temp|pyc|pyo|o|obj|class|tsbuildinfo|swp|cache)$|^(\.eslintcache|npm-debug\.log.*)$/i

const AT_ONCE = 16
type Rules = { base: string; rules: Ignore }[]

/** Looks at everything in a folder and stores what is new. `last` is an earlier look at the same folder. */
export async function look(root: string, contents: Contents, writer: Writer, last: { look: Look; at: number } | null, own: string, limits: Limits): Promise<Look> {
  const out: Look = { files: new Map(), folders: new Set(), unknown: new Set(), absent: new Set(), partial: false, skipped: [] }
  const skip = (at: string, why: string | null): void => { out.unknown.add(at); if (why) out.skipped.push({ path: at, why }) }
  const found: string[] = []

  const walk = async (at: string, above: Rules): Promise<void> => {
    if (out.partial) return
    const real = path.join(root, at)
    let entries: Dirent[]
    try { entries = await readdir(real, { withFileTypes: true }) } catch (e) {
      if (at === '') throw new Error('This folder can\'t be read.', { cause: e })
      out.folders.delete(at)
      if (codeOf(e) !== 'ENOENT') skip(at, 'The app may not read this folder.')
      return
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : 1))
    const names = entries.map((e) => e.name)
    const rules = names.includes('.gitignore') ? [{ base: at === '' ? '' : `${at}/`, rules: await rulesOf(path.join(real, '.gitignore')) }, ...above] : above
    for (const e of entries) {
      const name = at === '' ? e.name : `${at}/${e.name}`
      const known = last?.look.files.has(name) || last?.look.folders.has(name)
      if (NEVER.has(e.name)) { skip(name, null); continue }
      if (e.isSymbolicLink()) { skip(name, 'This is a link to another place.'); continue }
      if (e.isDirectory()) {
        if (path.join(root, name) === own) { skip(name, null); continue }
        // What was remembered once stays remembered, or a new rule in .gitignore would look like files being deleted.
        if (!known && Object.hasOwn(OUTPUT, e.name) && names.some((n) => OUTPUT[e.name]!.test(n))) { skip(name, 'This looks like build output, which can be made again.'); continue }
        if (!known && ignored(rules, `${name}/`)) { skip(name, 'The .gitignore file leaves this out.'); continue }
        out.folders.add(name)
        await walk(name, rules)
        if (out.partial) return
      } else if (e.isFile()) {
        if (!known && ignored(rules, name)) { skip(name, MINOR.test(e.name) ? null : 'The .gitignore file leaves this out.'); continue }
        if (found.length >= limits.files) {
          out.partial = true
          out.skipped.push({ path: '.', why: `This folder holds more than ${limits.files.toLocaleString('en-US')} files. Only the first ones are remembered.` })
          return
        }
        found.push(name)
      } else skip(name, null)
    }
  }
  await walk('', [])
  await remember(root, found, contents, writer, last, limits, out, skip)
  return out
}

/** Looks at single files and nothing else, also at ones that .gitignore names. */
export async function lookAt(root: string, only: string[], contents: Contents, writer: Writer, own: string, limits: Limits): Promise<Look> {
  const out: Look = { files: new Map(), folders: new Set(), unknown: new Set(), absent: new Set(), partial: true, skipped: [] }
  const skip = (at: string, why: string | null): void => { out.unknown.add(at); if (why) out.skipped.push({ path: at, why }) }
  const found = new Set<string>()
  for (const wanted of only) {
    const real = path.resolve(root, wanted)
    const parts = path.relative(root, real).split(path.sep)
    if (real === root || parts[0] === '..' || path.isAbsolute(parts.join(path.sep))) throw new Error(`${wanted} is not a file inside this folder.`)
    let name = ''
    let why: string | null = null
    let state: 'file' | 'folder' | 'absent' | 'other' = 'folder'
    for (const [i, part] of parts.entries()) {
      name = name === '' ? part : `${name}/${part}`
      if (/^\.git$/i.test(part)) { why = 'Git looks after this itself.'; state = 'other'; name = [name, ...parts.slice(i + 1)].join('/'); break }
      // Windows reads "a.txt." and "a.txt:x" as other names for a.txt.
      if (process.platform === 'win32' && (/[. ]$/.test(part) || part.includes(':'))) { why = 'This is not a proper file name.'; state = 'other'; name = [name, ...parts.slice(i + 1)].join('/'); break }
      if (state === 'absent') { out.absent.add(folded(name)); continue }
      const at = path.join(root, name)
      let info
      try { info = await lstat(at) } catch (e) {
        if (codeOf(e) === 'ENOENT') { state = 'absent'; out.absent.add(folded(name)); continue }
        why = 'The app may not read this file.'; state = 'other'; break
      }
      if (info.isSymbolicLink()) { why = 'This is a link to another place.'; state = 'other'; break }
      // The name as the disk spells it, so that "README.md" and "Readme.md" are one file where they are one.
      if (process.platform !== 'linux') name = path.relative(root, await realpath(at)).split(path.sep).join('/')
      if (at === own || path.join(root, name) === own) { state = 'other'; break }
      if (info.isDirectory()) { out.folders.add(name); continue }
      if (i < parts.length - 1) { state = 'absent'; continue } // a file where a folder would have to be
      state = info.isFile() ? 'file' : 'other'
    }
    if (state === 'other') skip(name, why)
    else if (state === 'file') found.add(name)
  }
  await remember(root, [...found].sort(), contents, writer, null, limits, out, skip)
  // Gone between the two looks: then it's surely not there.
  for (const name of found) if (!out.files.has(name) && !out.unknown.has(name)) out.absent.add(folded(name))
  return out
}

/** Reads and stores the given files, as far as the limits allow. */
async function remember(root: string, found: string[], contents: Contents, writer: Writer, last: { look: Look; at: number } | null, limits: Limits, out: Look, skip: (at: string, why: string | null) => void): Promise<void> {
  /** Handles many files at once. What can't be read is named, not remembered. */
  const each = async (names: string[], work: (name: string, i: number) => Promise<void>): Promise<void> => {
    let next = 0
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (next < names.length) {
        const i = next++
        const name = names[i]!
        try { await work(name, i) } catch (e) {
          const code = codeOf(e)
          if (code === 'ENOENT') continue // gone since the walk
          if (['EBUSY', 'EPERM', 'EACCES'].includes(code)) skip(name, 'Another program keeps this file closed, or the app may not read it.')
          else if (['ENOSPC', 'EDQUOT'].includes(code)) throw new Error('The disk is full, so the files can\'t be remembered.', { cause: e })
          else throw e
        }
      }
    }))
  }

  const infos: (BigIntStats | undefined)[] = []
  await each(found, async (name, i) => { infos[i] = await lstat(path.join(root, name), { bigint: true }) })
  // Decided in the order of the names, so the same folder always gives the same choice.
  let total = 0
  const chosen: { name: string; info: BigIntStats }[] = []
  for (const [i, name] of found.entries()) {
    const info = infos[i]
    if (!info) continue
    const bytes = Number(info.size)
    if (!info.isFile()) skip(name, null)
    else if (bytes > limits.fileBytes) skip(name, `This file is larger than ${gigabytes(limits.fileBytes)}.`)
    else if (total + bytes > limits.totalBytes) skip(name, `This folder holds more than ${gigabytes(limits.totalBytes)}, and this file didn't fit.`)
    else { total += bytes; chosen.push({ name, info }) }
  }
  await each(chosen.map((c) => c.name), async (name, i) => {
    const { info } = chosen[i]!
    const old = last?.look.files.get(name)
    // Two changes within one tick of the disk's clock look the same, so a file changed just before the last look is read again.
    if (old && old.stamp === stampOf(info) && old.changedAt < last!.at - 3_000 && contents.has(old.hash)) { out.files.set(name, old); return }
    const { data, seen } = await readCalm(path.join(root, name))
    const hash = hashOf(data)
    await writer.add(hash, data)
    out.files.set(name, { hash, bytes: data.length, mode: Number(seen.mode & 0o777n), stamp: stampOf(seen), changedAt: changedAt(seen) })
  })
  out.skipped.sort((a, b) => (a.path < b.path ? -1 : 1))
}

const changedAt = (s: BigIntStats): number => Math.max(Number(s.mtimeMs), Number(s.ctimeMs))
const stampOf = (s: BigIntStats): string => `${s.size}-${s.mtimeNs}-${s.ctimeNs}-${s.mode & 0o777n}`

/** Reads a file, and again if somebody was writing to it meanwhile. */
async function readCalm(file: string): Promise<{ data: Buffer; seen: BigIntStats }> {
  const f = await open(file, 'r')
  try {
    for (let tries = 0; ; tries++) {
      const seen = await f.stat({ bigint: true })
      const parts: Buffer[] = []
      for (let at = 0; ;) {
        const part = Buffer.alloc(Math.max(Number(seen.size) - at, 0) + 1)
        const { bytesRead } = await f.read(part, 0, part.length, at)
        if (!bytesRead) break
        parts.push(part.subarray(0, bytesRead))
        at += bytesRead
      }
      if (tries >= 2 || stampOf(await f.stat({ bigint: true })) === stampOf(seen)) return { data: parts.length === 1 ? parts[0]! : Buffer.concat(parts), seen }
    }
  } finally { await f.close() }
}

async function rulesOf(file: string): Promise<Ignore> {
  const rules = ignore({ ignorecase: process.platform !== 'linux' })
  const info = await lstat(file).catch(() => null)
  return info?.isFile() && info.size < 1e6 ? rules.add((await readFile(file, 'utf8').catch(() => '')).replace(/^\uFEFF/, '')) : rules
}

/** The rules closest to the file decide first, as in git. */
function ignored(all: Rules, name: string): boolean {
  for (const { base, rules } of all) {
    const r = rules.test(name.slice(base.length))
    if (r.ignored) return true
    if (r.unignored) return false
  }
  return false
}

/** What a look says about a path: the file, null for "there was none", or undefined for "can't tell". */
export function at(l: Look, name: string): Seen | null | undefined {
  const file = l.files.get(name)
  if (file) return file
  if (l.folders.has(name)) return null
  for (let p = name; p; p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '') if (l.unknown.has(p)) return undefined
  for (let p = folded(name); l.absent.size && p; p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '') if (l.absent.has(p)) return null
  return l.partial ? undefined : null
}
/** Windows and macOS don't tell capitals apart. */
const folded = (name: string): string => (process.platform === 'linux' ? name : name.toLowerCase())
