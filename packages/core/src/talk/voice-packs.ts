import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { HEART_VOICE, type VoiceAsk, type VoicePack, type VoiceShopStatus } from '@app/shared'
import { Downloads } from '../store/downloads.ts'
import { readState, writeState } from '../store/files.ts'
import { readOwn, type Said } from './own-voice.ts'
import type { BundledPart } from '../store/bundled.ts'
import { HEART_PACK, KOKORO_REPO, MISAKI, partAllowed, type Parts, type PartsOptions } from './parts.ts'
import { KOKORO_LOCALES, type SpeakerFiles } from './speaker.ts'
import { BRITISH_FILES, kokoroVoiceId, packSchema, VoiceCatalog, voicePage, type VoicePage } from './voice-catalog.ts'

const FOLDER = 'kokoro-voices'
const entrySchema = z.strictObject({ pack: packSchema, ready: z.boolean(), ownsStyle: z.boolean() })
/** A voice the person added. Its file is a copy of theirs, in the app's folder. */
const ownSchema = z.strictObject({
  id: z.string().regex(kokoroVoiceId), name: z.string().min(1).max(40), gender: z.enum(['woman', 'man']), bytes: z.number().int().positive(), sha: z.string().regex(/^[a-f0-9]{64}$/),
  license: z.strictObject({ name: z.string(), url: z.string() }).optional(), source: z.string().optional(),
})
type OwnEntry = z.infer<typeof ownSchema>
const ownPack = (o: OwnEntry): VoicePack => ({
  id: o.id, name: o.name, frontend: 'kokoro', language: 'en', accent: KOKORO_LOCALES.get(o.id[0]!)!.accent, gender: o.gender, sampleRate: HEART_PACK.sampleRate,
  engine: HEART_PACK.engine, files: [], license: o.license ?? { name: '', url: '' }, source: o.source ?? '', own: true,
})
const stateSchema = z.strictObject({ folder: z.string().nullable(), chosen: z.string(), entries: z.array(entrySchema), own: z.array(ownSchema).default([]) })
type Entry = z.infer<typeof entrySchema>
const styleOf = (pack: VoicePack) => pack.files.find((file) => file.role === 'style')!

/** Only this recipe can turn a catalogue result into files the bundled runtime opens. */
function installable(pack: VoicePack): boolean {
  const { id, files } = pack
  const locale = KOKORO_LOCALES.get(id[0]!)
  const style = files.find((file) => file.role === 'style')
  if (!locale || pack.frontend !== 'kokoro' || pack.engine.id !== HEART_PACK.engine.id || pack.sampleRate !== HEART_PACK.sampleRate ||
    !kokoroVoiceId.test(id) || id === HEART_VOICE ||
    !style || style.name !== `${id}.bin` || style.sum.kind !== 'sha256' || style.bytes !== styleOf(HEART_PACK).bytes) return false
  const prefix = `https://huggingface.co/${KOKORO_REPO}/resolve/`
  if (!style.url.startsWith(prefix) || !new RegExp(`^[a-f0-9]{40}/voices/${id}\\.bin$`).test(style.url.slice(prefix.length))) return false
  return !locale.british || Object.entries(BRITISH_FILES).every(([role, name]) =>
    files.some((file) => file.role === role && file.name === name && file.url === `${MISAKI}/${name}` && file.sum.kind === 'git-blob-sha1'))
}

interface VoicePacksOptions extends Pick<PartsOptions, 'folder' | 'modelsFolder' | 'downloads'> {
  bundled?: BundledPart[]
  heart: Parts
  page?: VoicePage
  changed: () => void
}

export class VoicePacks {
  readonly catalog: VoiceCatalog
  #options: VoicePacksOptions
  #downloads: Downloads
  #file: string
  #folder: string | null = null
  #chosen = HEART_VOICE
  #entries = new Map<string, Entry>()
  #own = new Map<string, OwnEntry>()
  #removing = new Set<string>()
  #problem: string | undefined
  #included = new Map<string, { pack: VoicePack; voice: string; words?: [string, string] }>()

