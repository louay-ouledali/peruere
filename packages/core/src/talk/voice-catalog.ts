import { z } from 'zod'
import { HEART_VOICE, TALK_RATE, type VoiceOffer, type VoicePack, type VoicePackFile, type VoiceSearch } from '@app/shared'
import { isSafeName } from '../store/files.ts'
import { getPage } from '../store/remote.ts'
import { APACHE, HEART_PACK, KOKORO_ENGINE, KOKORO_REPO, MISAKI, MISAKI_REV } from './parts.ts'
import { KOKORO_LOCALES } from './speaker.ts'

const HF = 'https://huggingface.co'
const GITHUB = 'https://api.github.com'
const blobId = z.string().regex(/^[a-f0-9]{40}$/)
const sha256 = z.string().regex(/^[a-f0-9]{64}$/)
const size = z.number().int().positive()
const label = z.string().trim().min(1).max(100).regex(/^[^<>\p{C}]+$/u)
const key = z.string().regex(/^[\w.-]{1,100}$/)
const repoId = z.string().regex(/^\w[\w.-]{0,99}\/\w[\w.-]{0,99}$/)
export const kokoroVoiceId = /^[a-z][fm]_[a-z0-9][a-z0-9_-]{0,79}$/
const gender = z.enum(['woman', 'man'])
const https = z.url({ protocol: /^https$/ }).max(2_000).refine((value) => {
  // The check for an address before this one doesn't stop here, so what is none comes this far too.
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return !url.username && !url.password && !url.port
})
const license = z.strictObject({ name: label, url: https })
const engine = z.strictObject({ id: key, version: label.optional().catch(undefined), license })
const fileSchema = z.strictObject({
  role: key, name: z.string().refine(isSafeName), url: https, bytes: size,
  sum: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('sha256'), value: sha256 }),
    z.strictObject({ kind: z.literal('git-blob-sha1'), value: blobId }),
  ]),
})
const description = {
  name: label, frontend: key, language: z.string().regex(/^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/),
  accent: label.optional().catch(undefined), gender: gender.optional().catch(undefined), sampleRate: size.max(384_000), engine,
}
export const packSchema = z.strictObject({
  ...description, id: key, files: z.array(fileSchema).min(1).max(40), license, source: https,
  speaker: label.optional(), recommendation: label.optional(),
})

const siblings = z.object({
  rfilename: z.string(), size: z.number().int().nonnegative().optional().catch(undefined),
  blobId: blobId.optional().catch(undefined), lfs: z.object({ size, sha256 }).nullish().catch(undefined),
})
const repoSchema = z.object({
  id: repoId, sha: blobId.optional().catch(undefined), tags: z.array(z.string().optional().catch(undefined)).optional().catch(undefined),
  private: z.boolean().optional().catch(undefined), gated: z.union([z.boolean(), z.string()]).optional().catch(undefined).transform((v) => v === true || typeof v === 'string' && v !== 'false' && v !== ''), disabled: z.boolean().optional().catch(undefined),
  cardData: z.object({ license: z.string().optional().catch(undefined), license_name: label.optional().catch(undefined), license_link: https.optional().catch(undefined), voice_pack: z.unknown().optional() }).optional().catch(undefined),
  siblings: z.array(siblings.optional().catch(undefined)).optional().catch(undefined),
})
const treeFile = z.object({
  path: z.string(), type: z.literal('file'), size, lfs: z.object({ oid: sha256, size: size.optional().catch(undefined) }),
})
const dictionary = z.object({ name: z.string(), size: size.max(20e6), sha: blobId, type: z.literal('file') })
export const BRITISH_FILES = { 'dictionary-gold': 'gb_gold.json', 'dictionary-silver': 'gb_silver.json' } as const
const VOICE_BYTES = HEART_PACK.files.find((f) => f.role === 'style')!.bytes
const afresh = (id: string, revision: string, name: string): string => `${HF}/${id}/resolve/${revision}/${name.split('/').map(encodeURIComponent).join('/')}`
const metadataHost = (url: URL): boolean => url.protocol === 'https:' && !url.port && !url.username && !url.password &&
  (url.origin === HF || url.origin === GITHUB)
type Page = { data: unknown; next: string | null; notice?: string }
export type VoicePage = (url: string) => Promise<Page>
export const voicePage = (hubCache?: string): VoicePage => (url) => getPage(url, { allowed: metadataHost, hubCache, timeoutMs: 20_000, who: url.startsWith(GITHUB) ? 'GitHub' : undefined }, 8e6)


