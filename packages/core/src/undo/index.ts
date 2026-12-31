import { randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, type Stats } from 'node:fs'
import { lstat, mkdir, open, readFile, realpath, rename, rm, rmdir } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { FileChange } from '@app/shared'
import type { Undo } from '../parts.ts'
import { codeOf, readState, writeState } from '../store/files.ts'
import { compare } from './compare.ts'
import { Contents, hashOf } from './contents.ts'
import { at, LIMITS, look, lookAt, type Limits, type Look, type Seen } from './look.ts'

/** `single`: only some files were asked for, so it can't serve as the start of the next full look. */
interface Snapshot { id: string; folder: string; at: number; single: boolean; look: Look }
type Left = { path: string; why: string }[]

const WHY = {
  changed: 'This file was changed again afterwards.',
  madeAgain: 'A new file with this name was made afterwards.',
  gone: 'This file was deleted afterwards.',
  link: 'The folder it was in is now a link to another place.',
  damaged: 'The remembered copy is damaged.',
  busy: 'Another program is using this file, or the app may not change it.',
  full: 'The disk is full.',
  blocked: 'Something else is in its place now.',
}

/** Opens the memory for undo. `folder` belongs to the app; nothing of it is ever put into the user's folders. */
export async function openUndo(folder: string, limits: Partial<Limits> = {}): Promise<Undo> {
  const lists = path.join(folder, 'snapshots')
  mkdirSync(lists, { recursive: true, mode: 0o700 })
  const own = await realpath(folder)
  const contents = new Contents(path.join(folder, 'contents'))
  const latest = new Map<string, Snapshot | null>()
  const fileOf = (id: string): string => path.join(lists, `${id}.json`)
  const ids = (): string[] => readdirSync(lists).flatMap((n) => /^([0-9a-f]{24})\.json$/.exec(n)?.[1] ?? [])

  const load = (id: string): Snapshot => {
    const s = /^[0-9a-f]{24}$/.test(id) ? unpack(id, readState(fileOf(id))) : null
    if (!s) throw new Error('The remembered state is missing or damaged, so nothing was changed.')
    return s
  }
  const pair = (before: string, after: string): [Snapshot, Snapshot] => {
    const [a, b] = [load(before), load(after)]
    if (a.folder !== b.folder) throw new Error('These two states belong to different folders.')
    return [a, b]
  }
  // Look up a predecessor only when the first full snapshot of this folder needs it.
  const previous = (root: string): Snapshot | null => {
    if (!latest.has(root)) {
      let newest: Snapshot | null = null
      for (const id of ids()) {
        const s = unpack(id, readState(fileOf(id)))
        if (s && !s.single && s.folder === root && s.at > (newest?.at ?? 0)) newest = s
      }
      latest.set(root, newest)
    }
    return latest.get(root) ?? null
  }

  // One thing at a time: cleaning up while a snapshot is being made would take its contents away.
  let turn: Promise<unknown> = Promise.resolve()
  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = turn.then(work)
    turn = mine.catch(() => {})
    return mine
  }

  return {
    snapshot: (from, only) => queued(async () => {
      if (!path.isAbsolute(from)) throw new Error('Give the full path of the folder.')
      const root = await realpath(from).catch(() => { throw new Error('This folder was not found.') })
      if (root === own || root.startsWith(own + path.sep)) throw new Error('This folder belongs to the app itself.')
      const s: Snapshot = { id: randomBytes(12).toString('hex'), folder: root, at: Date.now(), single: only !== undefined, look: null! }
      const writer = contents.writer()
      try {
        s.look = only ? await lookAt(root, only, contents, writer, own, { ...LIMITS, ...limits }) : await look(root, contents, writer, previous(root), own, { ...LIMITS, ...limits })
        await writer.finish()
      } catch (e) { await writer.drop(); throw e }
      writeState(fileOf(s.id), pack(s))
      if (!only) latest.set(root, s)
      return { id: s.id, skipped: s.look.skipped.map((x) => ({ ...x })) }
    }),

    changes: (before, after) => queued(async () => {
      const [a, b] = pair(before, after)
      const out: FileChange[] = []
      for (const [name, was, is] of differences(a.look, b.look)) {
        const [old, now] = [was && await contents.get(was.hash), is && await contents.get(is.hash)]
        out.push(compare(name, was ? old ?? undefined : null, is ? now ?? undefined : null))
      }
      return out
    }),

    restore: (from, before, after, only) => queued(async () => {
      const [a, b] = pair(before, after)
      const root = await realpath(from).catch(() => { throw new Error('This folder was not found.') })
      if (root !== a.folder) throw new Error('These states belong to another folder, so nothing was changed.')
      const restored: string[] = []
      const left: Left = []
      const all = differences(a.look, b.look).filter(([name]) => !only || only.has(name)), around = (folder: string): boolean => !only || [...only].some((f) => f.startsWith(`${folder}/`))
      const attempt = async (name: string, work: () => Promise<string | null>): Promise<void> => {
        let why: string | null
        try { why = await insideOnly(root, name) ?? await work() } catch (e) {
          const code = codeOf(e)
          why = ['ENOSPC', 'EDQUOT'].includes(code) ? WHY.full : ['EBUSY', 'EPERM', 'EACCES', 'EROFS'].includes(code) ? WHY.busy : ['EISDIR', 'ENOTDIR', 'EEXIST', 'ENOTEMPTY'].includes(code) ? WHY.blocked : null
          if (why === null) why = `It could not be brought back (${code || (e instanceof Error ? e.message : 'unknown')}).`
        }
        if (why === '') return
        if (why === null) restored.push(name)
        else left.push({ path: name, why })
      }

      // Added files go first: one of them may sit where a folder or a file with other capitals was.
      for (const [name, was, is] of all) {
        if (was || !is) continue
        await attempt(name, async () => {
          const check = async (): Promise<string | null> => {
            const now = await current(root, name)
            return !now ? '' : now === 'other' ? WHY.blocked : now.hash !== is.hash ? WHY.changed : null
          }
          return await changing(() => rm(path.join(root, name)), check)
        })
      }
      // Then the folders that came with them, the deepest first. rmdir only takes empty ones.
      for (const f of [...b.look.folders].filter((f) => !a.look.folders.has(f) && at(a.look, f) !== undefined && around(f)).sort((x, y) => y.length - x.length)) {
        if (await insideOnly(root, f).catch(() => '') === null && (await lstat(path.join(root, f)).catch(() => null))?.isDirectory()) await rmdir(path.join(root, f)).catch(() => {})
      }
      for (const f of [...a.look.folders].filter((f) => !b.look.folders.has(f) && at(b.look, f) !== undefined && around(f)).sort((x, y) => x.length - y.length)) {
        if (await insideOnly(root, f).catch(() => '') === null) await mkdir(path.join(root, f)).catch(() => {})
      }
      for (const [name, was, is] of all) {
        if (!was) continue
        await attempt(name, async () => {
          /** null: go ahead. '' : it's already as it was. */
          const check = async (): Promise<string | null> => {
            const now = await current(root, name)
            if (now === 'other') return WHY.blocked
            if (now?.hash === was.hash && sameMode(now, was)) return ''
            if (!is) return now ? WHY.madeAgain : null
            return !now ? WHY.gone : now.hash === is.hash ? null : WHY.changed
          }
          const first = await check()
          if (first !== null) return first
          const data = await contents.get(was.hash)
          if (!data) return WHY.damaged
          return await swapIn(path.join(root, name), data, was.mode, async () => await insideOnly(root, name) ?? await check())
        })
      }
      return { restored: restored.sort(), left: left.sort((x, y) => (x.path < y.path ? -1 : 1)) }
    }),

    read: (snapshot, name) => queued(async () => { const was = at(load(snapshot).look, name); return was ? await contents.get(was.hash) ?? undefined : was }),

    keepOnly: (keep) => queued(async () => {
      const wanted = new Set(keep)
      const used = new Set<string>()
      let unread = false
      for (const [root, s] of latest) if (s && !wanted.has(s.id)) latest.delete(root)
      for (const id of ids()) {
        if (!wanted.has(id)) { await rm(fileOf(id), { force: true }); continue }
        const s = unpack(id, readState(fileOf(id)))
        if (s) for (const f of s.look.files.values()) used.add(f.hash)
        else unread = true
      }
      // If a wanted list can't be read just now, it can't be known what it needs.
      if (!unread) await contents.clean(used)
    }),
  }
}