  constructor(options: VoicePacksOptions) {
    this.#options = options
    const part = options.bundled?.find((p) => p.kind === 'voice' && p.source === HEART_PACK.source)
    if (part && options.heart.status().bundled) for (const file of part.files) {
      const id = file.name.endsWith('.bin') ? file.name.slice(0, -4) : ''
      const locale = KOKORO_LOCALES.get(id[0] ?? '')
      if (!locale || !kokoroVoiceId.test(id) || id === HEART_VOICE || file.bytes !== styleOf(HEART_PACK).bytes) continue
      const listed = (name: string, role: string) => {
        const found = part.files.find((f) => f.name === name)
        return found && { at: found.at, spec: { role, name, url: part.source, bytes: found.bytes, sum: { kind: 'sha256' as const, value: found.sha256 } } }
      }
      const gold = listed(BRITISH_FILES['dictionary-gold'], 'dictionary-gold')
      const silver = listed(BRITISH_FILES['dictionary-silver'], 'dictionary-silver')
      if (locale.british && (!gold || !silver)) continue
      const files = HEART_PACK.files.filter((f) => f.role !== 'style' && (!locale.british || !f.role.startsWith('dictionary-')))
      files.push(listed(file.name, 'style')!.spec)
      const words: [string, string] | undefined = locale.british && gold && silver ? [gold.at, silver.at] : undefined
      if (words && gold && silver) files.push(gold.spec, silver.spec)
      const name = id.slice(3).replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
      this.#included.set(id, { voice: file.at, words, pack: { ...HEART_PACK, id, name, language: locale.language, accent: locale.accent, gender: id[1] === 'f' ? 'woman' : 'man', files, bundled: true } })
    }
    this.catalog = new VoiceCatalog(options.page ?? voicePage(path.join(path.dirname(options.folder), 'hub-cache')))
    this.#file = path.join(options.folder, 'voices.json')
    const saved = stateSchema.safeParse(readState(this.#file))
    if (saved.success && this.#included.has(saved.data.chosen)) this.#chosen = saved.data.chosen
    if (saved.success && saved.data.folder && path.isAbsolute(saved.data.folder) && path.basename(saved.data.folder) === FOLDER) {
      this.#folder = saved.data.folder
      for (const entry of saved.data.entries) if (installable(entry.pack)) this.#entries.set(entry.pack.id, entry)
      for (const own of saved.data.own) if (KOKORO_LOCALES.has(own.id[0]!)) this.#own.set(own.id, own)
      if (this.#entries.get(saved.data.chosen)?.ready || this.#own.has(saved.data.chosen)) this.#chosen = saved.data.chosen
    }
    this.#downloads = new Downloads({
      allowed: partAllowed, ...options.downloads, stateFile: path.join(options.folder, 'voice-packs-downloads.json'),
      isDone: (id) => this.#there(id),
      retainOnCancel: (file) => file.url.startsWith(`${MISAKI}/gb_`),
      finish: async ({ id }, folder, written, signal) => {
        signal.throwIfAborted()
        const entry = this.#entries.get(id)
        if (!entry || folder !== this.#folder) throw new Error('The saved description of this voice is missing.')
        const ready = { ...entry, ready: true, ownsStyle: entry.ownsStyle || written.includes(styleOf(entry.pack).name) }
        this.#entries.set(id, ready)
        try { this.#save() } catch (error) { this.#entries.set(id, entry); throw error }
      },
      onChange: () => options.changed(),
    })
  }

  #save(): void {
    writeState(this.#file, { folder: this.#folder, chosen: this.#chosen, entries: [...this.#entries.values()], own: [...this.#own.values()] })
  }

  #localFiles(pack: VoicePack) {
    return [styleOf(pack), ...Object.entries(BRITISH_FILES).flatMap(([role, name]) =>
      pack.files.filter((file) => file.role === role && file.name === name && file.url === `${MISAKI}/${name}`))]
  }

  #there(id: string): boolean {
    const own = this.#own.get(id)
    if (own) return !!this.#folder && !this.#removing.has(id) && statSync(path.join(this.#folder, `${id}.bin`), { throwIfNoEntry: false })?.size === own.bytes
    const entry = this.#entries.get(id), folder = this.#folder
    return !!entry?.ready && !!folder && !this.#removing.has(id) && this.#localFiles(entry.pack).every((file) => {
      const stat = statSync(path.join(folder, file.name), { throwIfNoEntry: false })
      return stat?.isFile() && stat.size === file.bytes
    })
  }