/** For ordinary Hub repos the manifest is publisher metadata. A format tag alone never establishes compatibility. */
const manifest = z.object({
  ...description,
  files: z.array(z.object({ path: z.string().max(500), role: key })).min(1).max(40),
  speakers: z.array(label).min(1).max(100),
  speakerMode: z.enum(['fixed-only', 'fixed-presets']),
  realPerson: z.literal(false),
})
const engineExcluded = /\bpiper\b|\b(?:a?gpl|lgpl)(?:\b|\d)/i
const knownPerson = /real[-_ ]person|celebrity/i
const closedLicense = /^(?:other|unknown|none|unlicensed|proprietary|non[-_ ]?commercial)$/i
const licenses: Record<string, string> = { 'apache-2.0': 'Apache 2.0', 'cc-by-4.0': 'Creative Commons Attribution 4.0', 'cc0-1.0': 'CC0 1.0 Universal' }

type HubVoice = z.infer<typeof repoSchema>

function voiceLicense(repo: HubVoice): VoicePack['license'] | undefined {
  const licenseId = repo.cardData?.license?.trim().toLowerCase() || repo.tags?.find((tag) => tag?.startsWith('license:'))?.slice(8)
  const named = licenseId && !closedLicense.test(licenseId) ? repo.cardData?.license_name ?? licenses[licenseId] ?? licenseId.toUpperCase() : repo.cardData?.license_name
  const checked = license.safeParse({ name: named, url: repo.cardData?.license_link ?? `${HF}/${repo.id}` })
  return checked.success && !closedLicense.test(checked.data.name) ? checked.data : undefined
}

function publisherPacks(repo: HubVoice, declaration: unknown, detail = false): VoicePack[] {
  if (repo.gated || repo.private || repo.disabled || detail && !repo.sha) return []
  const checked = voiceLicense(repo)
  const read = manifest.safeParse(declaration)
  if (!checked || !read.success) return []
  const { files, speakers, speakerMode, realPerson: _, ...pack } = read.data
  if ([repo.id, pack.engine.id, pack.engine.license.name].some((value) => engineExcluded.test(value.replace(/_/g, '-'))) ||
    [repo.id, pack.name, ...speakers, ...(repo.tags ?? []).filter((tag): tag is string => tag !== undefined)].some((value) => knownPerson.test(value)) ||
    (speakerMode === 'fixed-only' && [repo.id, ...(repo.tags ?? []).filter((tag): tag is string => tag !== undefined)].some((value) => /voice[-_ ]?clon/i.test(value)))) return []

  const blobs = new Map(repo.siblings?.flatMap((file) => file ? [[file.rfilename, file] as const] : []))
  const components: VoicePackFile[] = []
  for (const { path, role } of files) {
    const blob = blobs.get(path), parts = path.split('/')
    if (!parts.every((part) => isSafeName(part) && !part.startsWith('.'))) return []
    if (!blob || !repo.sha) { if (detail) return []; continue }
    const identity = { name: parts.at(-1)!, role, url: afresh(repo.id, repo.sha, path) }
    if (blob.lfs) components.push({ ...identity, bytes: blob.lfs.size, sum: { kind: 'sha256', value: blob.lfs.sha256 } })
    else if (blob.size && blob.blobId) components.push({ ...identity, bytes: blob.size, sum: { kind: 'git-blob-sha1', value: blob.blobId } })
    else if (detail) return []
  }
  const unique = [...new Set(speakers)]
  return unique.map((speaker, index) => ({
    ...pack, id: `${repo.id}:${index}`, name: unique.length > 1 ? `${pack.name} (${speaker})` : pack.name, speaker,
    license: checked, source: repo.sha ? `${HF}/${repo.id}/tree/${repo.sha}` : `${HF}/${repo.id}`, files: components,
  }))
}

/** A repository can publish its declaration as a small file instead of card metadata. */
function manifestStub(repo: HubVoice): VoiceOffer | undefined {
  if (repo.gated || repo.private || repo.disabled || !repo.siblings?.some((f) => f?.rfilename === 'voice-pack.json')) return
  const tags = (repo.tags ?? []).filter((t): t is string => t !== undefined)
  if ([repo.id, ...tags].some((value) => knownPerson.test(value) || engineExcluded.test(value))) return
  const license = voiceLicense(repo)
  if (!license) return
  const pack: VoicePack = { id: `${repo.id}:0`, name: repo.id.split('/')[1]!, language: 'und', frontend: 'unknown',
    sampleRate: TALK_RATE.out, engine: { id: 'unknown', license }, license, source: `${HF}/${repo.id}`, files: [] }
  return { pack, state: 'needs-newer', missing: 'Open to check the voice pack and its requirements.' }
}

