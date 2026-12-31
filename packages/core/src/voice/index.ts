import { statSync } from 'node:fs'
import { rm, rmdir } from 'node:fs/promises'
import path from 'node:path'
import { type InstalledEngine, type RewriteWay, type VoiceModel, type VoiceSettings, type VoiceStatus } from '@app/shared'
import { cleanSpeech } from '../talk/heard.ts'
import { hintWords } from '../talk/names.ts'
import { Downloads, type DownloadOptions } from '../store/downloads.ts'
import { readState, writeState } from '../store/files.ts'
import { bundledFiles, type BundledPart } from '../store/bundled.ts'
import { NANO_FILES, nano, nanoSpec, voiceModels, type NanoFiles, type VoiceSpec } from './models.ts'
import { rewrite, type Write } from './rewrite.ts'
import { Pieces, RATE, silent } from './sound.ts'
import { Speech, SpeechLanguage, speechMemory, type Command, type SpeechPlan } from './speech.ts'

export type { Write } from './rewrite.ts'

export interface VoiceOptions {
  bundled?: BundledPart[]
  /** The app's folder for the lists of this module. */
  folder: string
  modelsFolder: () => string
  engines: () => InstalledEngine[]
  /** Fetches the program that runs the models, when there is none yet. */
  getEngine: () => Promise<unknown>
  /** Writes with the model of a session. */
  write: (sessionId: string) => Write
  onChange?: (s: VoiceStatus) => void
  /** Names that are expected in a recording, after the user's own words. */
  names?: () => string[]
  context?: (sessionId?: string) => { chat: string[]; notes: string[] }
  /** What the tests replace. */
  models?: () => VoiceSpec[]
  downloads?: Partial<Pick<DownloadOptions, 'allowed' | 'freeSpace' | 'stallMs' | 'retryMs'>>
  command?: Command
  idleMs?: number
}
interface Kept { nanoFiles?: NanoFiles; settings: Partial<VoiceSettings>; installed: { id: string; folder: string; /** Files the app downloaded itself. Only these may be deleted. */ own: string[] }[] }
interface Recording { pieces: Pieces; plan: SpeechPlan; words: Promise<string[]>; abort: AbortController; seconds: number; language: SpeechLanguage; expect: string }

/** The speech model, lent to a live talk. */
export interface Lent { maxSeconds?: number; /** Loads it. */ start(): Promise<void>; words(sound: Int16Array, signal: AbortSignal): Promise<string>; end(): void }

const LONGEST_MINUTES = 30
const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' })

/** Speech to text, and the two ways to rewrite a text. Everything runs on this computer, and no sound is ever written to the disk. */
export class Voice {
  #o: VoiceOptions
  #file: string
  #kept: Kept
  #downloads: Downloads
  #speech: Speech
  #recordings = new Map<string, Recording>()
  #rewrites = new Map<string, AbortController>()
  #lent = 0
  #auto = new SpeechLanguage('auto')
  #switching: Speech | null = null

