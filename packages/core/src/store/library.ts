import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { readdir, rm, rmdir, stat } from 'node:fs/promises'
import path from 'node:path'
import type { EngineBackend, EngineName, FileRole, InstalledEngine, InstalledModel, ModelSpec } from '@app/shared'
import { codeOf, readState, writeState } from './files.ts'
import { GgufError, readGguf, type GgufDetails } from './gguf.ts'
import { canTalk } from './kinds.ts'

/** `own`: paths of the files the app downloaded itself. Only these may ever be deleted. */
type Model = Omit<InstalledModel, 'downloaded'> & { own: string[] }
interface State { models: Model[]; engines: InstalledEngine[] }

const LIMIT = { depth: 6, folders: 5_000, models: 500 }

/** Knows which models and engines are on this computer. It keeps a list; the files stay where they are and as they are. */
export class Library {
  private readonly file: string
  private readonly specs: () => ModelSpec[]
  private state: State

  constructor(stateFile: string, specs: () => ModelSpec[]) {
    this.file = stateFile
    this.specs = specs
    const s = readState(stateFile) as Partial<State> | null
    this.state = {
      models: (Array.isArray(s?.models) ? s.models : []).filter((m) => m && typeof m.id === 'string' && Array.isArray(m.files) && m.files.length > 0 && m.files.every((f) => typeof f?.path === 'string') && m.facts && typeof m.facts === 'object').map((m) => ({ ...m, own: Array.isArray(m.own) ? m.own : [] })),
      engines: (Array.isArray(s?.engines) ? s.engines : []).filter((e) => e && typeof e.id === 'string' && typeof e.folder === 'string' && typeof e.program === 'string'),
    }
  }

  /** Models whose files are there. One on a disk that isn't connected comes back with the disk. */
  models(): InstalledModel[] {
    return this.state.models.filter((m) => m.files.every((f) => isFile(f.path))).map(shown)
  }

  engines(): InstalledEngine[] {
    return this.state.engines.filter((e) => isFile(path.join(e.folder, e.program))).map((e) => ({ ...e }))
  }

  /** Adds a model file, or every model in a folder. Nothing is moved or changed. */
  async addModels(from: string): Promise<InstalledModel[]> {
    if (!path.isAbsolute(from)) throw new Error('Give the full path of the file or folder.')
    const start = path.resolve(from)
    const info = await stat(start).catch(() => null)
    if (!info) throw new Error('This file or folder was not found.')
    if (info.isFile() && !/\.gguf$/i.test(start)) throw new Error('This is not a model file. The app needs files that end in .gguf.')

    const folders = info.isFile() ? [path.dirname(start)] : await foldersUnder(start)
    const found: Omit<Model, 'id' | 'specId' | 'addedAt'>[] = []
    let problem: string | null = null
    for (const folder of folders) {
      const names = await readdir(folder, { withFileTypes: true }).catch(() => [])
      const read: { path: string; facts: GgufDetails }[] = []
      for (const n of names) {
        if (!/\.gguf$/i.test(n.name) || n.isDirectory() || Number(/-(\d{5})-of-\d{5}\.gguf$/i.exec(n.name)?.[1] ?? 1) !== 1) continue
        const file = path.join(folder, n.name)
        try { read.push({ path: file, facts: await readGguf(file) }) } catch (e) {
          if (!(e instanceof GgufError)) throw e
          // With one file chosen, only its own problem matters.
          if (!info.isFile() || same(file, start)) problem ??= e.message
        }
      }
      const weights = read.filter((r) => r.facts.role === 'weights')
      const chosen = info.isFile() ? weights.filter((w) => w.facts.parts.some((p) => same(p.path, start))) : weights
      if (info.isFile() && !chosen.length && !problem) problem = read.some((r) => same(r.path, start)) ? 'This file is only a helper for a model. Choose the model file itself.' : 'This is one part of a model, and the others can\'t be found.'
      for (const w of chosen) found.push(entry(w, read, weights.length))
      if (found.length > LIMIT.models) throw new Error('There are too many models in this folder. Choose a smaller one.')
    }
    if (!found.length) throw new Error(problem ?? 'There is no model in this folder. The app needs files that end in .gguf.')
    const added = found.map((f) => this.put(f))
    this.save()
    return added.map(shown)
  }