const needsVoiceEngine = (pack: VoicePack): VoiceOffer => ({ pack, state: 'needs-newer',
  missing: pack.frontend === 'llama-tts' ? 'Fixed-speaker llama-tts support is switched off.' :
    `A compatible ${pack.frontend} frontend and ${pack.engine.id}${pack.engine.version ? ` ${pack.engine.version}` : ''} engine are needed.` })

const message = (e: unknown): string => e instanceof Error ? e.message : 'Hugging Face could not be reached.'

export class VoiceCatalog {
  #page: VoicePage
  #offers = new Map<string, VoiceOffer>()
  #dictionaries: Promise<VoicePackFile[]> | null = null
  constructor(page: VoicePage = voicePage()) { this.#page = page }

  offer(id: string): VoiceOffer | undefined { return this.#offers.get(id) }

  #last = new Map<string, VoiceSearch>()
  #kokoroWork: Promise<{ packs: VoicePack[]; notices: string[] }> | undefined

  async open(id: string): Promise<VoiceOffer> {
    const offer = this.#offers.get(id)
    if (!offer) throw new Error('Look for this voice again first.')
    if (offer.state === 'runs-now') return offer
    const repo = id.split(':')[0]!
    const read = repoSchema.safeParse((await this.#page(`${HF}/api/models/${repo}?blobs=true`)).data)
    if (!read.success || read.data.id !== repo || !read.data.sha) throw new Error('This voice could not be verified.')
    const row = read.data
    let declaration = row.cardData?.voice_pack
    if (declaration === undefined && row.siblings?.some((file) => file?.rfilename === 'voice-pack.json' && file.size && file.size <= 64_000 && !file.lfs)) {
      declaration = (await this.#page(afresh(repo, read.data.sha, 'voice-pack.json'))).data
    }
    const pack = publisherPacks(row, declaration, true).find((p) => p.id === id)
    if (!pack) throw new Error('This voice pack does not have verified file details.')
    return needsVoiceEngine(pack)
  }

  async search(text: string): Promise<VoiceSearch> {
    const words = text.trim(), query = words.toLowerCase().split(/\s+/).filter(Boolean)
    const params = new URLSearchParams({ pipeline_tag: 'text-to-speech', search: words, sort: 'downloads', direction: '-1', limit: '40', full: 'true', cardData: 'true' })
    const [kokoro, list] = await Promise.allSettled([
      this.#kokoroWork ??= this.#kokoro().finally(() => { this.#kokoroWork = undefined }),
      this.#page(`${HF}/api/models?${params}`).then((page) => {
        if (!Array.isArray(page.data)) throw new Error('Hugging Face returned a voice list the app could not read.')
        return { rows: page.data, notice: page.notice }
      }),
    ])
    const notices: string[] = []
    const current = kokoro.status === 'fulfilled' ? kokoro.value : { packs: [], notices: [message(kokoro.reason)] }
    notices.push(...current.notices)
    if (list.status === 'rejected') notices.push(message(list.reason))
    else if (list.value.notice) notices.push(list.value.notice)
    const offers: VoiceOffer[] = [HEART_PACK, ...current.packs].filter((pack) => {
      const tags = [pack.id, pack.name, pack.language, pack.accent, pack.gender, pack.recommendation, pack.frontend].join(' ').toLowerCase()
      return query.every((word) => tags.includes(word))
    }).map((pack) => ({ pack, state: 'runs-now' }))
    const kept = this.#last.get(words)?.offers ?? []
    if (kokoro.status === 'rejected') offers.push(...kept.filter((o) => o.state === 'runs-now' && o.pack.id !== HEART_VOICE))
    offers.sort((a, b) => Number(b.pack.id === HEART_VOICE) - Number(a.pack.id === HEART_VOICE) ||
      Number(!!b.pack.recommendation) - Number(!!a.pack.recommendation) || a.pack.name.localeCompare(b.pack.name))
    if (list.status === 'fulfilled') for (const raw of list.value.rows.slice(0, 40)) {
      const read = repoSchema.safeParse(raw)
      if (!read.success || read.data.id === KOKORO_REPO) continue
      const declaration = read.data.cardData?.voice_pack
      const summaries = publisherPacks(read.data, declaration).map(needsVoiceEngine)
      const stub = declaration === undefined && manifestStub(read.data)
      if (stub) summaries.push(stub)
      for (const offer of summaries) if (!offers.some((o) => o.pack.id === offer.pack.id)) offers.push(offer)
    }
    else offers.push(...kept.filter((o) => o.state === 'needs-newer'))
    for (const offer of offers) {
      if (this.#offers.size >= 2_000) this.#offers.delete(this.#offers.keys().next().value!)
      this.#offers.set(offer.pack.id, offer)
    }
    const incomplete = list.status === 'rejected' || !!list.value.notice || kokoro.status === 'rejected' ||
      current.notices.some((n) => n.startsWith('Hugging Face asks for a break.'))
    const result = { offers, notices: [...new Set(notices)], ...(incomplete ? { incomplete } : {}) }
    if (this.#last.size >= 50) this.#last.delete(this.#last.keys().next().value!)
    this.#last.set(words, result)
    return result
  }

  async #kokoro(): Promise<{ packs: VoicePack[]; notices: string[] }> {
    const first = await this.#page(`${HF}/api/models/${KOKORO_REPO}`)
    const meta = repoSchema.parse(first.data)
    const notices: string[] = first.notice ? [first.notice] : []
    const revision = blobId.parse(meta.sha)
    const endpoint = `${HF}/api/models/${KOKORO_REPO}/tree/${revision}/voices`
    const entries = new Map<string, z.infer<typeof treeFile>>()
    const cursors = new Set<string>()
    let cursor: string | null = null
    do {
      const { data, next, notice } = await this.#page(cursor ? `${endpoint}?${new URLSearchParams({ cursor })}` : endpoint)
      if (notice) notices.push(notice)
      if (!Array.isArray(data)) throw new Error('The Kokoro voice tree could not be read.')
      for (const item of data) {
        const file = treeFile.safeParse(item)
        const id = file.success && /^voices\/([^.]+)\.bin$/.exec(file.data.path)?.[1]
        if (file.success && id && kokoroVoiceId.test(id) && id !== HEART_VOICE && file.data.size === VOICE_BYTES &&
          (file.data.lfs.size === undefined || file.data.lfs.size === file.data.size)) entries.set(id, file.data)
      }
      if (next && (cursors.has(next) || cursors.size >= 49)) throw new Error('The Kokoro voice tree did not finish.')
      if (next) cursors.add(next)
      cursor = next
    } while (cursor)

    const packs: VoicePack[] = [], unavailable = new Set<string>()
    const british = [...entries.keys()].some((id) => KOKORO_LOCALES.get(id[0]!)?.british)
      ? await this.#british().catch(() => null) : null
    for (const [id, file] of entries) {
      const code = id[0]!, locale = KOKORO_LOCALES.get(code)
      if (!locale) { unavailable.add(code); continue }
      if (locale.british && !british) continue
      const style: VoicePackFile = { role: 'style', name: `${id}.bin`, url: afresh(KOKORO_REPO, revision, file.path), bytes: file.size, sum: { kind: 'sha256', value: file.lfs.oid } }
      const base = HEART_PACK.files.filter((f) => f.role !== 'style' && (!locale.british || !f.role.startsWith('dictionary-')))
      packs.push({
        id, name: id.slice(3).replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase()),
        frontend: 'kokoro', language: locale.language, accent: locale.accent, gender: id[1] === 'f' ? 'woman' : 'man',
        sampleRate: TALK_RATE.out, license: APACHE, source: `${HF}/${KOKORO_REPO}/tree/${revision}/voices`, engine: KOKORO_ENGINE,
        files: [...base, style, ...(locale.british ? british! : [])],
        ...(id === 'bf_emma' ? { recommendation: 'Recommended for British English (B−).' } : {}),
      })
    }
    if (unavailable.size) notices.push(`Kokoro voice language codes ${[...unavailable].sort().join(', ')} are unavailable because this frontend cannot turn their words into sounds.`)
    if (!british && [...entries.keys()].some((id) => KOKORO_LOCALES.get(id[0]!)?.british)) notices.push('British English voices need two Misaki dictionaries. Their file details could not be verified.')
    return { packs, notices }
  }

  #british(): Promise<VoicePackFile[]> {
    this.#dictionaries ??= (async () => {
      const data = z.array(z.unknown()).parse(
        (await this.#page(`${GITHUB}/repos/hexgrad/misaki/contents/misaki/data?ref=${MISAKI_REV}`)).data,
      )
      return Object.entries(BRITISH_FILES).map(([role, name]): VoicePackFile => {
        const source = data.find((entry) => (entry as { name?: unknown } | null)?.name === name)
        const file = dictionary.parse(source)
        return { role, name, url: `${MISAKI}/${name}`, bytes: file.size, sum: { kind: 'git-blob-sha1', value: file.sha } }
      })
    })().catch((error: unknown) => { this.#dictionaries = null; throw error })
    return this.#dictionaries
  }
}
