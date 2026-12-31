import { createHash } from 'node:crypto'
import { constants, createReadStream, existsSync, realpathSync, statSync } from 'node:fs'
import { copyFile, link, mkdir, readdir, readFile, rm, rmdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { BringWay, FoundModel, InstalledModel, ModelCompatibility, OtherProgram } from '@app/shared'
import { codeOf, freeSpace, gigabytes, isSafeName } from './files.ts'
import { GgufError, readGguf, type GgufDetails } from './gguf.ts'
import { canTalk } from './kinds.ts'
import { roleOf, stem } from './library.ts'

export interface BringOptions {
  home?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  /** Folders that are never opened, whoever points there. */
  never?: string[]
  /** Where models of the app live. */
  into: () => string
  models: () => InstalledModel[]
  compatibility?: (arch: string) => ModelCompatibility | Promise<ModelCompatibility>
  /** Takes files over that are ready. `own`: the app made them, so it may delete them later. */
  add: (name: string, files: { path: string; role: 'weights' | 'vision' }[], own: boolean) => Promise<InstalledModel>
}
interface Seen { found: FoundModel; files: { path: string; as: string; role: 'weights' | 'vision'; sha?: string }[] }
const MOST = { files: 3_000, depth: 5, models: 300, manifest: 1e6 }

/** Reads what other programs keep. Their files are never changed, moved or deleted: a second name and a copy are made in the app's own folder. */
export class Bring {
  #o: BringOptions
  #seen = new Map<string, Seen>()
  constructor(o: BringOptions) { this.#o = o }
  get #home(): string { return this.#o.home ?? homedir() }

  /** The known places of one program, and no others. */
  places(program: OtherProgram): string[] {
    const env = this.#o.env ?? process.env, home = this.#home, os = this.#o.platform ?? process.platform
    const local = os === 'win32' ? env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local') : os === 'darwin' ? path.join(home, 'Library', 'Application Support') : env.XDG_DATA_HOME ?? path.join(home, '.local', 'share')
    const roaming = os === 'win32' ? env.APPDATA ?? path.join(home, 'AppData', 'Roaming') : os === 'darwin' ? local : env.XDG_CONFIG_HOME ?? path.join(home, '.config'), cache = os === 'win32' ? local : os === 'darwin' ? path.join(home, 'Library', 'Caches') : env.XDG_CACHE_HOME ?? path.join(home, '.cache')
    const all: Record<OtherProgram, (string | undefined)[]> = {
      ollama: [env.OLLAMA_MODELS, path.join(home, '.ollama', 'models'), ...(os === 'linux' ? ['/usr/share/ollama/.ollama/models'] : [])],
      lmstudio: [path.join(home, '.lmstudio', 'models'), path.join(home, '.cache', 'lm-studio', 'models')], jan: [path.join(roaming, 'Jan', 'data', 'llamacpp', 'models'), path.join(roaming, 'Jan', 'data', 'models')], gpt4all: [path.join(local, 'nomic.ai', 'GPT4All')],
      huggingface: [env.HF_HUB_CACHE, env.HF_HOME && path.join(env.HF_HOME, 'hub'), path.join(home, '.cache', 'huggingface', 'hub')], llamacpp: [env.LLAMA_CACHE, path.join(cache, 'llama.cpp')],
    }
    return [...new Set(all[program].filter((p): p is string => !!p && path.isAbsolute(p)).map((p) => path.resolve(p)))]
  }
  /** Looks through links too, so nothing leads into such a folder by another name. */
  #closed(file: string): boolean {
    const real = (p: string): string => { try { return realpathSync.native(p) } catch { return path.resolve(p) } }, low = (p: string): string => (process.platform === 'linux' ? p : p.toLowerCase())
    const at = [path.resolve(file), real(file)].map(low)
    return (this.#o.never ?? [path.join(this.#home, 'AI')]).flatMap((n) => [path.resolve(n), real(n)]).map(low).some((n) => at.some((a) => a === n || a.startsWith(n + path.sep)))
  }

  /** Only after a click, and only in the known places of this one program. */
  async look(program: OtherProgram): Promise<FoundModel[]> {
    for (const [id, s] of this.#seen) if (s.found.program === program) this.#seen.delete(id)
    const out: Seen[] = []
    for (const place of this.places(program)) {
      if (this.#closed(place) || !statSync(place, { throwIfNoEntry: false })?.isDirectory()) continue
      out.push(...await (program === 'ollama' ? this.#ollama(place) : this.#folder(program, place)))
      if (out.length >= MOST.models) break
    }
    for (const s of out) this.#seen.set(s.found.id, s)
    return out.map((s) => s.found).sort((a, b) => a.name.localeCompare(b.name))
  }

  async #describe(program: OtherProgram, name: string, files: Seen['files']): Promise<Seen> {
    const id = createHash('sha256').update(`${program}\n${files.map((f) => f.path).join('\n')}`).digest('hex').slice(0, 16), first = files.find((f) => f.role === 'weights')!, into = this.#o.into()
    let facts: GgufDetails | null = null, problem: string | undefined, warning: string | undefined
    try {
      facts = await readGguf(first.path)
      if (facts.role !== 'weights') problem = 'This file is only a helper for a model.'
      else {
        const status = await (this.#o.compatibility ?? canTalk)(facts.arch)
        if (status.state === 'no') problem = `The engine of this app doesn't know this family (${facts.arch}).`
        else if (status.state === 'newer') warning = `This model needs engine ${status.version} before it can be tried in chats.`
        else if (status.state === 'maybe') warning = 'The app will try this model before offering it for chats.'
        else if (!facts.hasChatTemplate) warning = 'The file doesn\'t say how a talk is written down for it, so its answers may be odd.'
      }
    } catch (e) { problem = e instanceof GgufError ? e.message : 'This file can\'t be read.' }
    const real = files.map((f) => { try { return statSync(f.path) } catch { return null } }), there = nearest(into), gone = real.some((s) => !s)
    if (gone) problem = 'A part of this model is missing.'
    return { files, found: {
      id, program, name, bytes: real.reduce((n, s) => n + (s?.size ?? 0), 0), arch: facts?.arch ?? null, quant: facts?.quant ?? null, contextMax: facts?.contextMax ?? null, pictures: files.some((f) => f.role === 'vision'), ...(problem ? { problem } : {}), ...(warning ? { warning } : {}),
      canLink: !gone && there !== null && real.every((s) => s!.dev === there), here: this.#o.models().some((m) => m.files.some((f) => { const s = statSync(f.path, { throwIfNoEntry: false }), r = real[files.indexOf(first)]; return !!s && !!r && s.ino === r.ino && s.dev === r.dev && s.ino !== 0 })),
    } }
  }

  /** Ollama names its files by their sum and keeps beside them which is which. */
  async #ollama(root: string): Promise<Seen[]> {
    const out: Seen[] = [], manifests = path.join(root, 'manifests')
    for (const file of await filesUnder(manifests, () => true, (p) => this.#closed(p))) {
      if (out.length >= MOST.models) break
      let layers: unknown
      try { if (statSync(file).size > MOST.manifest) continue; layers = (JSON.parse(await readFile(file, 'utf8')) as { layers?: unknown }).layers } catch { continue }
      if (!Array.isArray(layers)) continue
      const of = (kind: string): { path: string; sha: string }[] => layers.flatMap((l: { mediaType?: unknown; digest?: unknown } | null) => { const sum = typeof l?.digest === 'string' ? /^sha256:([0-9a-f]{64})$/.exec(l.digest)?.[1] : undefined; return sum && l!.mediaType === `application/vnd.ollama.image.${kind}` ? [{ path: path.join(root, 'blobs', `sha256-${sum}`), sha: sum }] : [] })
      const weights = of('model'), eyes = of('projector')
      // A model in the cloud of Ollama has no file here.
      if (!weights.length || [...weights, ...eyes].some((f) => this.#closed(f.path))) continue
      const parts = path.relative(manifests, file).split(path.sep), tag = parts.pop()!, name = `${parts.slice(1).join('/').replace(/^library\//, '')}${tag === 'latest' ? '' : ` ${tag}`}`, plain = name.replace(/[^\w.-]+/g, '-').slice(0, 80)
      const files = [...weights.map((f, i): Seen['files'][number] => ({ ...f, role: 'weights', as: weights.length > 1 ? `${plain}-${String(i + 1).padStart(5, '0')}-of-${String(weights.length).padStart(5, '0')}.gguf` : `${plain}.gguf` })), ...eyes.slice(0, 1).map((f): Seen['files'][number] => ({ ...f, role: 'vision', as: `mmproj-${plain}.gguf` }))]
      out.push(await this.#describe('ollama', name, files))
    }
    return out
  }
  /** All others keep files with their names. */
  async #folder(program: OtherProgram, root: string): Promise<Seen[]> {
    const files = await filesUnder(root, (n) => /\.gguf$/i.test(n), (p) => this.#closed(p)), out: Seen[] = []
    for (const [folder, all] of Map.groupBy(files, (f) => path.dirname(f))) {
      const weights = all.filter((f) => roleOf(path.basename(f)) === 'weights' && Number(/-(\d{5})-of-\d{5}\.gguf$/i.exec(f)?.[1] ?? 1) === 1), eyes = all.filter((f) => roleOf(path.basename(f)) === 'vision')
      for (const w of weights) {
        if (out.length >= MOST.models) return out
        const parts = /-00001-of-(\d{5})\.gguf$/i.exec(w), rest = parts ? Array.from({ length: Math.min(200, Number(parts[1])) }, (_, i) => w.replace(/-00001-of-/i, `-${String(i + 1).padStart(5, '0')}-of-`)) : [w]
        const eye = eyes.find((e) => weights.length === 1 || stem(e) === stem(w))
        const plain = path.basename(w).replace(/(-\d{5}-of-\d{5})?\.gguf$/i, '')
        // Jan calls every file model.gguf, so the folder has the name.
        out.push(await this.#describe(program, /^model$/i.test(plain) ? path.basename(folder) : plain, [...rest.map((p) => ({ path: p, as: path.basename(p), role: 'weights' as const })), ...(eye ? [{ path: eye, as: path.basename(eye), role: 'vision' as const }] : [])]))
      }
    }
    return out
  }

  /** Takes a model over that `look` has shown. */
  async take(id: string, way: BringWay): Promise<InstalledModel> {
    const s = this.#seen.get(id)
    if (!s) throw new Error('Look for the models once more, then choose it again.')
    if (s.found.problem) throw new Error(s.found.problem)
    if (s.files.some((f) => this.#closed(f.path))) throw new Error('The app doesn\'t open this folder.')
    if (s.files.some((f) => !isSafeName(f.as))) throw new Error('A file has a name that is not safe on every computer, so the app leaves it alone.')
    for (const f of s.files) if (f.sha && await sumOf(f.path) !== f.sha) throw new Error('This file is not complete or was changed. Fetch it once more in the other program.')
    if (way === 'there') return this.#o.add(s.found.name, s.files.map(({ path: p, role }) => ({ path: p, role })), false)
    if (way === 'link' && !s.found.canLink) throw new Error('A second name only works on the same disk. Use it where it is, or copy it.')
    const folder = path.join(this.#o.into(), `brought-${id}`), free = way === 'copy' ? await freeSpace(this.#o.into()) : null
    if (free !== null && free < s.found.bytes + 1e9) throw new Error(`There is not enough room. This needs ${gigabytes(s.found.bytes)}.`)
    const made: string[] = [], fresh = !existsSync(folder)
    try {
      await mkdir(folder, { recursive: true })
      for (const f of s.files) {
        const to = path.join(folder, f.as)
        // The other program may keep links of its own, so the real file is taken.
        const from = realpathSync(f.path)
        if (way === 'link') await link(from, to); else await copyFile(from, to, constants.COPYFILE_EXCL)
        made.push(to)
      }
      return await this.#o.add(s.found.name, s.files.map((f) => ({ path: path.join(folder, f.as), role: f.role })), true)
    } catch (e) {
      for (const f of made) await rm(f, { force: true }).catch(() => {})
      if (fresh) await rmdir(folder).catch(() => {})
      throw codeOf(e) === 'EEXIST' ? new Error('This model was brought here before.') : ['EXDEV', 'EPERM', 'ENOTSUP', 'EMLINK'].includes(codeOf(e)) && way === 'link' ? new Error('This disk can\'t give a file a second name. Use it where it is, or copy it.') : e
    }
  }
}

/** The disk of the nearest folder that exists. */
function nearest(folder: string): number | null { for (let at = path.resolve(folder); ; at = path.dirname(at)) { const s = statSync(at, { throwIfNoEntry: false }); if (s) return s.dev; if (path.dirname(at) === at) return null } }
async function sumOf(file: string): Promise<string> { const sum = createHash('sha256'); for await (const part of createReadStream(file, { highWaterMark: 1 << 20 })) sum.update(part as Buffer); return sum.digest('hex') }
/** Files below a folder. Links to folders are not followed, and links to files only when they don't lead into a closed one. */
async function filesUnder(root: string, wanted: (name: string) => boolean, closed: (p: string) => boolean): Promise<string[]> {
  const out: string[] = []
  const walk = async (folder: string, depth: number): Promise<void> => {
    if (closed(folder)) return
    for (const n of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if (out.length >= MOST.files) return
      const at = path.join(folder, n.name)
      if (n.isDirectory()) { if (depth < MOST.depth) await walk(at, depth + 1) } else if (wanted(n.name) && !closed(at) && statSync(at, { throwIfNoEntry: false })?.isFile()) out.push(at)
    }
  }
  await walk(root, 0)
  return out
}