  /** Takes over a finished download. `written` are the files the app made itself. */
  async addDownloaded(id: string, name: string, files: { path: string; role: FileRole }[], written: string[], signal?: AbortSignal, source?: InstalledModel['source'], targetEngineId?: string): Promise<void> {
    const first = files.filter((f) => f.role === 'weights').map((f) => f.path).sort()[0]
    if (!first) throw new Error('This download has no model file.')
    const facts = await readGguf(first)
    const list = await Promise.all(files.map(async (f) => ({ path: f.path, bytes: (await stat(f.path)).size, role: f.role })))
    signal?.throwIfAborted()
    const spec = this.specs().find((s) => s.id === id)
    this.state.models = this.state.models.filter((m) => m.id !== id && !same(m.files[0]!.path, first))
    this.state.models.push({ id, specId: spec ? id : null, name, files: list, bytes: total(list), facts: plain(facts), addedAt: new Date().toISOString(), own: files.map((f) => f.path).filter((p) => written.includes(path.basename(p))), ...(source ? { source } : {}),
      ...(targetEngineId ? { chatCheck: { state: 'pending', targetEngineId } } : needsCheck(facts.arch)) })
    this.save()
  }

  /** Takes over files of another program. `own`: the app made them itself, as a copy or a second name. */
  async addBrought(name: string, files: { path: string; role: FileRole }[], own: boolean): Promise<InstalledModel> {
    const first = files.find((f) => f.role === 'weights')
    if (!first) throw new Error('This is not a model.')
    const facts = await readGguf(first.path), list = await Promise.all(files.map(async (f) => ({ path: f.path, bytes: (await stat(f.path)).size, role: f.role })))
    const model = this.put({ name, files: list, bytes: total(list), facts: plain(facts), own: own ? files.map((f) => f.path) : [] })
    this.save()
    return shown(model)
  }

  /** Takes a model off the list. Deletes files only when asked, and only those the app downloaded itself. */
  async removeModel(id: string, deleteFiles: boolean): Promise<void> {
    const model = this.state.models.find((m) => m.id === id)
    if (!model) throw new Error('This model is not in the list.')
    if (deleteFiles) {
      for (const f of model.files) {
        if (!model.own.includes(f.path)) continue
        // Another file may have taken its place since. That one isn't the app's.
        if ((await stat(f.path).catch(() => null))?.size !== f.bytes) continue
        await rm(f.path, { force: true }).catch((e: unknown) => {
          throw new Error(['EBUSY', 'EPERM', 'EACCES'].includes(codeOf(e)) ? 'A program is still using this model. Close it, then try again.' : 'The files could not be deleted.', { cause: e })
        })
      }
      if (model.own.length) await rmdir(path.dirname(model.files[0]!.path)).catch(() => {}) // only works when it is empty
    }
    this.state.models = this.state.models.filter((m) => m !== model)
    this.save()
  }

  /** Adds an engine the user already has. It is recognised by its files and never started here. */
  async addEngine(from: string): Promise<InstalledEngine> {
    if (!path.isAbsolute(from)) throw new Error('Give the full path of the folder.')
    const folder = path.resolve(from)
    const engine = await findEngine(folder)
    const old = this.state.engines.find((e) => same(path.join(e.folder, e.program), path.join(folder, engine.program)))
    if (old?.id.startsWith('github-')) return { ...old }
    const made: InstalledEngine = { id: old?.id ?? `own-${short(folder)}`, folder, ...engine, ...(old?.staged ? { staged: true as const } : {}) }
    this.putEngine(made)
    return { ...made }
  }

  /** Takes an engine off the list. `made` is the folder the app itself unpacked it into: only that is ever deleted. */
  async removeEngine(id: string, made: string): Promise<void> {
    const engine = this.state.engines.find((e) => e.id === id)
    if (!engine) throw new Error('This engine is not in the list.')
    if (same(path.resolve(engine.folder), path.resolve(made))) await rm(made, { recursive: true, force: true }).catch((e: unknown) => { throw new Error('The files could not be deleted, because a program is still using them. Try again in a moment.', { cause: e }) })
    this.state.engines = this.state.engines.filter((e) => e !== engine)
    this.save()
  }