  constructor(options: VoiceOptions) {
    this.#o = options
    this.#file = path.join(options.folder, 'voice.json')
    const kept = readState(this.#file) as Partial<Kept> | null
    this.#kept = {
      ...(nanoSpec(kept?.nanoFiles) ? { nanoFiles: kept!.nanoFiles } : {}),
      settings: kept?.settings && typeof kept.settings === 'object' ? kept.settings : {},
      installed: (Array.isArray(kept?.installed) ? kept.installed : []).filter((m) => m && typeof m.id === 'string' && typeof m.folder === 'string').map((m) => ({ ...m, own: Array.isArray(m.own) ? m.own : [] })),
    }
    this.#speech = new Speech(options.command, options.idleMs)
    this.#downloads = new Downloads({
      ...options.downloads, stateFile: path.join(options.folder, 'downloads.json'),
      isDone: (id) => this.#folderOf(id) !== null,
      finish: async (items, folder, written) => {
        this.#kept.installed = [...this.#kept.installed.filter((m) => m.id !== items.id), { id: items.id, folder, own: written }]
        // The first model becomes the initial choice when there is no working selection.
        if (this.#folderOf(this.#settings().model) === null) this.#kept.settings.model = items.id
        this.#save()
      },
      onChange: () => this.#changed(),
    })
  }

  #specs(): VoiceSpec[] {
    if (this.#o.models) return this.#o.models()
    return [...voiceModels(), nanoSpec(this.#kept.nanoFiles) ?? nanoSpec(NANO_FILES)!]
  }
  #spec(id: string): VoiceSpec {
    const spec = this.#specs().find((m) => m.id === id)
    if (!spec) throw new Error('This speech model is not in the list.')
    return spec
  }
  /** Without a choice of the user: what came with the app, then what is here, then the best small one. Nobody has to download anything to be understood. */
  #usual(): string {
    const all = this.#specs()
    return (all.find((s) => this.#bundled(s.id)) ?? all.find((s) => this.#folderOf(s.id) !== null) ?? all.find((s) => s.id === nano.id) ?? all[0]!).id
  }
  #settings(): VoiceSettings { return { model: this.#kept.settings.model ?? this.#usual(), language: 'en', microphone: null, where: 'processor', words: '', sounds: true, ...this.#kept.settings } }
  #bundled(id: string): string[] | null {
    const spec = this.#specs().find((s) => s.id === id)
    return spec ? bundledFiles(this.#o.bundled?.find((part) => part.kind === 'speech' && part.id === id), spec.files) : null
  }
  /** Where a model is, or null when a file of it is missing. */
  #folderOf(id: string): string | null {
    const bundled = this.#bundled(id)
    if (bundled) return path.dirname(bundled[0]!)
    const folder = this.#kept.installed.find((m) => m.id === id)?.folder
    const files = this.#specs().find((s) => s.id === id)?.files
    return folder && files?.every((f) => statSync(path.join(folder, f.name), { throwIfNoEntry: false })?.size === f.bytes) ? folder : null
  }
  #save(): void { writeState(this.#file, this.#kept) }
  #changed(): void { this.#o.onChange?.(this.status()) }
  #engine(where = this.#settings().where): InstalledEngine | undefined {
    const all = this.#o.engines()
    // On the processor every build works. For the card, one made for it.
    return (where === 'card' ? all.find((e) => e.backend !== 'cpu') : all.find((e) => e.backend === 'cpu')) ?? all[0]
  }

  status(): VoiceStatus {
    const jobs = new Map(this.#downloads.list().map((d) => [d.id, d]))
    const models = this.#specs().map((m): VoiceModel => {
      const job = jobs.get(m.id)
      const ready = this.#folderOf(m.id) !== null
      const bytes = m.files.reduce((n, f) => n + f.bytes, 0)
      const state = ready ? 'ready' : !job || job.state === 'done' || job.state === 'cancelled' ? 'missing' : job.state
      return { id: m.id, name: m.name, summary: m.summary, license: m.license, source: m.source, bytes, memoryBytes: speechMemory(bytes), state, arrived: ready ? 0 : job?.bytes ?? 0, ...(this.#bundled(m.id) ? { bundled: true } : {}), ...(state === 'failed' && job?.error ? { error: job.error } : {}) }
    })
    return { models, settings: this.#settings(), engine: this.#o.engines().length > 0 }
  }
  set(change: Partial<VoiceSettings>): VoiceStatus {
    if (change.model !== undefined) this.#spec(change.model)
    if (change.language !== undefined && change.language !== 'auto' && (!/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(change.language) || !languageNames.of(change.language))) throw new Error('The speech models don\'t know this language.')
    const previous = this.#kept.settings
    this.#kept.settings = { ...previous, ...change }
    try { this.#save() } catch (error) { this.#kept.settings = previous; throw error }
    if ((change.language !== undefined && change.language !== (previous.language ?? 'en')) ||
      (change.model !== undefined && change.model !== (previous.model ?? this.#usual()))) this.#auto = new SpeechLanguage('auto')
    this.#changed()
    return this.status()
  }

  async select(change: Partial<VoiceSettings>): Promise<VoiceStatus> {
    const current = this.#settings()
    const model = change.model ?? current.model, where = change.where ?? current.where
    if (model === current.model && where === current.where) return this.set(change)
    if (this.#switching) throw new Error('A speech model is already starting.')
    if (!this.#folderOf(model) && model === current.model) return this.set(change)
    if (this.#recordings.size || this.#lent) throw new Error('Finish listening before changing the speech model.')
    const plan = this.#plan(model, where)
    const next = new Speech(this.#o.command, this.#o.idleMs)
    this.#switching = next
    try {
      await next.start(plan)
      if (this.#switching !== next || this.#recordings.size || this.#lent || this.#folderOf(model) === null) throw new Error('The speech model selection was interrupted. Try again.')
      const previous = this.#speech
      const status = this.set(change)
      this.#speech = next
      await previous.stop()
      return status
    } finally {
      if (this.#switching === next) this.#switching = null
      if (this.#speech !== next) await next.stop()
    }
  }

  async download(model: string): Promise<void> {
    if (this.#bundled(model)) throw new Error('This speech model comes with Peruere.')
    const spec = this.#spec(model)
    if (this.#folderOf(model)) throw new Error('This speech model is already on this computer.')
    if (!this.#o.engines().length) await this.#o.getEngine()
    await this.#downloads.start({ id: spec.id, label: spec.name, kind: 'model', files: spec.files }, path.join(this.#o.modelsFolder(), spec.id))
  }
  pause(model: string): void { this.#downloads.pause(model) }
  async remove(model: string): Promise<void> {
    if (this.#bundled(model)) throw new Error('This speech model comes with Peruere.')
    const spec = this.#spec(model)
    const folder = this.#folderOf(model)
    if (!folder) { if (this.#downloads.list().some((d) => d.id === model)) this.#downloads.cancel(model); this.#changed(); return }
    if (this.#switching) throw new Error('Wait for the speech model to finish starting.')
    if (this.#recordings.size) throw new Error('Finish the recording first.')
    if (this.#lent) throw new Error('End the talk first.')
    await this.#speech.stop()
    const { own } = this.#kept.installed.find((m) => m.id === model)!
    // The sizes were just compared, so these are still the files that were downloaded.
    for (const f of spec.files) if (own.includes(f.name)) await rm(path.join(folder, f.name), { force: true }).catch((e: unknown) => { throw new Error('The files could not be deleted. Close programs that use them, then try again.', { cause: e }) })
    await rmdir(folder).catch(() => {}) // only works when it is empty
    this.#kept.installed = this.#kept.installed.filter((m) => m.id !== model)
    const other = this.#specs().find((m) => this.#folderOf(m.id))
    if (this.#settings().model === model && other) this.#kept.settings.model = other.id
    this.#save()
    this.#changed()
  }

  /** Loads the model while the person starts to speak, so they wait less at the end. */
  start(id: string, sessionId?: string, hints: string[] = []): void {
    if (this.#recordings.size) throw new Error('There is already a recording.')
    const language = this.#language(), plan = this.#plan()
    const expect = plan.hints === false ? '' : this.#hint(sessionId, hints)
    this.#speech.start(plan).catch(() => {}) // told at the end
    this.#recordings.set(id, { pieces: new Pieces(25, plan.maxSeconds), plan, words: Promise.resolve([]), abort: new AbortController(), seconds: 0, language, expect })
  }
  /** What is still missing before anybody can be heard. */
  missing(): ('speech' | 'engine')[] { return [...(this.#folderOf(this.#settings().model) ? [] : ['speech' as const]), ...(this.#engine() ? [] : ['engine' as const])] }
  /** Lends the speech model to a live talk, with the language and the words of the settings. `names` are expected too, after the user's own words. It is the same one the recordings use, so it is never loaded twice. */
  lend(names: string[] = [], sessionId?: string): Lent {
    const language = this.#language(), plan = this.#plan()
    let mine = true
    this.#lent++
    return {
      maxSeconds: plan.maxSeconds,
      start: () => this.#speech.start(plan),
      // In a long silence the model may have been put away.
      words: async (sound, signal) => { await this.#speech.start(plan); signal.throwIfAborted(); return this.#speech.words(sound, language, plan.hints === false ? '' : this.#hint(sessionId, names), signal) },
      end: () => { if (mine) { mine = false; this.#lent-- } },
    }
  }
  #language(): SpeechLanguage {
    const { language } = this.#settings()
    return language === 'auto' ? this.#auto : new SpeechLanguage(language)
  }
  #hint(sessionId?: string, visible: string[] = []): string {
    const context = this.#o.context?.(sessionId)
    return hintWords([
      ...hintWords([this.#settings().words], 20),
      ...hintWords(context?.chat ?? [], 20),
      ...hintWords(context?.notes ?? [], 10),
      ...hintWords([...visible, ...(this.#o.names?.() ?? [])], 20),
    ]).join(', ')
  }
  installedPlans(): { id: string; plan: SpeechPlan }[] {
    return this.#specs().filter((spec) => this.#folderOf(spec.id)).map((spec) => ({ id: spec.id, plan: this.#plan(spec.id, 'processor') }))
  }
  #plan(model = this.#settings().model, where = this.#settings().where): SpeechPlan {
    const folder = this.#folderOf(model)
    if (!folder) throw new Error('Download a speech model first.')
    const engine = this.#engine(where)
    if (!engine) throw new Error('No engine is installed yet. Download one in the store: it is the program that runs the models.')
    const { files: [weights, ears], rawLanguage, hints, maxSeconds } = this.#spec(model)
    const included = this.#bundled(model)
    return { engine, where, files: [included?.[0] ?? path.join(folder, weights.name), included?.[1] ?? path.join(folder, ears.name)], bytes: weights.bytes + ears.bytes, rawLanguage, hints, maxSeconds }
  }
  #recording(id: string): Recording {
    const r = this.#recordings.get(id)
    if (!r) throw new Error('This recording is over.')
    return r
  }
  sound(id: string, base64: string): void {
    const r = this.#recording(id)
    const bytes = Buffer.from(base64, 'base64')
    // A copy, because numbers of 16 bits must start at an even place.
    const sound = new Int16Array(new Uint8Array(bytes.subarray(0, bytes.length - (bytes.length % 2))).buffer)
    r.seconds += sound.length / RATE
    if (r.seconds > LONGEST_MINUTES * 60 + 5) throw new Error(`A recording can be ${LONGEST_MINUTES} minutes long.`)
    for (const piece of r.pieces.add(sound)) this.#hear(r, piece)
  }
  /** In a long silence the model may have been put away, so each piece makes sure that it is there. */
  #hear(r: Recording, piece: Int16Array): void {
    if (silent(piece)) return
    r.words = r.words.then(async (all) => { r.abort.signal.throwIfAborted(); await this.#speech.start(r.plan); const text = await this.#speech.words(piece, r.language, r.expect, r.abort.signal); return text ? [...all, text] : all })
    r.words.catch(() => {}) // told at the end
  }
  async finish(id: string): Promise<{ text: string }> {
    const r = this.#recording(id)
    this.#hear(r, r.pieces.rest())
    try { return { text: join(await r.words) } } finally { this.#recordings.delete(id) }
  }

  async rewrite({ id, sessionId, way, text }: { id: string; sessionId: string; way: RewriteWay; text: string }): Promise<{ text: string }> {
    if (this.#rewrites.has(id)) throw new Error('This is already being rewritten.')
    const abort = new AbortController()
    this.#rewrites.set(id, abort)
    try { return { text: await rewrite(way, text, this.#o.write(sessionId), abort.signal) } } finally { this.#rewrites.delete(id) }
  }
  stop(id: string): void {
    const r = this.#recordings.get(id)
    r?.abort.abort(new Error('Stopped.'))
    this.#recordings.delete(id)
    this.#rewrites.get(id)?.abort(new Error('Stopped.'))
  }
  async close(): Promise<void> {
    for (const id of [...this.#recordings.keys(), ...this.#rewrites.keys()]) this.stop(id)
    const switching = this.#switching
    this.#switching = null
    await Promise.all([this.#downloads.close(), this.#speech.stop(), switching?.stop()])
  }
}

/** Chinese, Japanese and Thai are written without spaces between sentences. */
const joined = (pieces: string[]): string => pieces.reduce((all, p) => (all && !/[\u3000-\u30ff\u3400-\u9fff\u0e00-\u0e7f\uff00-\uffef]$/.test(all) ? `${all} ${p}` : all + p), '')

/** A forced split shares a short stretch of audio. Drop an exact word overlap when both sides heard it. */
export function join(pieces: string[]): string {
  const key = (word: string): string => word.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
  const kept: string[] = []
  for (const piece of pieces.filter(Boolean)) {
    const before = kept.at(-1)?.split(/\s+/) ?? [], after = piece.split(/\s+/)
    let shared = Math.min(before.length, after.length, 5)
    while (shared >= 2 && !before.slice(-shared).every((word, i) => key(word) && key(word) === key(after[i]!))) shared--
    const rest = shared >= 2 ? after.slice(shared).join(' ') : piece
    if (rest) kept.push(rest)
  }
  return cleanSpeech(joined(kept))
}
