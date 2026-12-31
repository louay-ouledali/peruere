import { fileId as hubId } from './hub.ts'
import { WHOLE } from './lora-shop.ts'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomInt, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { totalmem } from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { DRAW_LIMITS, type ChatFile, type DrawShape, type Download, type DrawKind, type DrawModel, type Drawn, type DrawNow, type DrawState, type DrawWish, type Hardware, type Lora, type LoraOffer, type LoraSort, type StoreCard } from '@app/shared'
import { heatOf, HeatWatch, type Thermometer } from '../engine/heat.ts'
import { ChatRestoreFailed, Halted } from '../engine/engine.ts'
import { MemoryWatch, type Free } from '../engine/memory.ts'
import { processTools } from '../engine/windows.ts'
import { Downloads, type DownloadOptions } from '../store/downloads.ts'
import { getBytes, getJson, getPage, getText, remoteFile } from '../store/remote.ts'
import { move, readState, writeState } from '../store/files.ts'
import { unpack } from '../store/unpack.ts'
import { ensure } from '../util/paths.ts'
import { message } from '../util/text.ts'
import { drawArgs, howToDraw, inPictureForm, inSentences, plainWords, progress, wordsFile } from './args.ts'
import { picturePart, pictureCard, loraPart } from './description.ts'
import { relevance, type PartDescription } from '../app/register.ts'
import { DRAW_VERSION, OFFERED, programFor, type Offered, type Wording } from './list.ts'
import { LoraShop, type Asks } from './lora-shop.ts'
import { hubHost } from './hub.ts'
import { drawNeeds, finerSize, FINER_STRENGTH, type DrawMeasure } from './needs.ts'
import { renderFiner } from './finer.ts'
import { FACE_BYTES, FACE_CHANGE, FACE_FILE, FACE_SIZE, refineFace } from './face.ts'
import { PictureShop, type BundlePart, type PictureChoice } from './picture-shop.ts'
import { READY, withReady } from './ready.ts'
import { bootPicture, installedRecipes, pictureNews, pictureVersion, PROGRAM, type PictureBuild } from './program.ts'
import { RECIPES, recipeId, recipesOf, type Recipe } from './recipes.ts'
import { weightsOf } from './weights.ts'

/** Downloads of LoRAs have this before the id of their offer. */
const LORA = 'lora '
/** Whose files the pictures are, in the table of all files. No chat has this id. */
export const DRAWN = 'drawn'
type LoraDescription = Pick<Lora, 'about' | 'pictures' | 'terms' | 'fileName'>
type Wanted = Record<string, Pick<LoraOffer, 'id' | 'name' | 'words' | 'license'> & LoraDescription & { recipe?: string }>
interface OwnPart { path: string; bytes: number }
interface OwnModel { id: string; name: string; path: string; kind: string; recipe: string | null; bytes: number; asks?: DrawModel['asks']; local?: Record<string, OwnPart>; fetched?: BundlePart[] }
interface FilesOf { add(session: string, name: string, data: Buffer, opens?: boolean, state?: 'sent' | 'here'): Promise<ChatFile>; forgetOne(id: string): void; copy(from: ChatFile[], sessionId: string, state?: 'here' | 'sent'): Map<string, ChatFile>; hold(id: string, on: boolean): void; whole(id: string): { file: ChatFile; data: Buffer } }
export interface DrawOptions {
  bundledProgram?: { folder: string; version: string; bytes: number }
  db: DatabaseSync; folder: string; files: FilesOf
  hardware: () => Promise<Hardware>
  /** Waits until no other prompt is worked on and gives the card free: the model that answers leaves it. What comes back says that the pictures are done. */
  keepChat?: (sessionId: string) => boolean
  makeRoom: (sessionId: string | undefined, signal: AbortSignal) => Promise<((heatStopped: boolean) => string | void | Promise<string | void>) | void>
  onChange: (s: DrawState) => void
  /** What the tests replace. */
  command?: (program: string, args: string[]) => { program: string; args: string[] }
  offered?: Offered[]; program?: typeof programFor; asks?: Asks
  updates?: () => 'never' | 'ask' | 'self'
  automatic?: () => boolean
  downloads?: Partial<Pick<DownloadOptions, 'allowed' | 'freeSpace' | 'stallMs' | 'retryMs'>>
  thermometer?: () => Promise<Thermometer | null>; free?: () => Free
  limitMs?: number; memoryMs?: number; heatMs?: number; heatNow?: () => number
}
const unavailableModel = (file: string): string => `This ${path.extname(file).slice(1).toUpperCase() || 'picture'} weights file needs a newer picture program.`
const slotName = (id: string): string => id === 'llm' ? 'text encoder' : id === 'vae' ? 'VAE' : id.replaceAll('_', ' ')
const LOOK_BYTES = 400_000, LIMIT_MS = 30 * 60_000
const UPDATE = 'picture program '
class PictureExit extends Error {}
class PictureHeat extends Error {}
class PictureMemory extends Error {}
interface ChatPictures {
  files: ChatFile[]; stopped: boolean; problem: string | null; model?: string; modelId?: string
  restoreError?: ChatRestoreFailed | Halted
}
const matchesSize = (file: string, bytes: number): boolean => { try { return statSync(file).size === bytes } catch { return false } }
const formerKind = (id: string | null): DrawKind => id === 'sd1' || id === 'sdxl' ? id : 'other'
const savedVersion = (value: unknown): string | null => typeof value === 'string' && pictureVersion.test(value) ? value : null
function migrate<T extends { kind: string | null; recipe?: string | null }>(v: T): T & { recipe: string | null } {
  return { ...v, recipe: v.recipe === undefined ? (v.kind ? recipeId(v.kind) : null) : v.recipe }
}

/** Makes pictures: fetches the program and the models, runs one picture at a time as a program of its own, and keeps what came out. */
export class Draw {
  #o: DrawOptions
  #root: string
  #downloads: Downloads
  #own: OwnModel[]
  #loras: Lora[]
  #program: ReturnType<typeof programFor> = null
  #ready: Promise<void>
  #now: DrawNow | null = null
  /** What the shop said about those that are on their way. */
  #wanted: Wanted
  #shop: LoraShop
  #pictures: PictureShop
  #recipes = RECIPES
  #reading: Promise<void> | null = null
  #hardware: Hardware | null = null
  #bundles: PictureChoice[]
  #measured: Record<string, DrawMeasure>
  #active: string | null
  #staged: string | null
  #rejected: string | null
  #automaticVersion: string | null
  #heldUpdate = false
  #news: PictureBuild | null = null
  #updateProblem?: string
  #newsAt = 0
  #updateWork: Promise<void> | null = null
  #stopNet = new AbortController()
  #running: { stop: () => void; done: Promise<void> } | null = null
  #problem: string | null = null
  #closed = false
  #told = 0
  #later: NodeJS.Timeout | null = null