/** Every path whose state is known on both sides and differs. */
function differences(a: Look, b: Look): [name: string, was: Seen | null, is: Seen | null][] {
  const out: [string, Seen | null, Seen | null][] = []
  for (const name of [...new Set([...a.files.keys(), ...b.files.keys()])].sort()) {
    const [was, is] = [at(a, name), at(b, name)]
    if (was === undefined || is === undefined) continue
    if (was && is && was.hash === is.hash && sameMode(was, is)) continue
    out.push([name, was, is])
  }
  return out
}
/** Windows has no such rights, and makes them up. */
const sameMode = (a: { mode: number }, b: { mode: number }): boolean => process.platform === 'win32' || a.mode === b.mode

/** Makes sure that no folder on the way is a link by now, which could lead out of the user's folder. */
async function insideOnly(root: string, name: string): Promise<string | null> {
  const parts = name.split('/')
  for (let i = 1; i < parts.length; i++) {
    const info = await lstat(path.join(root, ...parts.slice(0, i))).catch((e: unknown) => { if (codeOf(e) === 'ENOENT') return null; throw e })
    if (!info) return null
    if (info.isSymbolicLink()) return WHY.link
    if (!info.isDirectory()) return WHY.blocked
  }
  return null
}

async function current(root: string, name: string): Promise<{ hash: string; mode: number } | 'other' | null> {
  const file = path.join(root, name)
  let info: Stats
  try { info = await lstat(file) } catch (e) { if (['ENOENT', 'ENOTDIR'].includes(codeOf(e))) return null; throw e }
  if (!info.isFile()) return 'other'
  if (info.size > LIMITS.fileBytes * 4) return { hash: '', mode: info.mode & 0o777 } // never remembered at this size, so it did change
  return { hash: hashOf(await patiently(() => readFile(file))), mode: info.mode & 0o777 }
}

