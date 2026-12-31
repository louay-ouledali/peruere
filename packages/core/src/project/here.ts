import { watch, type FSWatcher } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { HERE_LIMITS, type Here, type HereFile, type HereRunning, type Repository } from '@app/shared'
import { git, topOf } from '../team/git.ts'
import { oneLine } from './history.ts'

const SKIP = new Set(['node_modules', '.git']), EVERY = 2_000

/** The folders with a repository of their own: the folder itself and up to two levels below. */
async function repositories(folder: string, until: number): Promise<{ all: string[]; more: boolean }> {
  const all: string[] = topOf(folder) ? [folder] : []
  let row = [folder], more = false
  for (let depth = 1; depth <= 2 && !more; depth++) {
    const next: string[] = []
    for (const dir of row) {
      if (Date.now() > until || all.length >= HERE_LIMITS.repositories) { more = true; break }
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (!e.isDirectory() || SKIP.has(e.name)) continue
        const at = path.join(dir, e.name)
        next.push(at)
        if (existsSync(path.join(at, '.git'))) { if (all.length < HERE_LIMITS.repositories) all.push(at); else more = true }
      }
    }
    row = next
  }
  return { all, more }
}

/** One `git status`, read. null: it took too long or git would not. */
async function status(folder: string, repo: string, ms: number): Promise<{ repository: Repository; files: { full: string; how: HereFile['how'] }[] } | null> {
  if (ms < 1) return null
  let out: string
  try { out = String(await git(repo, ['status', '--porcelain=v1', '-z', '--branch', '--no-renames', '--', '.'], { ms, most: 2e6 })) } catch { return null }
  const [head = '', ...rest] = out.split('\0').filter(Boolean)
  // "## main...origin/main [ahead 2]", "## No commits yet on main", "## HEAD (no branch)"
  const branch = /^## (?:No commits yet on )?(?!HEAD \()(.+?)(?:\.\.\.|$| \[)/.exec(head)?.[1] ?? '', ahead = Number(/\[ahead (\d+)/.exec(head)?.[1] ?? 0)
  // What git names is from the top of the repository, which can lie above the folder.
  const top = existsSync(path.join(repo, '.git')) ? repo : topOf(repo) ?? repo
  const files = rest.map((l) => { const code = l.slice(0, 2); return { full: path.join(top, l.slice(3)), how: code === '??' || code.includes('A') ? 'new' as const : code.includes('D') ? 'gone' as const : 'changed' as const } })
  const rel = path.relative(folder, repo).replaceAll('\\', '/') || '.'
  return { repository: { path: rel, name: oneLine(path.basename(repo), 100), branch: oneLine(branch, 100), changed: files.length, ahead }, files }
}

/** A look at the folder that never takes much longer than it may. */
export async function lookAround(folder: string, ms = HERE_LIMITS.ms): Promise<Omit<Here, 'running' | 'folder'>> {
  const until = Date.now() + ms, found = await repositories(folder, until), seen = await Promise.all(found.all.map((r) => status(folder, r, until - Date.now())))
  const good = seen.filter((s) => s !== null)
  // A repository below another one shows up there as a new folder. It is named for itself.
  const own = new Set(found.all.map((r) => path.resolve(r))), files = good.flatMap((s) => s.files).filter((f) => !own.has(path.resolve(f.full)))
  let cut = false
  const dated: (HereFile & { time: number })[] = []
  for (let i = 0; i < files.length; i += 50) {
    if (Date.now() > until + ms) { cut = true; break }
    dated.push(...await Promise.all(files.slice(i, i + 50).map(async (f) => {
      const time = (await stat(f.how === 'gone' ? path.dirname(f.full) : f.full).catch(() => null))?.mtimeMs ?? 0
      return { path: path.relative(folder, f.full).replaceAll('\\', '/'), at: new Date(time).toISOString(), how: f.how, time }
    })))
  }
  return {
    repositories: good.map((s) => s.repository),
    changed: dated.sort((a, b) => b.time - a.time).slice(0, HERE_LIMITS.changed).map(({ time: _, ...f }) => f),
    ...(found.more || cut || good.length < seen.length ? { more: true as const } : {}),
  }
}

interface HereOptions { /** The folder of this chat, or null. */ folder: (sessionId: string) => string | null; running: (sessionId: string, folder: string) => HereRunning[]; push: (sessionId: string, here: Here) => void; every?: number }

interface Watching {
  folder: string
  viewers: Set<object>
  said: string
  watch: FSWatcher | null
  timer: ReturnType<typeof setTimeout> | null
}

/** Looks into a chat on request, and keeps looking while a window watches it. */
export class Surroundings {
  #o: HereOptions
  #watching = new Map<string, Watching>()
  constructor(o: HereOptions) { this.#o = o }
  async look(sessionId: string): Promise<Here> {
    return this.#now(sessionId, this.#o.folder(sessionId))
  }
  wants(connection: object, sessionId: string): boolean {
    return this.#watching.get(sessionId)?.viewers.has(connection) ?? false
  }
  async want(connection: object, sessionId: string | null): Promise<Here | null> {
    for (const [id, at] of this.#watching) {
      if (id !== sessionId && at.viewers.delete(connection) && !at.viewers.size) this.forget(id)
    }
    if (!sessionId) return null
    const folder = this.#o.folder(sessionId)
    if (!folder) { this.forget(sessionId); return this.#now(sessionId, null) }

    let at = this.#watching.get(sessionId)
    if (at?.folder !== folder) {
      const viewers = at?.viewers ?? new Set<object>()
      this.forget(sessionId)
      const next: Watching = { folder, viewers, said: '', watch: null, timer: null }
      // Where a folder can't be watched, what runs still tells.
      try {
        next.watch = watch(folder, { recursive: true, persistent: false }, (_, name) => {
          if (!/(^|[\\/])node_modules([\\/]|$)/.test(String(name)) && this.#watching.get(sessionId) === next) this.#changed(sessionId, next)
        }).on('error', () => {})
      } catch { /* not this folder */ }
      this.#watching.set(sessionId, next)
      at = next
    }
    at.viewers.add(connection)
    const here = await this.#now(sessionId, folder)
    this.#tell(sessionId, at, here)
    return here
  }
  async #now(sessionId: string, folder: string | null): Promise<Here> {
    if (!folder) return { folder: null, repositories: [], changed: [], running: [] }
    return { folder, ...await lookAround(folder), running: this.#o.running(sessionId, folder) }
  }
  /** Something may be different. It is looked at once, after a short while. */
  changed(): void { for (const [id, at] of this.#watching) this.#changed(id, at) }
  #changed(id: string, at: Watching): void {
    if (at.timer) return
    at.timer = setTimeout(() => {
      at.timer = null
      if (this.#watching.get(id) !== at) return
      void this.#now(id, at.folder).then((here) => this.#tell(id, at, here)).catch(() => {})
    }, this.#o.every ?? EVERY)
    at.timer.unref?.()
  }
  #tell(id: string, at: Watching, here: Here): void {
    if (this.#watching.get(id) !== at) return
    const before = at.said, said = JSON.stringify(here)
    if (said === before) return
    at.said = said
    if (before) this.#o.push(id, here)
  }
  forget(sessionId: string): void {
    const at = this.#watching.get(sessionId)
    if (!at) return
    this.#watching.delete(sessionId)
    at.watch?.close()
    if (at.timer) clearTimeout(at.timer)
  }
  close(): void { for (const id of this.#watching.keys()) this.forget(id) }
}