  constructor(o: DrawOptions) {
    this.#o = o; this.#root = ensure(path.join(o.folder, 'draw')); ensure(this.#at('loras'))
    o.db.exec('CREATE TABLE IF NOT EXISTS drawn (id TEXT PRIMARY KEY, at TEXT NOT NULL, info TEXT NOT NULL) STRICT')
    o.db.exec('CREATE TABLE IF NOT EXISTS chat_draw (session TEXT PRIMARY KEY, wish TEXT NOT NULL) STRICT')
    const own = readState(this.#at('models.json')), loras = readState(this.#at('loras.json'))
    this.#own = Array.isArray(own) ? (own as OwnModel[]).filter((m) => typeof m?.path === 'string' && typeof m.id === 'string').map(migrate) : []
    this.#loras = Array.isArray(loras) ? (loras as Lora[]).filter((l) => typeof l?.id === 'string' && /^[\w-]+$/.test(l.id)).map(migrate) : []
    if (Array.isArray(own) && own.some((m) => m && m.recipe === undefined)) writeState(this.#at('models.json'), this.#own)
    if (Array.isArray(loras) && loras.some((l) => l && l.recipe === undefined)) writeState(this.#at('loras.json'), this.#loras)
    const bundles = readState(this.#at('bundles.json')), measured = readState(this.#at('measured.json'))
    this.#bundles = withReady(Array.isArray(bundles) ? (bundles as PictureChoice[]).filter((b) => b && /^[a-f0-9]{32}$/.test(b.id) && Array.isArray(b.parts) && b.parts.length && b.parts.every((p) => p?.file && /^[a-f0-9]{64}\.[a-z0-9]{1,24}$/.test(p.file.name))) : [])
    this.#measured = measured && typeof measured === 'object' && !Array.isArray(measured) ? measured as Record<string, DrawMeasure> : {}
    const versions = readState(this.#at('program.json')) as { active?: string; staged?: string; rejected?: string; automatic?: string; held?: boolean } | null
    this.#active = savedVersion(versions?.active)
    this.#staged = savedVersion(versions?.staged)
    this.#rejected = savedVersion(versions?.rejected)
    this.#automaticVersion = savedVersion(versions?.automatic)
    this.#heldUpdate = versions?.held === true
    const cached = readState(this.#at('recipes.json')) as { program?: string; data?: unknown } | null
    if (cached?.program === this.#programDir()) this.#recipes = recipesOf(cached.data)
    const wanted = readState(this.#at('wanted.json'))
    this.#wanted = wanted && typeof wanted === 'object' && !Array.isArray(wanted) ? wanted as Wanted : {}
    const net = { allowed: hubHost, hubCache: path.join(o.folder, 'hub-cache'), timeoutMs: 20_000, signal: this.#stopNet.signal }
    const ask: Asks = o.asks ?? {
      json: (url) => getJson(url, net, 12e6), bytes: (url, most) => getBytes(url, net, most),
      page: (url) => getPage(url, net, 12e6),
      text: (url, most) => getText(url, net, most),
      range: (file, offset, length) => remoteFile(file, net, { left: length * 2, signal: this.#stopNet.signal }, 0).read(offset, length),
    }
    this.#shop = new LoraShop(ask)
    this.#pictures = new PictureShop(ask, () => this.#recipes, (recipe, bytes) => drawNeeds(this.#hardware, bytes, recipe.sizes.square).fits !== 'no')
    // What a sudden end left lying around.
    rmSync(this.#at('now'), { recursive: true, force: true })
    this.#downloads = new Downloads({
      ...o.downloads, stateFile: this.#at('downloads.json'), onChange: () => this.#tell(),
      retainOnCancel: (f, id) => this.#bundles.some((b) => b.id !== id && b.parts.some((p) => p.file.name === f.name))
        || this.#own.some((m) => m.id !== id && m.fetched?.some((p) => p.file.name === f.name)),
      isDone: (id) => (id === DRAW_VERSION ? this.#hasProgram() : id.startsWith(UPDATE) ? [this.#active, this.#staged].includes(id.slice(UPDATE.length)) : id.startsWith(LORA) ? this.#loras.some((l) => l.from?.id === id.slice(LORA.length)) : this.#hasModel(id)),
      finish: async (items, from, written, signal) => {
        if (items.id.startsWith(LORA)) { try { await this.#arrived(items.id.slice(LORA.length), path.join(from, items.files[0]!.name)) } finally { rmSync(from, { recursive: true, force: true }) } return }
        const version = items.id.startsWith(UPDATE) ? savedVersion(items.id.slice(UPDATE.length)) : null
        if (items.id !== DRAW_VERSION && !version) return
        const target = version ? this.#versionDir(version) : this.#at('program'), fresh = `${target}.unpacking`
        await unpackFresh(items.files.map((f) => path.join(from, f.name)), fresh, target, signal, version ? bootPicture : undefined)
        if (version) { this.#staged = version; this.#automaticVersion = null; this.#heldUpdate = false; this.#saveProgram() }
        else this.#reading = null
        for (const n of written) rmSync(path.join(from, n), { force: true })
      },
    })
    this.#ready = o.hardware().then((hw) => { this.#hardware = hw; this.#program = (o.program ?? programFor)(hw) }).catch(() => {})
  }
  #at(...p: string[]): string { return path.join(this.#root, ...p) }
  get #offered(): Offered[] { return this.#o.offered ?? OFFERED }
  #versionDir(version: string): string { return this.#at('programs', version) }
  #programDir(): string {
    if (this.#active && existsSync(path.join(this.#versionDir(this.#active), PROGRAM))) return this.#versionDir(this.#active)
    if (existsSync(path.join(this.#at('program'), PROGRAM))) return this.#at('program')
    return this.#o.bundledProgram?.folder ?? this.#at('program')
  }
  #hasProgram(): boolean { return existsSync(path.join(this.#programDir(), PROGRAM)) }
  #saveProgram(): void { writeState(this.#at('program.json'), { active: this.#active, staged: this.#staged, rejected: this.#rejected, automatic: this.#automaticVersion, held: this.#heldUpdate }) }
  #recipesFromProgram(): Promise<void> {
    if (!this.#hasProgram()) return Promise.resolve()
    const program = this.#programDir()
    return this.#reading ??= installedRecipes(program, ensure(this.#at('models')), this.#stopNet.signal).then((value) => {
      if (!value || this.#programDir() !== program) return
      this.#recipes = recipesOf(value)
      writeState(this.#at('recipes.json'), { program, data: value })
      this.#tell()
    }).catch(() => {})
  }
  #recipe(id: string | null | undefined): Recipe | undefined { return this.#recipes.find((r) => r.id === id) }
  #modelFile(m: Offered): string { return this.#at('models', m.id, m.file.name) }
  #part(file: string): string { return this.#at('parts', file) }
  #hasModel(id: string): boolean {
    const m = this.#offered.find((x) => x.id === id)
    if (m) return matchesSize(this.#modelFile(m), m.file.bytes)
    const own = this.#own.find((x) => x.id === id)
    if (own) return this.#localView(own).state === 'here'
    return this.#bundles.some((b) => b.id === id && b.parts.every((p) => matchesSize(this.#part(p.file.name), p.file.bytes)))
  }

  async storeState(): Promise<DrawState> { await this.#ready; return this.#state() }
  async get(): Promise<DrawState> { await this.#ready; this.maintain(); await this.#recipesFromProgram(); return this.#state() }
  maintain(): void {
    if (this.#closed || !this.#program || !this.#hasProgram() || this.#updateWork) return
    const mode = this.#o.updates?.() ?? 'never'
    const due = Date.now() - this.#newsAt >= 86_400_000
    const jobs = this.#downloads.list().filter((d) => d.id.startsWith(UPDATE))
    const quiet = mode === 'self' && !!this.#o.automatic?.()
    for (const job of jobs) {
      if (mode === 'never' || (job.id === UPDATE + this.#automaticVersion && !quiet)) this.#downloads.pause(job.id)
      else if (job.id === UPDATE + this.#automaticVersion && quiet && job.state === 'paused' && !this.#heldUpdate) this.#downloads.resume(job.id)
    }
    if (mode === 'never') return
    const available = (): PictureBuild | null => this.#news && !this.#staged && this.#news.version !== this.#rejected && !jobs.some((j) => j.id === UPDATE + this.#news!.version) ? this.#news : null
    if (!due && !(quiet && available())) return
    this.#updateWork = (async () => {
      if (due) {
        this.#newsAt = Date.now()
        this.#news = await pictureNews(this.#program!, this.#staged ?? this.#active ?? DRAW_VERSION, this.#stopNet.signal)
        this.#updateProblem = undefined
      }
      const build = available()
      if (!this.#closed && build && this.#o.updates?.() === 'self' && this.#o.automatic?.()) await this.#queueUpdate(build, true)
    })().catch((e: unknown) => { this.#updateProblem = message(e) }).finally(() => { this.#updateWork = null; this.#tell() })
  }
  async update(): Promise<DrawState> {
    await this.#ready
    if ((this.#o.updates?.() ?? 'never') === 'never') throw new Error('Engine updates are off in the settings.')
    this.maintain()
    await this.#updateWork
    if ((this.#o.updates?.() ?? 'never') === 'never') throw new Error('Engine updates are off in the settings.')
    if (!this.#news || this.#staged) throw new Error(this.#updateProblem ?? 'There is no picture program update ready.')
    await this.#queueUpdate(this.#news, false)
    return this.#state()
  }
  async #queueUpdate({ version, file }: PictureBuild, automatic: boolean): Promise<void> {
    this.#automaticVersion = automatic ? version : null
    this.#heldUpdate = false
    this.#saveProgram()
    await this.#downloads.start({ id: UPDATE + version, label: 'Program for pictures', kind: 'engine', files: [file] }, this.#at('fetched', version))
  }
  #bundleView(b: PictureChoice, coming = false): DrawModel {
    const recipe = this.#recipe(b.recipe)
    const measured = this.#measured[b.id], wording = b.wording ?? recipe?.wording
    const parts = b.parts.map((p) => ({ role: p.role, name: p.source, bytes: p.file.bytes, here: matchesSize(this.#part(p.file.name), p.file.bytes), ...(p.license ? { license: p.license } : {}) }))
    const bytes = parts.length ? [...new Map(b.parts.map((p) => [p.file.name, p.file.bytes])).values()].reduce((sum, n) => sum + n, 0) : b.bytes ?? 0
    return { id: b.id, name: b.name, kind: formerKind(b.recipe), recipe: recipe?.id ?? null, repo: b.repo, page: b.page, about: b.about, bytes, parts, files: b.files,
      maker: b.maker, good: [...new Set([...b.good ?? [], ...recipe?.good ?? []])], asks: wording?.tags ? 'tags' : 'sentences', gated: b.gated,
      license: b.license, downloads: b.downloads ?? 0, recommended: b.recommended, lora: recipe?.lora, sizes: recipe?.sizes,
      defaults: wording && { steps: wording.steps, guidance: wording.guidance }, finer: this.#finer(recipe, bytes, wording), faces: this.#hasFacePass(recipe),
      measuredAt: measured && { width: measured.width, height: measured.height },
      // Nothing is said of a model that wasn't looked into yet. One with its parts was, so its recipe went away.
      unavailable: b.unavailable ?? (!recipe && parts.length ? 'Needs a newer picture program.' : undefined),
      needs: recipe && bytes ? drawNeeds(this.#hardware, bytes, recipe.sizes.square, measured, wording?.steps) : undefined,
      state: coming ? 'coming' : parts.length && parts.every((p) => p.here) ? 'here' : 'missing' }
  }
  #localView(m: Offered | OwnModel, coming = false): DrawModel {
    const own = 'path' in m, recipe = this.#recipe(own ? m.recipe : recipeId(m.kind))
    const measured = this.#measured[m.id], wording = (own ? undefined : m.wording) ?? recipe?.wording
    const parts = own ? this.#ownParts(m, recipe) : [{ role: 'model', name: m.file.name, bytes: m.file.bytes, here: this.#hasModel(m.id), license: m.license }]
    const here = parts.length > 0 && parts.every((p) => p.here)
    const bytes = parts.reduce((sum, p) => sum + p.bytes, 0)
    const missing = parts.filter((p) => !p.here)
    return { id: m.id, name: m.name, kind: formerKind(recipe?.id ?? null), recipe: recipe?.id ?? null, bytes,
      ...(own ? { about: recipe ? 'Your own picture model.' : unavailableModel(m.path), own: true as const } : { about: m.about, license: m.license, repo: m.repo, maker: m.maker, recommended: m.recommended, ...(m.repo ? { page: `https://huggingface.co/${m.repo}` } : {}) }),
      good: [...new Set([...own ? [] : m.good ?? [], ...recipe?.good ?? []])],
      sizes: recipe?.sizes, lora: recipe?.lora, unavailable: !recipe ? 'Needs a newer picture program.'
        : own && missing.length ? `Still needs ${missing.map((p) => slotName(p.role)).join(', ')}.` : undefined,
      defaults: wording && { steps: wording.steps, guidance: wording.guidance }, finer: this.#finer(recipe, bytes, wording), faces: this.#hasFacePass(recipe),
      measuredAt: measured && { width: measured.width, height: measured.height },
      asks: (own ? m.asks : m.wording?.tags ? 'tags' : undefined) ?? (recipe?.wording.tags ? 'tags' : 'sentences'),
      parts,
      needs: recipe ? drawNeeds(this.#hardware, bytes, recipe.sizes.square, measured, wording?.steps) : undefined,
      state: here && recipe ? 'here' : coming ? 'coming' : 'missing' }
  }
  #finer(recipe: Recipe | undefined, bytes: number, wording?: Wording): DrawModel['finer'] {
    if (!recipe?.hires || !bytes) return undefined
    const [width, height] = recipe.sizes.square
    const { card, ram, seconds, fits } = drawNeeds(this.#hardware, bytes, finerSize(width, height), undefined,
      Math.max(1, Math.ceil((wording?.steps ?? recipe.wording.steps) * FINER_STRENGTH)))
    return { card, ram, seconds, fits }
  }
  #hasFacePass(recipe: Recipe | undefined): boolean {
    return recipe?.input === 'initial' && matchesSize(this.#part(FACE_FILE), FACE_BYTES)
  }
  #ownPaths(m: OwnModel, recipe: Recipe): Record<string, string> {
    return Object.fromEntries(recipe.slots.flatMap(({ id }) => {
      if (id === 'model' || id === 'diffusion_model') return [[id, m.path]]
      const local = m.local && Object.hasOwn(m.local, id) ? m.local[id] : undefined
      if (local && matchesSize(local.path, local.bytes)) return [[id, local.path]]
      const remote = m.fetched?.find((p) => p.role === id)
      return remote ? [[id, this.#part(remote.file.name)]] : []
    }))
  }
  #ownParts(m: OwnModel, recipe: Recipe | undefined): NonNullable<DrawModel['parts']> {
    return (recipe?.slots ?? [{ id: 'model' }]).map((slot) => {
      if (slot.id === 'model' || slot.id === 'diffusion_model') return { role: slot.id, name: path.basename(m.path), bytes: m.bytes, here: matchesSize(m.path, m.bytes) }
      const local = m.local && Object.hasOwn(m.local, slot.id) ? m.local[slot.id] : undefined
      if (local && matchesSize(local.path, local.bytes)) return { role: slot.id, name: path.basename(local.path), bytes: local.bytes, here: true }
      const remote = m.fetched?.find((p) => p.role === slot.id)
      return { role: slot.id, name: remote?.source ?? (local ? path.basename(local.path) : ''), bytes: remote?.file.bytes ?? local?.bytes ?? 0,
        here: !!remote && matchesSize(this.#part(remote.file.name), remote.file.bytes), canFetch: !!slot.companions?.length, license: remote?.license }
    })
  }
  #state(): DrawState {
    const all = this.#downloads.list().filter((d) => d.state !== 'done' && d.state !== 'cancelled'), coming = (id: string): boolean => all.some((d) => d.id === id)
    const included = this.#programDir() === this.#o.bundledProgram?.folder ? this.#o.bundledProgram : undefined
    return {
      program: !this.#program && !included ? null : { bytes: included?.bytes ?? this.#program!.bytes, state: this.#hasProgram() ? 'here' : coming(DRAW_VERSION) ? 'coming' : 'missing',
        ...(included ? { bundled: true as const } : {}),
        ...(this.#hasProgram() ? { version: included?.version ?? (this.#programDir() === this.#at('program') ? DRAW_VERSION : this.#active!) } : {}),
        ...(this.#news && !this.#staged && this.#news.version !== this.#active ? { update: { version: this.#news.version, bytes: this.#news.file.bytes } } : {}),
        ...(this.#staged ? { staged: this.#staged } : {}), ...(this.#updateProblem ? { updateProblem: this.#updateProblem } : {}) },
      coming: all.length ? together(all) : null,
      models: [...this.#offered.map((m) => this.#localView(m, coming(m.id))), ...this.#own.map((m) => this.#localView(m, coming(m.id))), ...this.#bundles.map((b) => this.#bundleView(b, coming(b.id)))],
      loras: this.#loras, fetching: all.filter((d) => d.id.startsWith(LORA)).map((d) => d.id.slice(LORA.length)), now: this.#now, problem: this.#problem, drawn: this.#drawn(),
    }
  }
  /** All that was ever drawn and is still noted. */
  all(): Drawn[] { return (this.#o.db.prepare('SELECT info FROM drawn').all() as { info: string }[]).map((r) => JSON.parse(r.info) as Drawn) }
  #drawn(): Drawn[] { return (this.#o.db.prepare('SELECT info FROM drawn ORDER BY rowid DESC LIMIT 200').all() as { info: string }[]).map((r) => JSON.parse(r.info) as Drawn) }
  /** Several times a second is enough for the eye. */
  #tell(now = false): void {
    if (this.#closed) return
    const wait = now ? 0 : 200 - (Date.now() - this.#told)
    if (wait > 0) { this.#later ??= setTimeout(() => { this.#later = null; this.#tell(true) }, wait); return }
    if (this.#later) { clearTimeout(this.#later); this.#later = null }
    this.#told = Date.now(); this.#o.onChange(this.#state())
  }

  // What is needed

  async fetch(modelId: string, fileId?: string): Promise<DrawState> {
    await this.#ready
    if (!this.#program) throw new Error('There is no program for pictures for this computer.')
    const own = this.#own.find((m) => m.id === modelId)
    if (own) return this.#fetchOwn(own)
    const m = this.#offered.find((x) => x.id === modelId)
    const saved = this.#bundles.find((b) => b.id === modelId)
    if (saved && fileId && saved.files?.find((f) => f.id === fileId)?.name !== saved.parts[0]?.source) throw new Error('Remove the current version before getting another file.')
    const bundle = saved ?? (!m && this.#pictures.choice(modelId) ? await this.#pictures.open(modelId, fileId) : undefined)
    if (!m && !bundle) throw new Error('This model is not in the list.')
    if (bundle?.gated || bundle?.unavailable) throw new Error(bundle.unavailable ?? 'Open its Hugging Face page to request access.')
    if (bundle && !this.#recipe(bundle.recipe)) throw new Error('This model needs a newer picture program.')
    if (!this.#hasProgram()) await this.#downloads.start({ id: DRAW_VERSION, label: 'Program for pictures', kind: 'engine', files: [this.#program] }, this.#at('fetched'))
    if (bundle) {
      const current = this.#bundles.find((b) => b.id === modelId)
      if (current && current.parts[0]?.file.sha256 !== bundle.parts[0]?.file.sha256)
        throw new Error('Remove the current version before getting another file.')
      // One of the ready list is kept as it is now, so a newer list never loses its files.
      if (!current || READY.includes(current)) this.#keepBundles([...this.#bundles.filter((b) => b !== current), { ...bundle }])
      if (!this.#hasModel(modelId)) {
        const files = [...new Map((current ?? bundle).parts.map((p) => [p.file.name, p.file])).values()]
        await this.#downloads.start({ id: modelId, label: bundle.name, kind: 'model', files }, this.#at('parts'))
      }
    } else if (m && !this.#hasModel(modelId)) await this.#downloads.start({ id: m.id, label: m.name, kind: 'model', files: [m.file] }, path.dirname(this.#modelFile(m)))
    return this.#state()
  }
  pause(on: boolean): DrawState {
    for (const d of this.#downloads.list()) {
      if (d.id.startsWith(UPDATE)) {
        this.#heldUpdate = on; this.#saveProgram()
        if (!on && (this.#o.updates?.() === 'never' || (d.id === UPDATE + this.#automaticVersion && (this.#o.updates?.() !== 'self' || !this.#o.automatic?.())))) continue
      }
      if (on) this.#downloads.pause(d.id); else this.#downloads.resume(d.id)
    }
    return this.#state()
  }
  cancel(): DrawState {
    for (const d of this.#downloads.list()) if (d.state !== 'done' && d.state !== 'cancelled') {
      if (d.id.startsWith(UPDATE)) { this.#rejected = savedVersion(d.id.slice(UPDATE.length)); this.#automaticVersion = null; this.#saveProgram() }
      void this.#downloads.cancel(d.id)
    }
    return this.#state()
  }

  find(kind: string, text: string): Promise<LoraOffer[]> { return this.#shop.find(kind, text, this.#recipes) }
  async picturePage(text: string, next?: string) {
    await this.#ready; await this.#recipesFromProgram()
    const curated = !next ? this.#offered.filter((m) => m.name.toLowerCase().includes(text.trim().toLowerCase())) : []
    const known = [...this.#offered, ...this.#bundles].flatMap((m) => m.repo ? [m.repo] : [])
    const page = await this.#pictures.page(text, next, known, curated.length)
    // First what the app was tried with, then what the program knows. What only a look into the file can tell comes after that.
    // The best for this kind of card stands first, and the second file of one and the same model behind the others.
    const own = new Set(curated.filter((m, i) => curated.findIndex((o) => o.repo === m.repo) === i).map((m) => m.id)), twin = new Set(curated.filter((m) => !own.has(m.id)).map((m) => m.id))
    const rank = (m: DrawModel): number => m.needs?.fits === 'no' || m.gated || m.unavailable ? 0 : m.recommended === '12gb' && m.needs?.fits === 'yes' ? 6 : m.recommended ? 5 : own.has(m.id) ? 4 : twin.has(m.id) ? 2 : m.recipe ? 3 : 1
    const offers = [...curated.map((m) => this.#localView(m)), ...page.offers.map((b) => this.#bundleView(b))]
      .sort((a, b) => rank(b) - rank(a) || (b.downloads ?? 0) - (a.downloads ?? 0))
    return { offers, next: page.next, notice: page.notice }
  }
  pictureOffer(id: string): DrawModel | undefined {
    const offer = this.#pictures.choice(id)
    return offer && this.#bundleView(offer)
  }

  async prepareCard(card: StoreCard): Promise<void> {
    await this.#ready
    await this.#recipesFromProgram()
    const model = card.what === 'loras' ? card.model : card
    if (model?.repo && !this.#state().models.some((m) => m.id === model.id)) await this.#pictures.restore(model.repo, model.id)
    if (card.what === 'loras' && card.repo && card.model) {
      const current = this.#state().models.find((m) => m.id === card.model!.id)
      const recipe = this.#recipe(current?.recipe ?? this.#pictures.choice(card.model.id)?.recipe)
      if (recipe?.lora) await this.#shop.restore(card.repo, recipe, card.model.repo)
    }
  }

  cardDownload(card: StoreCard): Download | undefined {
    return this.#downloads.list().find((d) => d.id === (card.what === 'loras' ? LORA + (card.fileId ? `${card.id}@${card.fileId}` : card.id) : card.id) && d.state !== 'done' && d.state !== 'cancelled')
  }

  forgetWish(sessionId: string): void { this.#o.db.prepare('DELETE FROM chat_draw WHERE session = ?').run(sessionId) }

  lastWish(sessionId: string): DrawWish | null {
    const row = this.#o.db.prepare('SELECT wish FROM chat_draw WHERE session = ?').get(sessionId)
    return typeof row?.wish === 'string' ? JSON.parse(row.wish) as DrawWish : null
  }

  replay(sessionId: string, card: StoreCard): DrawWish | null {
    const last = this.lastWish(sessionId), state = this.#state()
    const model = state.models.find((m) => m.id === (card.what === 'loras' ? card.model?.id : card.id) && m.state === 'here' && !m.unavailable)
    const lora = card.what === 'loras' && state.loras.find((l) => (l.id === card.id || l.from?.id === (card.fileId ? `${card.id}@${card.fileId}` : card.id)) && !l.unavailable)
    const recipe = this.#recipe(model?.recipe)
    if (!last || !model || !recipe || !this.#hasProgram() || (card.what === 'loras' && (!lora || !recipe.lora || (lora.recipe && lora.recipe !== recipe.id)))) return null
    const [width, height] = recipe.sizes[last.width === last.height ? 'square' : last.width > last.height ? 'wide' : 'tall']
    const wording = this.#wordsFor(model)
    const text = [last.text, ...(lora ? lora.words.filter((word) => !last.text.includes(word)).slice(0, 3) : [])].join(', ').slice(0, DRAW_LIMITS.text)
    return { text, modelId: model.id, width, height, steps: wording.steps, guidance: wording.guidance,
      loras: lora ? [{ id: lora.id, strength: 0.8 }] : [],
      ...(last.not ? { not: last.not } : {}), ...(last.seed !== undefined ? { seed: last.seed } : {}),
      ...(last.from && recipe.input ? { from: last.from } : {}),
    }
  }

  async openPicture(id: string, fileId?: string): Promise<DrawModel> {
    await this.#ready
    const local = this.#state().models.find((m) => m.id === id)
    return local ?? this.#bundleView(await this.#pictures.open(id, fileId))
  }
  lookPicture(id: string): Promise<string | null> {
    const repo = this.#pictures.choice(id)?.repo ?? this.#offered.find((m) => m.id === id)?.repo ?? this.#bundles.find((m) => m.id === id)?.repo
    return repo ? this.#pictures.look(repo) : Promise.resolve(null)
  }
  async openLora(id: string, fileId?: string): Promise<LoraOffer> {
    const { offer } = await this.#shop.open(id, fileId)
    if (offer.problem !== WHOLE) return offer
    // Without a model to offer instead, it only says what it is.
    const model = hubId(id.toLowerCase())
    try { await this.#pictures.restore(id, model, true); return { ...offer, model } } catch { return offer }
  }
  async loraPage(modelId: string, text: string, sort?: LoraSort, next?: string) {
    await this.#ready; await this.#recipesFromProgram()
    const bundle = this.#bundles.find((b) => b.id === modelId) ?? this.#pictures.choice(modelId)
    const model = bundle ? this.#bundleView(bundle) : this.#state().models.find((m) => m.id === modelId)
    const recipe = this.#recipe(model?.recipe)
    if (!model || !recipe) return { offers: [], next: null, unlicensed: 0 }
    return this.#shop.page(recipe, [model.repo, ...bundle?.bases ?? []].filter((r): r is string => !!r), text, sort, next)
  }
  async needs(id: string, width: number, height: number): Promise<NonNullable<DrawModel['needs']> | null> {
    await this.#ready; await this.#recipesFromProgram()
    if (width % 8 || height % 8 || width * height > DRAW_LIMITS.pixels) throw new Error('This size doesn’t work. Choose a smaller one.')
    const bundle = this.#pictures.choice(id)
    const model = this.#state().models.find((m) => m.id === id) ?? (bundle && this.#bundleView(bundle))
    if (!model?.recipe || !model.bytes) return null
    const last = this.#measured[id], measured = last?.width === width && last.height === height ? last : undefined
    return drawNeeds(this.#hardware, model.bytes, [width, height], measured, model.defaults?.steps)
  }
  look(id: string): Promise<string | null> { return this.#shop.look(id) }
  async getLora(id: string, fileId?: string): Promise<DrawState> {
    if (this.#loras.some((l) => l.from?.id === id && !fileId)) return this.#state()
    const { offer: o, file } = await this.#shop.open(id, fileId)
    if (o.gated) throw new Error('Open its Hugging Face page to request access.')
    if (!file) throw new Error((o.files?.length ?? 0) > 1 ? 'Choose a LoRA file first.' : 'No LoRA file with a published checksum and licence is available.')
    if (o.fits === 'no') throw new Error('This LoRA was made for a different picture model.')
    // Keep an installed collection file distinct from its repository and the other files.
    const key = fileId ? `${id}@${fileId}` : id
    if (this.#loras.some((l) => l.from?.id === key)) return this.#state()
    const { name, words, license, about, pictures, terms, fileName } = o
    this.#wanted = { ...this.#wanted, [key]: { id: key, name, words, license, about, pictures, terms, fileName, recipe: o.kind } }; writeState(this.#at('wanted.json'), this.#wanted)
    await this.#downloads.start({ id: LORA + key, label: o.name, kind: 'model', files: [file] }, this.#at('fetched-loras', key.replace(/[^A-Za-z0-9]+/g, '-')))
    return this.#state()
  }
  /** It is here and its sum is right. Whether it really is a LoRA, only the file itself says. */
  async #arrived(id: string, file: string): Promise<void> {
    const o = this.#wanted[id]
    await this.addLora(file, o ? { name: o.name, words: o.words, about: o.about, pictures: o.pictures, terms: o.terms, fileName: o.fileName,
      from: { id, url: o.license.url, license: o.license.name } } : undefined, o?.recipe)
    const { [id]: _, ...rest } = this.#wanted
    this.#wanted = rest; writeState(this.#at('wanted.json'), rest)
  }
  async addLora(from: string, known?: Pick<Lora, 'name' | 'words' | 'from'> & LoraDescription, expected?: string): Promise<Lora> {
    if (!/\.(safetensors|gguf)$/i.test(from)) throw new Error('Choose a .safetensors file or a .gguf file with a LoRA.')
    await this.#recipesFromProgram()
    const w = await weightsOf(from, this.#recipes)
    if (w.is !== 'lora') throw new Error('This file is a whole model, not a LoRA. Add it as a model.')
    if (expected && w.kind && w.kind !== expected) throw new Error('This LoRA was made for a different picture model.')
    const format = /\.gguf$/i.test(from) ? 'gguf' : 'safetensors'
    const name = (known?.name ?? path.basename(from).replace(/\.(safetensors|gguf)$/i, '')).slice(0, 80), plain = name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'lora'
    let id = plain
    for (let n = 2; this.#loras.some((l) => l.id.toLowerCase() === id.toLowerCase()); n++) id = `${plain}-${n}`
    const l: Lora = { ...known, id, name, format, kind: w.kind ? formerKind(w.kind) : null, recipe: w.kind, bytes: statSync(from).size, words: known?.words.length ? known.words : w.words,
      ...(!w.kind && !known ? { unavailable: 'This is a LoRA file. It needs a newer picture program.' } : {}) }
    const at = this.#at('loras', `${id}.${format}`)
    copyFileSync(from, at)
    const next = [...this.#loras, l]
    try { writeState(this.#at('loras.json'), next) } catch (e) { rmSync(at, { force: true }); throw e }
    this.#loras = next; this.#tell(true)
    return l
  }
  removeLora(id: string): DrawState {
    if (this.#now?.wish.loras.some((l) => l.id === id)) throw new Error('A picture is being made with it.')
    const item = this.#loras.find((l) => l.id === id)
    if (item) {
      const list = this.#loras.filter((l) => l.id !== id)
      writeState(this.#at('loras.json'), list)
      this.#loras = list
      rmSync(this.#at('loras', `${id}.${item.format === 'gguf' ? 'gguf' : 'safetensors'}`), { force: true })
    }
    return this.#state()
  }
  async addModel(from: string): Promise<DrawModel> {
    await this.#recipesFromProgram()
    const extension = path.extname(from).slice(1).toLowerCase()
    const supportedRecipes = this.#recipes.filter((r) => r.slots.some((s) => ['model', 'diffusion_model'].includes(s.id) && s.extensions?.includes(extension)))
    const readableHeader = ['gguf', 'safetensors', 'sft'].includes(extension)
    if (!readableHeader && !supportedRecipes.length) throw new Error('Choose a weights file supported by the picture program.')
    const stat = statSync(from)
    if (!stat.isFile() || !stat.size) throw new Error('Choose a non-empty picture weights file.')
    const w = readableHeader ? await weightsOf(from, this.#recipes) : { is: 'model', kind: supportedRecipes.length === 1 ? supportedRecipes[0]!.id : null }
    if (w.is === 'lora') throw new Error('This file is a LoRA. Add it as one.')
    const previous = this.#own.find((m) => m.path === from)
    const recipe = this.#recipe(w.kind), primary = recipe?.slots.find((s) => s.id === 'model' || s.id === 'diffusion_model')
    const supported = !primary?.extensions?.length || primary.extensions.includes(extension)
    const own = { ...(previous?.recipe === recipe?.id ? previous : undefined),
      id: previous?.id ?? `own-${randomUUID().slice(0, 8)}`, name: path.basename(from, path.extname(from)).slice(0, 80), path: from,
      kind: w.kind ?? '', recipe: supported ? recipe?.id ?? null : null, bytes: stat.size }
    this.#saveOwn(own)
    return this.#localView(own)
  }
  #saveOwn(own: OwnModel): void {
    const next = this.#own.some((m) => m.id === own.id) ? this.#own.map((m) => m.id === own.id ? own : m) : [...this.#own, own]
    writeState(this.#at('models.json'), next)
    this.#own = next
    this.#tell(true)
  }
  async addPart(id: string, role: string, from: string): Promise<DrawModel> {
    const own = this.#own.find((m) => m.id === id), slot = this.#recipe(own?.recipe)?.slots.find((s) => s.id === role)
    if (!own || !slot || role === 'model' || role === 'diffusion_model') throw new Error('This model has no matching part.')
    if (this.#now?.wish.modelId === id) throw new Error('A picture is being made with it.')
    const extension = path.extname(from).slice(1).toLowerCase()
    if (!(slot.extensions ?? ['gguf', 'safetensors', 'sft']).includes(extension)) throw new Error(`Choose a supported file for ${slotName(role)}.`)
    const info = statSync(from)
    if (!info.isFile() || !info.size) throw new Error('Choose a non-empty file.')
    if (/^(gguf|safetensors|sft)$/.test(extension)) await weightsOf(from, this.#recipes)
    if (this.#now?.wish.modelId === id) throw new Error('A picture is being made with it.')
    const current = this.#own.find((m) => m.id === id)
    if (!current || current.recipe !== own.recipe) throw new Error('This model has changed. Open it again first.')
    const next = { ...current, local: { ...current.local, [role]: { path: from, bytes: info.size } } }
    this.#saveOwn(next)
    return this.#localView(next)
  }
  async #fetchOwn(own: OwnModel): Promise<DrawState> {
    const recipe = this.#recipe(own.recipe)
    if (!recipe) throw new Error(unavailableModel(own.path))
    if (!matchesSize(own.path, own.bytes)) throw new Error('Choose the main model file again.')
    const missing = this.#ownParts(own, recipe).filter((p) => !p.here)
    if (!missing.length) {
      if (!this.#hasProgram() && this.#program) await this.#downloads.start({ id: DRAW_VERSION, label: 'Program for pictures', kind: 'engine', files: [this.#program] }, this.#at('fetched'))
      return this.#state()
    }
    const found = await Promise.all(missing.filter((p) => p.canFetch).map(({ role }) => {
      const slot = recipe.slots.find((s) => s.id === role)!
      return this.#pictures.companion('', slot, slot.companions ?? [])
    }))
    const parts = found.filter((p) => p !== undefined)
    if (!parts.length) throw new Error('Choose the missing files for this model.')
    const current = this.#own.find((m) => m.id === own.id)
    if (!current || current.recipe !== own.recipe || current.path !== own.path) throw new Error('This model has changed. Open it again first.')
    this.#saveOwn({ ...current, fetched: [...current.fetched?.filter((p) => !parts.some((n) => n.role === p.role)) ?? [], ...parts] })
    if (!this.#hasProgram() && this.#program) await this.#downloads.start({ id: DRAW_VERSION, label: 'Program for pictures', kind: 'engine', files: [this.#program] }, this.#at('fetched'))
    await this.#downloads.start({ id: own.id, label: own.name, kind: 'model', files: [...new Map(parts.map((p) => [p.file.name, p.file])).values()] }, this.#at('parts'))
    return this.#state()
  }
  wording(id: string, asks: DrawModel['asks'] | null): DrawModel {
    const own = this.#own.find((m) => m.id === id)
    if (!own) throw new Error('Choose a model file you added.')
    own.asks = asks ?? undefined
    writeState(this.#at('models.json'), this.#own)
    this.#tell(true)
    return this.#localView(own)
  }
  #keepBundles(next: PictureChoice[]): void { writeState(this.#at('bundles.json'), next.filter((b) => !READY.includes(b))); this.#bundles = withReady(next) }
  removeModel(id: string): DrawState {
    if (this.#now?.wish.modelId === id) throw new Error('A picture is being made with it.')
    if (this.#downloads.list().some((d) => d.id === id && !['done', 'cancelled'].includes(d.state))) throw new Error('Cancel this download before removing the model.')
    const m = this.#offered.find((x) => x.id === id)
    const bundle = this.#bundles.find((b) => b.id === id)
    if (bundle) {
      const keep = this.#bundles.filter((b) => b.id !== id)
      this.#keepBundles(keep)
      for (const p of bundle.parts) if (!keep.some((b) => b.parts.some((other) => other.file.name === p.file.name)) && !this.#own.some((m) => m.fetched?.some((other) => other.file.name === p.file.name))) {
        rmSync(this.#part(p.file.name), { force: true })
        rmSync(this.#part(p.file.name + '.partial'), { force: true })
      }
    } else if (m) rmSync(path.dirname(this.#modelFile(m)), { recursive: true, force: true })
    else { this.#own = this.#own.filter((x) => x.id !== id); writeState(this.#at('models.json'), this.#own) }
    return this.#state()
  }

  // Making

  async make(wish: DrawWish, count: number): Promise<DrawState> {
    await this.#ready
    await this.#recipesFromProgram()
    this.#begin(several(wish, count))
    return this.#state()
  }
  /** Pictures are being made, or wait for their turn. */
  get busy(): boolean { return this.#running !== null }
  parts(): PartDescription[] {
    const state = this.#state()
    return [...state.models.map(picturePart),
      ...state.loras.map(loraPart)]
  }
  /** There is a model to draw with, so the AI of a chat can be offered the tool. */
  can(): boolean { return this.#hasProgram() && !!this.#usual() }
  /** The model of the last picture, as long as it is here. */
  #usual(description = ''): DrawModel | null {
    return this.#ranked(description, this.#state().models.filter((model) => picturePart(model).here))[0] ?? null
  }
  #ranked(description: string, models: DrawModel[]): DrawModel[] {
    const last = this.#drawn()[0]?.wish.modelId
    const wish = description
      .replace(/\b(?:photorealistic|photographic|live.action|cinematic photo|photo|photograph)\b/gi, 'realistic photos')
      .replace(/\b(?:lettering|signage|shop sign|logo|typography|poster|readable text|words in (?:the|a) picture)\b/gi, 'text in pictures')
      .replace(/\b(?:says|reads|words)\s+["“]/gi, 'text in pictures ')
      .replace(/\b(?:fast|quickly|speed|in a hurry)\b/gi, 'quick')
    const score = (model: DrawModel): number => relevance(wish, [model.name, ...model.good ?? []].join(' '))
    const preferred = (model: DrawModel): boolean => (model.recommended === '12gb' && model.needs?.fits === 'yes')
      || (model.recommended === 'anime' && /\b(?:anime|manga)\b/i.test(wish))
    return models.sort((a, b) => score(b) - score(a)
      || Number(preferred(b)) - Number(preferred(a))
      || Number(b.id === last) - Number(a.id === last))
  }
  #suggested = new Map<string, Set<string>>()
  betterModel(sessionId: string, wish: string, chosen: string): StoreCard | undefined {
    const models = this.#state().models
    const best = this.#ranked(wish, models.filter((m) =>
      picturePart(m).here || (m.state === 'missing' && !m.gated && !m.unavailable && m.needs?.fits === 'yes' && m.parts?.length)))[0]
    if (!best || best.id === chosen || best.state !== 'missing') return undefined
    const shown = this.#suggested.get(sessionId) ?? new Set<string>()
    if (shown.has(best.id)) return undefined
    if (!this.#suggested.has(sessionId) && this.#suggested.size >= 100) this.#suggested.delete(this.#suggested.keys().next().value!)
    shown.add(best.id)
    this.#suggested.set(sessionId, shown)
    return pictureCard(best)
  }
  #wordsFor(model: DrawModel) {
    const recipe = this.#recipe(model.recipe)!
    const wording = { ...recipe.wording, ...(this.#offered.find((m) => m.id === model.id)?.wording ?? this.#bundles.find((b) => b.id === model.id)?.wording) }
    return { ...wording, tags: model.asks ? model.asks === 'tags' : wording.tags }
  }
  #reworded = new Map<string, string>()
  #selection = new Map<string, string>()
  /** What the AI of a chat hears at its first call, made for the picture model that will draw. It counts as the one time its words are looked at. */
  how(sessionId: string, wish: string, chosen?: string): string | null {
    const here = this.#state().models.filter((m) => m.state === 'here' && !m.unavailable), model = here.find((m) => m.id === chosen) ?? this.#usual(wish)
    if (!model) return null
    for (const kept of [this.#selection, this.#reworded]) { if (kept.size >= 100) kept.delete(kept.keys().next().value!); kept.set(sessionId, model.id) }
    const recipe = this.#recipe(model.recipe), said = (m: DrawModel): string => `${m.id} (${m.name}${m.good?.length ? `, good for ${m.good.slice(0, 3).join(', ').toLowerCase()}` : ''})`
    const wording = this.#wordsFor(model)
    return howToDraw({ tags: wording.tags, guide: wording.guide, examples: wording.examples, words: picturePart(model).abilities.some((ability) => /\b(?:text|lettering|typography|words)\b/i.test(ability)), models: [model, ...here.filter((m) => m.id !== model.id)].slice(0, 6).map(said),
      loras: recipe?.lora ? this.#loras.filter((l) => !l.unavailable && (!l.recipe || l.recipe === recipe.id)).slice(0, 8).map((l) => `${l.id} (${l.name})`) : [] })
  }
  /** Whether the AI should write its words anew, before its own model leaves the memory for nothing. Asked once for an order: the second try is drawn as it is. */
  again(shows: string[], sessionId: string, description = '', chosen?: string, why?: string): string | null {
    const retry = this.#reworded.get(sessionId)
    this.#reworded.delete(sessionId)
    const explicit = chosen && this.#state().models.find((m) => m.id === chosen && m.state === 'here' && !m.unavailable)
    if (chosen && !explicit) return null
    const model = explicit || (retry && this.#state().models.find((m) => m.id === retry && m.state === 'here' && !m.unavailable)) || this.#usual([description, ...shows].join(' '))
    if (!model) return null
    if (explicit && retry && explicit.id !== retry && !why?.trim()) {
      return this.how(sessionId, description, retry)
    }
    if (this.#selection.size >= 100) this.#selection.delete(this.#selection.keys().next().value!)
    this.#selection.set(sessionId, model.id)
    const tags = this.#wordsFor(model).tags
    if (retry === model.id || !shows.some((show) => inSentences(show) === tags)) return null
    return this.how(sessionId, [description, ...shows].join(' '), model.id)
  }
  /**
   * What the AI of a chat asked for, all of it in one go. Its own model has left the memory meanwhile and comes back with its next words.
   * Stopping it is no fault: what is done until then is given back, and the AI hears about it.
   */
  async order(o: { pictures: { name: string; shows: string; not?: string | undefined; shape?: DrawShape | undefined }[]; wish?: string; model?: string | undefined; loras?: (string | { id: string; strength?: number | undefined })[] | undefined; from?: { fileId: string; change: number } | undefined; signal: AbortSignal }, sessionId: string): Promise<ChatPictures> {
    await this.#ready
    await this.#recipesFromProgram()
    const selected = this.#selection.get(sessionId)
    this.#selection.delete(sessionId)
    const installed = this.#state().models.filter((m) => m.state === 'here' && !m.unavailable)
    const model = installed.find((m) => m.id === (o.model ?? selected)) ?? (o.model ? null : this.#usual(o.pictures.map((p) => p.name + ' ' + p.shows).join(' ')))
    if (o.model && !model) throw new Error(`Picture model ${o.model} is not here. Installed: ${installed.map((m) => `${m.id} (${m.name})`).join(', ') || 'none'}.`)
    if (!model || !this.#hasProgram()) throw new Error('There is no model for pictures here yet. The user can get one with the plus beside the message box, under Picture.')
    const recipe = this.#recipe(model.recipe)!
    const fits = recipe.lora ? this.#loras.filter((l) => !l.unavailable && (!l.recipe || l.recipe === recipe.id)) : [], loras = (o.loras ?? []).map((wanted) => {
      const n = typeof wanted === 'string' ? wanted : wanted.id
      const l = fits.find((x) => x.name.toLowerCase() === n.trim().toLowerCase() || x.id.toLowerCase() === n.trim().toLowerCase())
      if (!l) throw new Error(`There is no LoRA with the name ${n}. ${fits.length ? `There are: ${fits.map((x) => `${x.id} (${x.name})`).join(', ')}.` : 'The user has added none that fit this model.'}`)
      return { ...l, strength: typeof wanted === 'string' ? 0.8 : wanted.strength ?? 0.8 }
    })
    const wake = loras.flatMap((l) => l.words.slice(0, 3))
    const wording = this.#wordsFor(model)
    const got = await this.#forChat(o.pictures.map((p) => {
      const [width, height] = recipe.sizes[p.shape ?? 'square']
      const adds = [...wake.filter((w) => !p.shows.includes(w)), wording.adds].filter(Boolean).join(', ').slice(0, DRAW_LIMITS.text - 2)
      const text = [inPictureForm(p.shows, wording.tags).slice(0, DRAW_LIMITS.text - adds.length - 2), adds].filter(Boolean).join(', ')
      const not = [p.not, wording.not].filter(Boolean).join(', ').slice(0, DRAW_LIMITS.text)
      const description = [o.wish, p.shows].join(' ')
      const photographic = /\b(?:photo(?:s|graphic|graphy|realistic)?|film still|live.action|portrait)\b/i.test(description)
        && !/\b(?:anime|manga|cartoon|cel shading)\b/i.test(description)
      const faces = photographic && this.#hasFacePass(recipe)
      return { name: p.name, wish: { text, ...(not ? { not } : {}), modelId: model.id, width, height, steps: wording.steps, guidance: wording.guidance, loras: loras.map((l) => ({ id: l.id, strength: l.strength })), ...(faces ? { faces } : {}), ...(o.from ? { from: o.from } : {}) } }
    }), sessionId, o.signal)
    o.signal.throwIfAborted()
    return { ...got, modelId: model.id }
  }
  /** What the user described in the message box of a chat, with their own settings. Stopping keeps what is done. */
  async said(wish: DrawWish, count: number, sessionId: string, signal: AbortSignal): Promise<{ files: ChatFile[]; stopped: boolean; problem: string | null; model?: string }> {
    await this.#ready
    await this.#recipesFromProgram()
    signal.throwIfAborted()
    return this.#forChat(several(wish, count), sessionId, signal)
  }
  /** Makes them one after the other and gives the chat its own files of them. */
  async #forChat(list: { wish: DrawWish; name?: string }[], sessionId: string, signal: AbortSignal): Promise<ChatPictures> {
    const run = this.#begin(list, sessionId), end = (): void => run.stop()
    signal.addEventListener('abort', end, { once: true })
    try { await run.done } finally { signal.removeEventListener('abort', end) }
    const own = this.#o.files.copy(run.made.map((d) => d.file), sessionId)
    if (run.made.length && list[0] && (this.#o.keepChat?.(sessionId) ?? true)) this.#o.db.prepare('INSERT OR REPLACE INTO chat_draw (session, wish) VALUES (?, ?)').run(sessionId, JSON.stringify(list[0].wish))
    return { files: run.made.flatMap((d) => own.get(d.file.id) ?? []), stopped: run.stopped(), problem: this.#problem, ...(run.made[0] ? { model: run.made[0].model } : {}), ...(run.restoreError ? { restoreError: run.restoreError } : {}) }
  }
  /** Looks at everything first, so nothing begins that can't go on. Then one after the other. */
  #begin(list: { wish: DrawWish; name?: string }[], sessionId?: string): { done: Promise<void>; made: Drawn[]; stop: () => void; stopped: () => boolean; readonly restoreError: ChatPictures['restoreError'] } {
    if (this.#running) throw new Error('A picture is being made already.')
    const jobs = list.map(({ wish, name }) => {
      if (!plainWords(wish.text)) throw new Error('Say what the picture should show.')
      if (wish.width % 8 || wish.height % 8 || wish.width * wish.height > DRAW_LIMITS.pixels) throw new Error('This size doesn’t work. Choose a smaller one.')
      const model = this.#state().models.find((m) => m.id === wish.modelId)
      if (!model || model.state !== 'here' || !this.#hasProgram()) throw new Error('The model for pictures is not here yet.')
      if (model.unavailable) throw new Error(model.unavailable)
      const offered = this.#offered.find((m) => m.id === model.id)
      const family = this.#recipe(model.recipe)!
      const estimate = drawNeeds(this.#hardware, model.bytes, wish.finer ? finerSize(wish.width, wish.height) : [wish.width, wish.height])
      const recipe = { ...family, sampler: offered?.sampler ?? family.sampler, scheduler: offered?.scheduler ?? family.scheduler,
        offload: !!this.#hardware?.gpus[0] && estimate.fits === 'slow' }
      if (wish.faces && !this.#hasFacePass(recipe)) throw new Error('Face refinement needs a compatible picture recipe and the YuNet file.')
      if (wish.finer) {
        if (!recipe.hires) throw new Error('This picture recipe does not offer Finer.')
        const [width, height] = finerSize(wish.width, wish.height)
        if (width === wish.width && height === wish.height) throw new Error('Choose a smaller starting size for Finer.')
        if (estimate.fits === 'no') throw new Error('Finer needs more memory at this size.')
      }
      for (const l of wish.loras) {
        const is = this.#loras.find((x) => x.id === l.id)
        if (!is) throw new Error('One of the LoRAs is no longer there.')
        if (is.unavailable) throw new Error(is.unavailable)
        if (!recipe.lora) throw new Error('This picture recipe does not use LoRAs.')
        if (is.recipe && is.recipe !== recipe.id) throw new Error(`${is.name} was made for another kind of model, so it does nothing good here.`)
      }
      const begin = wish.from ? this.#o.files.whole(wish.from.fileId) : null
      if (begin && !/^image\/(png|jpeg)$/.test(begin.file.type)) throw new Error('It can only begin with a PNG or JPEG picture.')
      if (begin && !recipe.input) throw new Error('This picture recipe starts from words.')
      const bundle = this.#bundles.find((b) => b.id === model.id)
      const parts: Record<string, string> = bundle ? Object.fromEntries(bundle.parts.map((p) => [p.role, this.#part(p.file.name)]))
        : offered ? { model: this.#modelFile(offered) } : this.#ownPaths(this.#own.find((m) => m.id === model.id)!, recipe)
      return { wish, name: name ?? wish.text, model, recipe, wording: this.#wordsFor(model), begin, parts }
    }), made: Drawn[] = [], count = jobs.length
    let stopped = false, heatStopped = false, finishing = false, child: ChildProcess | null = null
    let restoreError: ChatPictures['restoreError']
    let release: Awaited<ReturnType<DrawOptions['makeRoom']>>
    const problem = (e: unknown): void => {
      heatStopped ||= e instanceof PictureHeat
      if (!stopped) this.#problem = message(e)
    }
    const wait = new AbortController()
    const at = (i: number, doing: string): DrawNow => ({ wish: jobs[i]!.wish, doing, step: 0, of: jobs[i]!.wish.steps, left: this.#now ? Math.min(this.#now.left, count - 1 - i) : count - 1 - i, ...(sessionId ? { sessionId } : {}) })
    this.#problem = null
    this.#now = at(0, 'Getting ready')
    const run = async (): Promise<void> => {
      release = await this.#o.makeRoom(sessionId, wait.signal)
      for (const [i, { wish, name, model, recipe, wording, begin, parts }] of jobs.entries()) {
        if (stopped) break
        const seed = wish.seed ?? randomInt(1, 2 ** 31 - 1)
        this.#now = at(i, 'Loading the model'); this.#tell(true)
        const onChild = (c: ChildProcess): void => { child = c; if (stopped) c.kill('SIGKILL') }
        const prompt = withWording({ ...wish, seed }, wording)
        const previous = this.#programDir(), staged = this.#staged
        let usedProgram = previous
        let result: { data: Buffer; usage: DrawMeasure }
        if (staged && this.#o.updates?.() !== 'never') {
          try {
            result = await this.#one(prompt, recipe, parts, this.#versionDir(staged), begin, onChild, wait.signal)
            usedProgram = this.#versionDir(staged)
            if (!stopped) {
              this.#active = staged; this.#staged = null; this.#reading = null
              this.#news = null; this.#updateProblem = undefined; this.#saveProgram()
            }
          } catch (e) {
            if (stopped || !(e instanceof PictureExit)) throw e
            this.#staged = null; this.#rejected = staged; this.#updateProblem = message(e); this.#saveProgram()
            result = await this.#one(prompt, recipe, parts, previous, begin, onChild, wait.signal)
          }
        } else result = await this.#one(prompt, recipe, parts, previous, begin, onChild, wait.signal)
        if (stopped) break
        let data = result.data, faceSeconds: number | undefined, memoryStopped = false
        if (wish.faces && recipe.input === 'initial') {
          const faceStart = performance.now()
          this.#now = at(i, 'Finding a face'); this.#tell(true)
          try {
            data = await refineFace(data, this.#at('parts', FACE_FILE), async (crop) => {
              this.#now = at(i, 'Refining a face'); this.#tell(true)
              const from = { file: { type: 'image/png' }, data: crop }
              const cropped = { ...prompt, width: FACE_SIZE, height: FACE_SIZE, finer: false, from: { fileId: '', change: FACE_CHANGE } }
              return (await this.#one(cropped, recipe, parts, usedProgram, from, onChild, wait.signal)).data
            }, wait.signal)
            if (data !== result.data) faceSeconds = Math.ceil((performance.now() - faceStart) / 1_000)
          } catch (error) {
            heatStopped ||= error instanceof PictureHeat
            memoryStopped = error instanceof PictureMemory
            if (!stopped) this.#problem = `The picture is ready. Face refinement stopped: ${message(error)}`
          }
        }
        const called = `${plainWords(name).replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 48).trim() || 'Picture'}.png`
        const one: Drawn = { id: randomUUID(), at: new Date().toISOString(), file: await this.#o.files.add(DRAWN, called, data),
          wish: prompt, model: model.name, seconds: result.usage.seconds + (faceSeconds ?? 0),
          ...(wish.finer ? { size: { width: result.usage.width, height: result.usage.height } } : {}),
          ...(faceSeconds !== undefined ? { faceSeconds } : {}) }
        this.#o.db.prepare('INSERT INTO drawn (id, at, info) VALUES (?, ?, ?)').run(one.id, one.at, JSON.stringify(one)); made.push(one)
        if (!wish.finer) { this.#measured[model.id] = result.usage; writeState(this.#at('measured.json'), this.#measured) }
        if (heatStopped || memoryStopped || (this.#now && this.#now.left === 0)) break
      }
    }
    const done = run().catch(problem).finally(async () => {
      finishing = true
      if (release && this.#now) {
        this.#now = { ...this.#now, doing: 'Finishing up', step: 0 }
        this.#tell(true)
      }
      let note: string | void
      try { note = await release?.(heatStopped) }
      catch (error) {
        restoreError = error instanceof Halted ? error : new ChatRestoreFailed(`The chat model could not be reloaded. ${message(error)}`, { cause: error })
        note = restoreError.message
      }
      if (note) this.#problem = [this.#problem, note].filter(Boolean).join(' ')
      try { rmSync(this.#at('now'), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
      catch (error) { this.#problem = [this.#problem, message(error)].filter(Boolean).join(' ') }
      this.#running = null
      this.#now = null
      this.#tell(true)
    })
    const stop = (): void => { if (!finishing) { stopped = true; wait.abort(); child?.kill('SIGKILL') } }
    this.#running = { done, stop }
    this.#tell(true)
    return { done, made, stop, stopped: () => stopped, get restoreError() { return restoreError } }
  }
  async #one(wish: DrawWish & { seed: number }, recipe: Recipe, parts: Record<string, string>, programDir: string, begin: { file: Pick<ChatFile, 'type'>; data: Buffer } | null, onChild: (c: ChildProcess) => void, signal: AbortSignal): Promise<{ data: Buffer; usage: DrawMeasure }> {
    if (wish.finer) {
      const since = performance.now(), tools = await processTools(), guarded = new AbortController()
      let ram = totalmem() - tools.free().ram
      const end = this.#guard(tools.free, (why) => guarded.abort(why), (free) => { ram = Math.max(ram, totalmem() - free.ram) })
      const limit = AbortSignal.timeout(this.#o.limitMs ?? LIMIT_MS)
      try {
        const data = await renderFiner({ wish, recipe, parts, begin: begin?.data, programDir, modelDir: this.#at('models'),
          loraDir: this.#at('loras'), onChild, signal: AbortSignal.any([signal, guarded.signal, limit]),
          progress: (doing, step, of) => {
            if (this.#now) this.#now = { ...this.#now, doing, step: step ?? 0, of: of ?? wish.steps }
            this.#tell()
          } })
        return { data, usage: { width: data.readUInt32BE(16), height: data.readUInt32BE(20), ram, card: null, seconds: Math.round((performance.now() - since) / 1_000) } }
      } catch (error) {
        guarded.signal.throwIfAborted()
        signal.throwIfAborted()
        if (limit.aborted) throw new Error('The picture took too long, so the app stopped it.')
        throw new PictureExit(message(error))
      } finally { end() }
    }
    const dir = this.#at('now'); rmSync(dir, { recursive: true, force: true }); ensure(dir)
    const f = { model: '', words: path.join(dir, 'words.txt'), not: path.join(dir, 'not.txt'), out: path.join(dir, 'out.png'), look: path.join(dir, 'look.png'), loras: this.#at('loras'), ...(begin ? { from: path.join(dir, begin.file.type === 'image/png' ? 'from.png' : 'from.jpg') } : {}) }
    writeFileSync(f.words, wordsFile(wish)); writeFileSync(f.not, plainWords(wish.not ?? '')); if (f.from) writeFileSync(f.from, begin!.data)
    const program = path.join(programDir, PROGRAM), run = (this.#o.command ?? ((p, a) => ({ program: p, args: a })))(program, drawArgs(wish, recipe, f, parts)), tools = await processTools()
    const since = performance.now()
    const child = spawn(run.program, run.args, { cwd: programDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    if (child.pid) tools.tie(child.pid)
    onChild(child)
    let why: Error | null = null
    let ram = 0
    const sample = (free: Free): void => {
      ram = Math.max(ram, totalmem() - free.ram)
    }
    sample(tools.free())
    const stop = (error: Error): void => { why ??= error; child.kill('SIGKILL') }
    const tail: string[] = [], end = this.#guard(tools.free, stop, sample)
    const limit = setTimeout(() => stop(new Error('The picture took too long, so the app stopped it.')), this.#o.limitMs ?? LIMIT_MS)
    let rest = ''
    const hear = (b: Buffer): void => {
      const lines = (rest + b.toString('utf8')).split(/[\r\n]+/); rest = lines.pop()!.slice(-2_000)
      for (const line of lines) {
        const p = progress(line)
        if (!p) { if (line.trim()) { tail.push(line.trim()); if (tail.length > 40) tail.shift() } continue }
        if (this.#now) this.#now = !('doing' in p) ? (this.#now.doing === 'Drawing' ? { ...this.#now, ...p, ...look(f.look) } : this.#now) : /* A LoRA is loaded in the middle of it. */ p.doing.startsWith('Loading') && this.#now.doing !== 'Getting ready' ? this.#now : { ...this.#now, doing: p.doing }
        this.#tell()
      }
    }
    child.stdout.on('data', hear); child.stderr.on('data', hear)
    try {
      const code = await new Promise<number | null>((ok, no) => { child.once('error', (e) => no(new PictureExit(message(e)))); child.once('close', ok) })
      if (why) throw why
      if (code !== 0 || !existsSync(f.out)) throw new PictureExit(explain(tail))
      return { data: readFileSync(f.out), usage: { width: wish.width, height: wish.height, ram, card: null, seconds: Math.round((performance.now() - since) / 1_000) } }
    } finally { clearTimeout(limit); end() }
  }
  /** The same two guards that watch the model for words: memory, and the heat of the card. */
  #guard(free: () => Free, stop: (why: Error) => void, sample: (reading: Free) => void): () => void {
    const memory = new MemoryWatch(), timer = setInterval(() => { const reading = (this.#o.free ?? free)(); sample(reading); if (memory.see(reading).stop) stop(new PictureMemory('Your computer was almost out of memory, so the app stopped the picture. A smaller size or closing other programs helps.')) }, this.#o.memoryMs ?? 500)
    let over = false, meter: Thermometer | null = null, next: NodeJS.Timeout | undefined
    void (async () => {
      const card = (await this.#o.hardware().catch(() => null))?.gpus[0]
      meter = await (this.#o.thermometer?.() ?? (card ? heatOf(card) : Promise.resolve(null))).catch(() => null)
      if (!meter || over) return meter?.close()
      const watch = new HeatWatch(meter.limit, this.#o.heatNow), look = async (): Promise<void> => {
        if (over) return
        const degrees = await meter!.read().catch(() => null)
        if (over) return
        if (watch.see(degrees).stop) return stop(new PictureHeat('Your graphics card was too hot for more than a minute and a half, so the app stopped the picture.'))
        next = setTimeout(() => void look(), this.#o.heatMs ?? 3_000)
      }
      await look()
    })()
    return () => { over = true; clearInterval(timer); clearTimeout(next); meter?.close() }
  }
  stop(): DrawState { this.#running?.stop(); return this.#state() }
  /** A model for words is about to load. The picture that is being made may end, the others are left out. */
  async quiet(): Promise<void> {
    const r = this.#running
    if (!r) return
    if (this.#now?.left) { this.#now = { ...this.#now, left: 0 }; void r.done.then(() => { this.#problem ??= 'An answer needed the graphics card, so the other pictures were left out.'; this.#tell(true) }) }
    await r.done
  }

  remove(id: string): DrawState {
    const d = this.#drawn().find((x) => x.id === id)
    if (d) { this.#o.db.prepare('DELETE FROM drawn WHERE id = ?').run(id); this.#o.files.forgetOne(d.file.id) }
    return this.#state()
  }
  give(fileId: string, sessionId: string): ChatFile {
    const d = this.#drawn().find((x) => x.file.id === fileId)
    if (!d) throw new Error('This picture is no longer there.')
    const f = this.#o.files.copy([d.file], sessionId, 'here').get(fileId)
    if (!f) throw new Error('This picture is no longer there.')
    this.#o.files.hold(f.id, true)
    return f
  }
  async close(): Promise<void> { this.#closed = true; this.#stopNet.abort(); this.#running?.stop(); await this.#running?.done; if (this.#later) clearTimeout(this.#later); await this.#updateWork; await this.#reading; await this.#downloads.close() }
}
/** The same wish a few times. With a number for the picture, the next ones count on from it. */
function several(wish: DrawWish, count: number): { wish: DrawWish }[] { return Array.from({ length: count }, (_, i) => ({ wish: wish.seed === undefined ? wish : { ...wish, seed: (wish.seed + i) % 2 ** 31 } })) }
function withWording(wish: DrawWish & { seed: number }, wording: Wording): DrawWish & { seed: number } {
  const add = (text: string, extra: string): string => {
    if (!extra || text.includes(extra)) return text
    return [text.slice(0, DRAW_LIMITS.text - extra.length - 2), extra].filter(Boolean).join(', ')
  }
  const not = add(wish.not ?? '', wording.not)
  return { ...wish, text: add(wish.text, wording.adds), ...(not ? { not } : {}) }
}
async function unpackFresh(archives: string[], fresh: string, target: string, signal: AbortSignal, check?: (at: string, signal: AbortSignal) => Promise<void>): Promise<void> {
  ensure(path.dirname(target))
  rmSync(fresh, { recursive: true, force: true })
  try {
    await unpack(archives, fresh, signal)
    // The Mac and Linux archives wrap everything in a folder.
    const at = [fresh, ...readdirSync(fresh, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(fresh, d.name))].find((d) => existsSync(path.join(d, PROGRAM)))
    if (!at) throw new Error('The program is not in the archive.')
    await check?.(at, signal)
    signal.throwIfAborted()
    rmSync(target, { recursive: true, force: true }); await move(at, target)
  } finally { rmSync(fresh, { recursive: true, force: true }) }
}
/** Two downloads, told as one. */
function together(all: Download[]): DrawState['coming'] {
  const failed = all.find((d) => d.state === 'failed'), sum = (n: (d: Download) => number): number => all.reduce((s, d) => s + n(d), 0)
  return { bytes: sum((d) => d.bytes), of: sum((d) => d.totalBytes), speed: sum((d) => d.bytesPerSecond), state: failed ? 'failed' : all.every((d) => d.state === 'paused') ? 'paused' : 'running', ...(failed?.error ? { error: failed.error } : {}) }
}
function look(file: string): { look?: string } { try { const b = readFileSync(file); return b.length > 200 && b.length < LOOK_BYTES && b.subarray(-12).includes('IEND') ? { look: `data:image/png;base64,${b.toString('base64')}` } : {} } catch { return {} } }
/** Why it ended, in words for a person. */
export function explain(tail: string[]): string {
  const all = tail.join('\n')
  if (/out of (device )?memory|ErrorOutOfDeviceMemory|failed to allocate|alloc.*failed/i.test(all)) return 'The graphics card has too little free memory for this. Choose a smaller size, or close programs that use the card.'
  if (/get sd version from file failed|init model loader.*failed|not a valid|unknown model|load.*model.*failed/i.test(all)) return 'The program can’t read this model.'
  return `The picture didn’t come.${tail.length ? ` The program said: ${tail.at(-1)!.replace(/ --- \S+$/, '').slice(0, 200)}` : ''}`
}