  putEngine(engine: InstalledEngine): void {
    const before = this.state.engines
    this.state.engines = [...this.state.engines.filter((e) => e.id !== engine.id), engine]
    try { this.save() } catch (error) { this.state.engines = before; throw error }
  }

  modelCheck(id: string, check: InstalledModel['chatCheck'], verifiedBy?: string): void {
    const model = this.state.models.find((m) => m.id === id)
    if (!model) return
    if (check) model.chatCheck = check
    else delete model.chatCheck
    if (verifiedBy) model.chatVerifiedBy = verifiedBy
    this.save()
  }

  private put(f: Omit<Model, 'id' | 'specId' | 'addedAt'>): Model {
    const first = f.files[0]!.path
    const old = this.state.models.find((m) => same(m.files[0]!.path, first))
    const weights = f.files.filter((x) => x.role === 'weights')
    // The same official files, by name and exact size, are the model from the store.
    const spec = this.specs().find((s) => {
      const theirs = s.files.filter((x) => x.role === 'weights')
      return theirs.length === weights.length && theirs.every((t) => weights.some((w) => path.basename(w.path) === t.name && w.bytes === t.bytes))
    })
    const free = spec && !this.state.models.some((m) => m !== old && m.id === spec.id)
    const model: Model = {
      ...f, name: spec?.name ?? f.name, id: old?.id ?? (free ? spec.id : `own-${short(first)}`), specId: spec?.id ?? null,
      addedAt: old?.addedAt ?? new Date().toISOString(), own: old?.own ?? f.own,
      ...(old ? (old.chatCheck ? { chatCheck: old.chatCheck } : {}) : needsCheck(f.facts.arch)),
    }
    this.state.models = [...this.state.models.filter((m) => m !== old), model]
    return model
  }

  private save(): void { writeState(this.file, this.state) }
}

function needsCheck(arch: string): Pick<InstalledModel, 'chatCheck'> {
  return canTalk(arch).state === 'yes' ? {} : { chatCheck: { state: 'pending' } }
}

/** Puts a model together with the picture reader and draft file next to it. */
function entry(w: { path: string; facts: GgufDetails }, all: { path: string; facts: GgufDetails }[], models: number): Omit<Model, 'id' | 'specId' | 'addedAt'> {
  const files: InstalledModel['files'] = w.facts.parts.map((p) => ({ path: p.path, bytes: p.bytes, role: 'weights' }))
  for (const role of ['vision', 'draft'] as const) {
    // With several models in one folder, only a helper that carries the model's name is sure to belong to it.
    const helpers = all.filter((r) => r.facts.role === role && (models === 1 || belongs(r.path, w.path)))
    if (helpers.length) for (const p of helpers.sort((a, b) => rank(a.facts.quant) - rank(b.facts.quant) || a.path.localeCompare(b.path))[0]!.facts.parts) files.push({ path: p.path, bytes: p.bytes, role, ...(role === 'draft' ? { draft: helpers[0]!.facts.draftKind } : {}) })
  }
  return { name: w.facts.name ?? path.basename(w.path).replace(/(-\d{5}-of-\d{5})?\.gguf$/i, ''), files, bytes: total(files), facts: plain(w.facts), own: [] }
}

/** F16 is the usual precision for helpers, the larger ones bring nothing. */
export const rank = (quant: string | null): number => { const i = ['F16', 'BF16', 'Q8_0'].indexOf(quant ?? ''); return i < 0 ? 9 : i }
export const stem = (file: string): string => path.basename(file).toLowerCase().replace(/(-\d{5}-of-\d{5})?\.gguf$/, '').replace(/^(mmproj|mtp|draft)[-_.]/, '').replace(/[-_.](ud-)?(i?q\d\w*|bf16|f16|f32|mxfp4|nvfp4|mmproj|mtp|draft)$/, '')
const belongs = (helper: string, weights: string): boolean => stem(helper).length > 3 && stem(helper) === stem(weights)