  get chosen(): string { return this.#chosen }

  status(): VoiceShopStatus {
    const installed: VoicePack[] = this.#options.heart.files() ? [{ ...HEART_PACK, ...(this.#options.heart.status().bundled ? { bundled: true as const } : {}) }, ...[...this.#included.values()].map((v) => v.pack)] : []
    for (const [id, entry] of this.#entries) if (!this.#included.has(id) && this.#there(id)) installed.push(entry.pack)
    for (const [id, own] of this.#own) if (this.#there(id)) installed.push(ownPack(own))
    const downloads = this.#downloads.list().flatMap((job) => {
      const entry = this.#entries.get(job.id)
      return entry && job.state !== 'done' ? [{ pack: entry.pack, job }] : []
    })
    const heart = this.#options.heart.job()
    if (heart && heart.state !== 'done') downloads.unshift({ pack: HEART_PACK, job: { ...heart, id: HEART_VOICE } })
    return { chosen: this.#chosen, installed, downloads, ...(this.#problem ? { problem: this.#problem } : {}) }
  }

  files(id: string): SpeakerFiles | null {
    const heart = this.#options.heart.files()
    if (!heart || id === HEART_VOICE) return heart
    const included = this.#included.get(id)
    if (included) return { ...heart, voice: included.voice, ...(included.words ? { british: true, words: included.words } : {}) }
    if (!this.#there(id)) return null
    const folder = this.#folder!, gold = path.join(folder, BRITISH_FILES['dictionary-gold']), silver = path.join(folder, BRITISH_FILES['dictionary-silver'])
    // An own British voice says words the British way once those word lists are here. They come with any British voice of the shop.
    const british = KOKORO_LOCALES.get(id[0]!)!.british && (!this.#own.has(id) || [gold, silver].every((file) => statSync(file, { throwIfNoEntry: false })?.isFile()))
    return { ...heart, voice: path.join(folder, `${id}.bin`), ...(british ? { british, words: [gold, silver] } : {}) }
  }

  /** Takes a voice from a file or folder of the person, or says what has to be asked first. */
  add(from: string, said: Said): { ask: VoiceAsk } | { added: string } {
    const read = readOwn(from, said)
    if ('ask' in read) return read
    const { data, sha, name, british, gender, license, source } = read.own
    const id = `${british ? 'b' : 'a'}${gender === 'woman' ? 'f' : 'm'}_own_${sha.slice(0, 12)}`
    const previousFolder = this.#folder, before = this.#own.get(id)
    this.#folder ??= path.join(this.#options.modelsFolder(), FOLDER)
    mkdirSync(this.#folder, { recursive: true })
    writeFileSync(path.join(this.#folder, `${id}.bin`), data)
    this.#own.set(id, { id, name, gender, bytes: data.length, sha, ...(license ? { license } : {}), ...(source ? { source } : {}) })
    try { this.#save() } catch (error) {
      if (before) this.#own.set(id, before)
      else this.#own.delete(id)
      this.#folder = previousFolder
      throw error
    }
    this.#options.changed()
    return { added: id }
  }

  require(id: string): SpeakerFiles {
    const files = this.files(id)
    if (!files) throw new Error('Install this voice and the Kokoro files it needs first.')
    return files
  }

  choose(id: string): void {
    this.require(id)
    const previous = this.#chosen
    this.#chosen = id
    try { this.#save() } catch (error) { this.#chosen = previous; throw error }
    this.#problem = undefined
    this.#options.changed()
  }

  problem(problem?: string): void {
    if (this.#problem === problem) return
    this.#problem = problem
    this.#options.changed()
  }

  async get(id: string): Promise<void> {
    if (this.#included.has(id)) return
    if (this.#removing.has(id)) throw new Error('Wait for this voice to finish being deleted.')
    if (this.#there(id)) return
    const saved = this.#entries.get(id)
    const offer = this.catalog.offer(id)
    if (!saved && offer?.state === 'needs-newer') throw new Error(offer.missing)
    const pack = saved?.pack ?? offer?.pack
    if (!pack || !installable(pack)) throw new Error('Find this voice in the shop first.')

    const previousFolder = this.#folder
    this.#folder ??= path.join(this.#options.modelsFolder(), FOLDER)
    this.#entries.set(id, { pack, ready: false, ownsStyle: saved?.ownsStyle ?? false })
    try { this.#save() } catch (error) {
      if (saved) this.#entries.set(id, saved)
      else this.#entries.delete(id)
      this.#folder = previousFolder
      throw error
    }
    const files = this.#localFiles(pack).map(({ name, url, bytes, sum }) => ({
      name, url, bytes, ...(sum.kind === 'sha256' ? { sha256: sum.value } : { gitBlobSha1: sum.value }),
    }))
    await this.#downloads.start({ id, label: pack.name, kind: 'model', files }, this.#folder)
  }

  stop(id: string): void {
    if (this.#downloads.list().some((job) => job.id === id)) this.#downloads.pause(id)
  }

  async delete(id: string, release: () => Promise<void>): Promise<void> {
    if (this.#included.has(id)) throw new Error('This voice comes with Peruere.')
    const entry = this.#entries.get(id), own = this.#own.get(id), folder = this.#folder
    if (!(entry || own) || !folder || this.#removing.has(id)) return
    this.#removing.add(id)
    try {
      if (this.#downloads.list().some((job) => job.id === id)) await this.#downloads.cancel(id)
      await release()
      if (own) {
        // Only the copy the app made. The person's own file stays where it is.
        await rm(path.join(folder, `${id}.bin`), { force: true })
        this.#own.delete(id)
      }
      if (entry?.ownsStyle) {
        const file = styleOf(entry.pack), at = path.join(folder, file.name)
        const stat = statSync(at, { throwIfNoEntry: false })
        if (stat?.isFile() && stat.size === file.bytes && createHash('sha256').update(readFileSync(at)).digest('hex') === file.sum.value) await rm(at)
      }
      this.#entries.delete(id)
      if (this.#chosen === id) { this.#chosen = HEART_VOICE; this.#problem = undefined }
      this.#save()
    } finally {
      this.#removing.delete(id)
      this.#options.changed()
    }
  }

  close(): Promise<void> { return this.#downloads.close() }
}