/** Writes the whole file next to its place and swaps it in, so there is never half a file. `check` has the last word before the swap. */
async function swapIn(file: string, data: Buffer, mode: number, check: () => Promise<string | null>): Promise<string | null> {
  await mkdir(path.dirname(file), { recursive: true })
  const fresh = path.join(path.dirname(file), `.undo-${randomBytes(6).toString('hex')}`)
  try {
    const f = await open(fresh, 'wx', 0o600)
    try {
      await f.writeFile(data)
      if (process.platform !== 'win32') await f.chmod(mode)
      await f.sync()
    } finally { await f.close() }
    return await changing(() => rename(fresh, file), check)
  } finally { await rm(fresh, { force: true }).catch(() => {}) }
}

/** A virus scanner or an editor holds a file for a moment. More than about half a second means it's really in use. */
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    try { return await work() } catch (e) {
      if (tries >= 4 || !['EBUSY', 'EPERM', 'EACCES'].includes(codeOf(e))) throw e
      await wait(40 * 2 ** tries)
    }
  }
}

/** The same for a change. It is looked at again before each try, because the program that held the file may have saved it. */
async function changing(work: () => Promise<void>, check: () => Promise<string | null>): Promise<string | null> {
  for (let tries = 0; ; tries++) {
    const why = await check()
    if (why !== null) return why
    try { await work(); return null } catch (e) {
      if (tries >= 4 || !['EBUSY', 'EPERM', 'EACCES'].includes(codeOf(e))) throw e
      await wait(40 * 2 ** tries)
    }
  }
}

function pack(s: Snapshot): unknown {
  const { files, folders, unknown, absent, partial } = s.look
  return { folder: s.folder, at: s.at, single: s.single, partial, absent: [...absent], folders: [...folders], unknown: [...unknown], files: [...files].map(([name, f]) => [name, f.hash, f.bytes, f.mode, f.stamp, f.changedAt]) }
}

/** Reads a list back. One doubtful line makes all of it invalid: files are written and removed by it. */
function unpack(id: string, saved: unknown): Snapshot | null {
  const s = saved as { folder: string; at: number; single: boolean; partial: boolean; absent: string[]; folders: string[]; unknown: string[]; files: [string, string, number, number, string, number][] } | null
  if (!s || typeof s.folder !== 'string' || typeof s.at !== 'number' || typeof s.partial !== 'boolean' || typeof s.single !== 'boolean' || ![s.absent, s.folders, s.unknown, s.files].every(Array.isArray)) return null
  const safe = (p: unknown): boolean => typeof p === 'string' && p !== '' && p.split('/').every((x) => x !== '' && x !== '.' && x !== '..' && !(process.platform === 'win32' && /[\\:]/.test(x)))
  if (![...s.folders, ...s.unknown, ...s.absent].every(safe)) return null
  const files = new Map<string, Seen>()
  for (const f of s.files) {
    if (!Array.isArray(f) || !safe(f[0]) || !/^[0-9a-f]{64}$/.test(f[1]) || ![f[2], f[3], f[5]].every((n) => typeof n === 'number') || typeof f[4] !== 'string') return null
    files.set(f[0], { hash: f[1], bytes: f[2], mode: f[3], stamp: f[4], changedAt: f[5] })
  }
  return { id, folder: s.folder, at: s.at, single: s.single, look: { absent: new Set(s.absent), files, folders: new Set(s.folders), unknown: new Set(s.unknown), partial: s.partial, skipped: [] } }
}