/** What others see of a model: whether the app downloaded it, without the list of files. */
const shown = ({ own, ...m }: Model): InstalledModel => ({ ...structuredClone(m), downloaded: own.length > 0 })
const isFile = (file: string): boolean => { try { return statSync(file, { throwIfNoEntry: false })?.isFile() ?? false } catch { return false } }
const same = (a: string, b: string): boolean => (process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase())
const total = (files: { bytes: number }[]): number => files.reduce((sum, f) => sum + f.bytes, 0)
/** What a file is for, by its name. */
export const roleOf = (name: string): FileRole => (/mmproj/i.test(name) ? 'vision' : /^mtp-/i.test(name) ? 'draft' : 'weights')
const short = (text: string): string => createHash('sha256').update(process.platform === 'linux' ? text : text.toLowerCase()).digest('hex').slice(0, 12)
const plain = ({ role: _, parts: __, draftKind: ___, ...facts }: GgufDetails): InstalledModel['facts'] => facts

/** A folder and the ones inside it. Links are not followed, so it always ends. */
async function foldersUnder(start: string): Promise<string[]> {
  const all: string[] = []
  const walk = async (folder: string, depth: number): Promise<void> => {
    if (all.push(folder) > LIMIT.folders) throw new Error('This folder holds too many others. Choose a smaller one.')
    if (depth >= LIMIT.depth) return
    for (const n of await readdir(folder, { withFileTypes: true }).catch(() => [])) if (n.isDirectory() && !n.name.startsWith('.') && n.name !== 'node_modules') await walk(path.join(folder, n.name), depth + 1)
  }
  await walk(start, 0)
  return all
}

const PROGRAM = /^llama-server(\.exe)?$/i
const PARTS: [EngineBackend, RegExp][] = [['cuda', /ggml-cuda/i], ['rocm', /ggml-(hip|rocm)/i], ['sycl', /ggml-sycl/i], ['vulkan', /ggml-vulkan/i], ['metal', /ggml-metal/i], ['cpu', /ggml-cpu/i]]

/**
 * ik_llama.cpp keeps everything for every card in one library, where llama.cpp has one for each. Very old llama.cpp had only one too, so its own bench or its name in the path has to be there as well.
 * What the card needs lies next to it then, or the folder is named after it.
 */
function relative(names: string[], place: string): EngineBackend | null {
  if (!names.some((n) => /^(lib)?ggml\.(dll|so|dylib)$/i.test(n)) || names.some((n) => /ggml-base/i.test(n))) return null
  if (!/ik[-_]llama/i.test(place) && !names.some((n) => /^llama-sweep-bench(\.exe)?$/i.test(n))) return null
  return names.some((n) => /cudart|cublas/i.test(n)) || /cuda/i.test(place) ? 'cuda' : 'cpu'
}

/** Finds the server program in a folder, which engine it is, and what kind of card it was built for from the libraries around it. */
export async function findEngine(folder: string): Promise<{ engine: EngineName; program: string; backend: EngineBackend; version: string }> {
  if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new Error('This folder was not found.')
  const inside = (await readdir(folder, { withFileTypes: true })).filter((n) => n.isDirectory()).map((n) => n.name)
  for (const place of ['', 'bin', path.join('build', 'bin'), path.join('build', 'bin', 'Release'), ...inside]) {
    const names = await readdir(path.join(folder, place)).catch(() => [])
    const program = names.find((n) => PROGRAM.test(n) && isFile(path.join(folder, place, n)))
    if (!program) continue
    const near = [...names, ...(path.basename(place) === 'bin' ? await readdir(path.join(folder, place, '..', 'lib')).catch(() => []) : [])]
    const whole = relative(near, path.join(folder, place)), backend = whole ?? PARTS.find(([, part]) => near.some((n) => part.test(n)))?.[0]
    if (!backend) throw new Error('The engine is there, but its libraries are not next to it, so the app can\'t tell which cards it works with.')
    return { engine: whole ? 'ik_llama.cpp' : 'llama.cpp', program: path.join(place, program), backend, version: /(?:^|[-_/\\])(b\d{3,6})(?=$|[-_/\\])/.exec(path.join(folder, place))?.[1] ?? 'unknown' }
  }
  throw new Error('There is no llama.cpp engine in this folder. The app cannot run other engines directly. If this engine serves an OpenAI-compatible API on this computer, use Another server in Connections.')
}
