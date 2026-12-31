import type { DrawModel } from '@app/shared'
import { NEWER_PROGRAM } from '@app/shared'
import type { DownloadFile } from '../store/downloads.ts'
import { Refused } from '../store/remote.ts'
import { cardText, describedBy, detailUrl, fileId, filePath, filesOf, HUB, HubPages, isGated, lineage, namedLicense, offeredFiles, picturesIn, picturesOf, preview, queryOf, type Asks } from './hub.ts'
import { blocked, spaced, licenseLabel } from './lora-shop.ts'
import { shopWeights } from './weights.ts'
import { Unreachable } from '../store/remote.ts'
import { HubBreak } from '../store/hub-requests.ts'
import { OFFERED, type Wording } from './list.ts'
import { ANIMAGINE, object, repoId, strings, words, type CompanionSource, type Recipe } from './recipes.ts'

export interface BundlePart { role: string; source: string; file: DownloadFile; license?: DrawModel['license'] }
export interface PictureChoice {
  id: string; name: string; recipe: string | null; repo: string; page: string; bases: string[]; about: string
  maker: NonNullable<DrawModel['maker']>; good?: string[]; pictures: string[]; anime: boolean; wording?: Wording
  downloads: number; bytes?: number; files?: DrawModel['files']; gated: boolean; license?: DrawModel['license']; parts: BundlePart[]; unavailable?: string; recommended?: DrawModel['recommended']
}

const downloadsOf = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0
const NEWER = NEWER_PROGRAM
const FORMATS = ['gguf', 'safetensors', 'sft']
/** The second Stable Diffusion runs in the same pipeline as the first, and is another kind. */
const SECOND = /(?:^|[/_-])(?:sd-?2|sd-turbo|stable-diffusion-v?-?2)/i
/** Made to be done in a few steps. With the usual number of them the picture burns. */
const QUICK = /(?:^|[-_. ])(?:lightning|turbo|lcm|hyper)(?=$|[-_. \d])/i
const SHARD = /[-_]\d{5}-of-\d{5}\./
const ANIME = /(?:animagine|anime|counterfeit|anything[-_]?v|meinamix|illustrious|noob[-_ ]?ai|(?:^|[/_.-])pony(?:$|[_.-]))/i
const LOGOS: Record<string, string> = { stabilityai: 'stability', 'tongyi-mai': 'alibaba', 'black-forest-labs': 'bfl' }
export function wantsAnime(repos: string[], tags: string[]): boolean {
  return repos.some((r) => ANIME.test(r)) || tags.some((tag) => /^(anime|danbooru)$/i.test(tag))
}
const equal = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()
const byRepo = (recipes: Recipe[], repos: string[]): Recipe | undefined => {
  const found = recipes.filter((r) => [...r.bases, ...r.sisters ?? [], ...r.sources?.map((s) => s.repo) ?? []].some((base) => repos.some((repo) => equal(repo, base))))
  return found.length === 1 ? found[0] : undefined
}
/** Only when the page names no base model that a recipe knows. */
const byPipeline = (recipes: Recipe[], tags: string[], repo: string): Recipe | undefined => {
  const found = recipes.filter((r) => r.pipelines?.some((p) => tags.some((tag) => equal(tag, p))) && !(r.id === 'sd1' && SECOND.test(repo)))
  return found.length === 1 ? found[0] : undefined
}
type File = ReturnType<typeof filesOf>[number]
const extension = (file: string): string => /\.([a-z0-9]{1,24})$/i.exec(file)?.[1]?.toLowerCase() ?? ''
const supported = (file: string, slot: Recipe['slots'][number]): boolean => (slot.extensions ?? FORMATS).includes(extension(file))
function part(role: string, f: File, license?: DrawModel['license']): BundlePart {
  const ext = extension(f.source)
  return { role, source: f.source, file: { name: `${f.sha256}.${ext === 'sft' ? 'safetensors' : ext}`, url: f.url, bytes: f.bytes, sha256: f.sha256! }, ...(license ? { license } : {}) }
}

const allowed = (repo: string, row: Record<string, unknown>): boolean => {
  const card = object(row.cardData)
  const files = Array.isArray(row.siblings) ? row.siblings.map(object) : []
  return row.disabled !== true && !blocked([spaced(repo), ...strings(row.tags), ...lineage(card, []),
    ...[card.pretty_name, card.description, card.model_description].map((s) => words(s, 1000)),
    ...files.map((f) => spaced(words(f.rfilename, 350)))])
}

type Fits = (recipe: Recipe, bytes: number) => boolean
const usualFirst = <T>(files: T[], name: (f: T) => string, size: (f: T) => number, fits: (f: T) => boolean): T[] => {
  const usual = (f: T): boolean => /q4_k_m/i.test(name(f))
  const reference = files.find((f) => usual(f) && size(f))
  const distance = (f: T): number => {
    if (reference) return size(f) ? Math.abs(size(f) - size(reference)) : Infinity
    const bits = /(?:^|[-_.])i?q(\d+)(?:[-_.]|$)/i.exec(name(f))?.[1]
    return bits ? Math.abs(Number(bits) - 4) : Infinity
  }
  return [...files].sort((a, b) => Number(fits(b)) - Number(fits(a))
    || Number(usual(b)) - Number(usual(a)) || (distance(a) - distance(b) || 0) || size(a) - size(b))
}

export class PictureShop {
  #pages: HubPages
  #known = new Map<string, { row: Record<string, unknown>; offer: PictureChoice }>()
  private readonly ask: Asks
  private readonly recipes: () => Recipe[]
  private readonly fits: Fits
  constructor(ask: Asks, recipes: () => Recipe[], fits: Fits = () => true) {
    this.ask = ask; this.recipes = recipes; this.fits = fits; this.#pages = new HubPages(ask)
  }

  choice(id: string): PictureChoice | undefined { return this.#known.get(id)?.offer }
  /** `asModel`: it stood among the LoRAs and turned out to be a whole model, whatever its tags say. */
  async restore(repo: string, id: string, asModel = false): Promise<void> {
    if (this.#known.has(id)) return
    if (!repoId(repo) || fileId(repo.toLowerCase()) !== id) throw new Error('This picture model is unavailable.')
    const row = { ...await this.#read(repo), id: repo, ...(asModel ? { asModel } : {}) }
    const offer = this.#summary(row, this.recipes())
    if (!offer) throw new Error('This picture model is unavailable.')
    this.#known.set(id, { row, offer })
  }
  async #read(repo: string) { return object(await this.ask.json(detailUrl(repo))) }

  look(repo: string): Promise<string | null> {
    return preview(this.ask, async () => {
      if (!repoId(repo)) return
      // The app takes some models from somebody who packed them. What they draw is shown on the page of the maker.
      const maker = this.recipes().find((r) => r.sources?.some((s) => equal(s.repo, repo)))?.bases[0]
      for (const page of [...new Set([repo, ...(maker ? [maker] : [])])]) {
        const model = await this.#read(page)
        if (isGated(model) || !allowed(page, model)) continue
        // Many makers keep their pictures only in the text of the page.
        const own = picturesOf(filesOf(page, model)), all = own.length ? own : picturesIn(await cardText(this.ask, page, model), page)
        if (all.length) return all
      }
      return
    })
  }

  async companion(repo: string, slot: Recipe['slots'][number], sources: CompanionSource[], current: Record<string, unknown> = {}, read = (repo: string) => this.#read(repo)) {
    for (const source of sources) {
      let model
      try { model = source.repo === repo ? current : await read(source.repo) }
      catch (e) { if (e instanceof Refused) continue; throw e }
      if (isGated(model) || model.disabled === true) continue
      const file = filesOf(source.repo, model).find((f) => f.source === source.file)
      if (!file?.sha256 || !supported(file.source, slot) || (source.bytes !== undefined && file.bytes !== source.bytes)
        || (source.checksumPrefix && !file.sha256.startsWith(source.checksumPrefix))) continue
      const terms = namedLicense(object(model.cardData), strings(model.tags))
      return part(slot.id, file, terms ? { name: terms, url: `${HUB}/${source.repo}` } : undefined)
    }
  }

  async page(text: string, next?: string, omit: string[] = [], reserve = 0) {
    const q = words(text, 100), recipes = this.recipes()
    if (blocked([q])) return { offers: [], next: null }
    const images = (filters: string[]): URLSearchParams => { const query = queryOf(filters, q, 'downloads'); query.set('pipeline_tag', 'text-to-image'); query.set('limit', '40'); return query }
    // Without words only what the program can draw with is shown. A list by downloads alone begins with kinds it doesn't know.
    const kinds = [...recipes].sort((a, b) => a.slots.length - b.slots.length).flatMap((r) => r.pipelines?.slice(0, 1) ?? [])
    const queries = q ? [images([]), images(['gguf'])] : [...['StableDiffusionXLPipeline', 'StableDiffusionPipeline'].map((p) => `diffusers:${p}`).filter((p) => kinds.includes(p)), ...kinds.filter((p) => !/:StableDiffusion/.test(p))].map((p) => images([p]))
    const seeds = !next && !q ? recipes.filter((r) => !r.bases.some((b) => omit.some((repo) => equal(repo, b)))).flatMap((r) => (r.sources ?? []).map((s) => ({ id: s.repo, ...s })))
      .filter((s, i, all) => all.findIndex((other) => equal(s.repo, other.repo)) === i && !omit.some((repo) => equal(repo, s.repo))).slice(0, Math.max(0, 12 - reserve)) : []
    // The same weights again, packed or copied by somebody else.
    const known = new Set([...recipes.flatMap((r) => r.bases), ...omit].map(plain))
    const copy = (row: Record<string, unknown>, offer: PictureChoice): boolean => !omit.some((r) => equal(r, offer.repo)) && !seeds.some((s) => equal(s.repo, offer.repo)) && !recipes.some((r) => !r.sources && r.bases.some((b) => equal(b, offer.repo)))
      && (known.has(plain(offer.repo)) || /v-?pred/i.test(offer.repo) || strings(row.tags).some((t) => t.startsWith('base_model:quantized:')))
    const summaries = new WeakMap<Record<string, unknown>, PictureChoice | undefined>()
    const summary = (row: Record<string, unknown>) => {
      if (!summaries.has(row)) summaries.set(row, this.#summary(row, recipes))
      return summaries.get(row)
    }
    const score = (row: Record<string, unknown>): number => {
      const offer = summary(row)
      if (offer && !q && (!offer.recipe || offer.unavailable || copy(row, offer))) return -1
      return offer ? (offer.recommended && !offer.unavailable ? 3 : !offer.unavailable ? (offer.recipe ? 2 : 1) : 0) * 1e12
        + Math.min(offer.downloads, 1e12 - 1) : -1
    }
    const page = await this.#pages.page(JSON.stringify([q, recipes.map((r) => r.id)]), queries, next, score,
      [...omit, ...seeds.map((s) => s.repo)].map((s) => s.toLowerCase()), reserve + seeds.length, q ? undefined : plain)
    const offers = [...seeds, ...page.rows].sort((a, b) => score(b) - score(a)).flatMap((row) => {
      const offer = summary(row)
      if (!offer) return []
      if (this.#known.size >= 2_000) this.#known.delete(this.#known.keys().next().value!)
      this.#known.set(offer.id, { row, offer })
      return [offer]
    })
    return { offers, next: page.next, notice: page.notice }
  }

  #summary(row: Record<string, unknown>, recipes: Recipe[]): PictureChoice | undefined {
    const repo = row.id
    if (!repoId(repo) || !allowed(repo, row)) return
    const card = object(row.cardData), tags = strings(row.tags), bases = lineage(card, tags)
    // A style that only adds to another model is no model.
    if (!row.asModel && tags.some((t) => t.startsWith('base_model:adapter:'))) return
    // Tiny models for testing programs draw nothing.
    if (/(?:^|[/-])tiny-|internal-testing/i.test(repo)) return
    const family = byRepo(recipes, [repo, ...bases]) ?? byPipeline(recipes, tags, repo), gated = isGated(row)
    const publisher = repo.split('/')[0]!, maker = { name: OFFERED.find((o) => o.repo?.startsWith(`${publisher}/`))?.maker?.name ?? publisher, ...(Object.hasOwn(LOGOS, publisher.toLowerCase()) ? { logo: LOGOS[publisher.toLowerCase()]! } : {}) }
    const named = namedLicense(card, tags) || (family && [...family.bases, ...family.sources?.map((s) => s.repo) ?? []].some((b) => equal(b, repo)) ? family.license : undefined)
    const license = named ? { name: licenseLabel(named), url: `${HUB}/${repo}` } : undefined
    const anime = wantsAnime([repo, ...bases], tags)
    const animagine = equal(repo, ANIMAGINE) || bases.some((b) => equal(b, ANIMAGINE))
    const knownWording = animagine ? OFFERED.find((o) => o.repo === ANIMAGINE)?.wording : undefined
    const format = words(card.prompt_format, 30), quick = family?.slots.length === 1 && QUICK.test(repo.split('/')[1]!)
    const told = [...(anime ? ['Anime and manga'] : /reali|photo|juggernaut/i.test(repo) ? ['Realistic photos'] : []), ...(quick ? ['Quick'] : [])]
    const wording = family && { ...family.wording, tags: format ? format === 'tags' : anime || family.wording.tags,
      guide: words(card.prompt_guide, 600) || family.wording.guide, ...knownWording,
      ...(quick ? { steps: 8, guidance: /sdxl-turbo/i.test(repo) ? 1 : 2 } : {}) }
    const good = [...new Set(strings(card.good).map((s) => words(s, 50)).filter((s) => /^\S+(?: \S+){1,2}$/.test(s)))].slice(0, 6)
    const name = words(card.pretty_name, 100) || (typeof row.file === 'string' ? family?.name : undefined) || nice(repo.split('/')[1]!)
    const primary = family?.slots.find((s) => s.id === 'model' || s.id === 'diffusion_model')
    const files = usualFirst(offeredFiles(row, (name) => (primary ? supported(name, primary) : FORMATS.includes(extension(name))) && mainWeight(name)),
      (f) => f.name, (f) => f.bytes, (f) => !family || !f.bytes || this.fits(family, f.bytes))
    // A page in many pieces, or with other things than a model, has nothing the program could take. The maker's own page of a known model is opened with the file the app knows.
    if (!files.length && Array.isArray(row.siblings) && row.siblings.length && !gated && typeof row.file !== 'string' && !family?.bases.some((b) => equal(b, repo))) return
    return { id: fileId(repo.toLowerCase()), name, repo, page: `${HUB}/${repo}`, bases, recipe: family?.id ?? null,
      maker, anime, pictures: [], gated, downloads: downloadsOf(row.downloads), about: words(card.description, 300) || words(card.model_description, 300), license, wording,
      good: good.length ? good : family?.good?.length ? family.good : told, recommended: typeof row.file === 'string' ? family?.recommended : undefined,
      bytes: files[0]?.bytes, files, parts: [],
      unavailable: gated ? 'Open the Hugging Face page to request access.' : family && files.length && files.every((f) => f.bytes && !this.fits(family, f.bytes)) ? 'Too big for this computer.' : undefined }
  }

  async open(id: string, selected?: string): Promise<PictureChoice> {
    const entry = this.#known.get(id)
    if (!entry) throw new Error('Look for it again first.')
    if (entry.offer.gated) return entry.offer
    const repo = entry.offer.repo, m = await this.#read(repo), recipes = this.recipes()
    const card = { ...object(entry.row.cardData), ...object(m.cardData) }
    const row: Record<string, unknown> = { ...entry.row, ...m, id: repo, cardData: card, tags: [...strings(entry.row.tags), ...strings(m.tags)] }
    const info = this.#summary(row, recipes)
    if (!info) throw new Error('This picture model is unavailable.')
    if (info.gated) return info
    let family = recipes.find((r) => r.id === info.recipe)
    const files = filesOf(repo, m), declared = object(card.components)
    info.pictures = picturesOf(files)
    let requests = 1
    const candidatesFor = (recipe?: Recipe) => {
      const primary = recipe?.slots.find((s) => s.id === 'model' || s.id === 'diffusion_model')
      const source = primary && object(declared[primary.id]).file
      const pin = recipe?.sources?.find((s) => equal(s.repo, repo))
      const candidates = files.filter((f) => f.sha256 && (f.source !== pin?.file || !pin.checksumPrefix || f.sha256.startsWith(pin.checksumPrefix))
        && (primary ? supported(f.source, primary) : FORMATS.includes(extension(f.source)))
        && !SHARD.test(f.source) && (filePath(source) ? f.source === source : f.source === row.file || mainWeight(f.source)))
      return usualFirst(candidates, (f) => f.source, (f) => f.bytes, (f) => !recipe || this.fits(recipe, f.bytes))
    }
    const choose = (choices: File[]): File | undefined => selected ? choices.find((f) => fileId(f.source) === selected) : choices[0]
    const headerFile = choose(candidatesFor(family))
    if (headerFile && this.ask.range && (!family || family.slots.length === 1) && FORMATS.includes(extension(headerFile.source))) {
      const read = this.ask.range
      const download = part('model', headerFile).file
      try {
        const head = await shopWeights({ name: headerFile.source, size: headerFile.bytes }, (offset, length) => {
          requests++
          return read(download, offset, length)
        }, recipes)
        if (head?.is === 'lora') return { ...info, unavailable: 'This file is a LoRA.' }
        // What the weights say counts over a tag of the page. A base model the page names is believed.
        if (head?.kind) family = recipes.find((r) => r.id === head.kind)
        else if (head && !byRepo(recipes, [repo, ...lineage(card, strings(row.tags))])) family = undefined
        if (!family) return { ...info, recipe: null, unavailable: head ? NEWER : 'This picture file header could not be read.' }
      } catch (e) {
        if (e instanceof Unreachable || e instanceof HubBreak) throw e
        return { ...info, unavailable: 'This picture file header could not be read.' }
      }
    }
    if (!family) return { ...info, unavailable: headerFile ? 'What this picture model needs could not be told.' : 'No single-file picture weights with a published checksum.' }
    if (family.id !== info.recipe) {
      info.recipe = family.id
      info.wording = family.wording
      info.unavailable = undefined
    }
    const primary = family.slots.find((s) => s.id === 'model' || s.id === 'diffusion_model')!
    let sorted = candidatesFor(family), picked = choose(sorted)
    const pending = new Map<string, Promise<Record<string, unknown>>>()
    const budget = 1 + family.slots.length
    const readPart = (repo: string): Promise<Record<string, unknown>> => {
      const previous = pending.get(repo)
      if (previous) return previous
      const request = ++requests <= budget ? this.#read(repo) : Promise.resolve({})
      pending.set(repo, request)
      return request
    }
    // Some makers publish a model only in many pieces. Then the same one is taken from where it is known to be in one file.
    if (!picked && !selected && family.bases.some((b) => equal(b, repo))) for (const source of family.sources ?? []) {
      const other = await readPart(source.repo).catch((e: unknown) => { if (e instanceof Refused) return {}; throw e })
      const file = isGated(other) || object(other).disabled === true ? undefined : filesOf(source.repo, other).find((f) =>
        f.source === source.file && f.sha256 && (!source.checksumPrefix || f.sha256.startsWith(source.checksumPrefix)))
      if (file) { sorted = [file]; picked = file; break }
    }
    if (selected && !picked) throw new Error('This file is unavailable.')
    if (!picked) return { ...info, unavailable: 'No single-file picture weights with a published checksum.' }
    const companions = await Promise.all(family.slots.filter((s) => s !== primary).map(async (slot) => {
      const data = object(declared[slot.id])
      const declaredSources = filePath(data.file) && (data.repo === undefined || repoId(data.repo)) ? [{ repo: data.repo ?? repo, file: data.file }] : []
      return { slot, item: await this.companion(repo, slot, slot.companions ?? declaredSources, m, readPart) }
    }))
    const missing = companions.filter((c) => !c.item)
    if (!info.about && requests < budget) info.about = describedBy(await cardText(this.ask, repo, m))
    if (blocked([info.about])) throw new Error('This picture model is unavailable.')
    const additions = companions.flatMap(({ item }) => item ?? [])
    const extra = additions.reduce((sum, p) => sum + p.file.bytes, 0)
    const recipe = family
    const ordered = usualFirst(sorted, (f) => f.source, (f) => f.bytes, (f) => this.fits(recipe, f.bytes + extra))
    if (!selected && additions.length) picked = ordered[0] ?? picked
    const parts = [part(primary.id, picked, info.license), ...additions]
    return { ...info, parts, files: ordered.map((f) => ({
      id: fileId(f.source), name: f.source, bytes: f.bytes,
      fits: missing.length ? 'unknown' : this.fits(recipe, f.bytes + extra) ? 'yes' : 'no',
    })), unavailable: missing.length ? `Still needs ${missing.map(({ slot }) => slot.id).join(', ')}.` : !this.fits(family, picked.bytes + extra) ? 'Too big for this computer.' : undefined }
  }
}

/** The model itself, not one of its helpers, a style beside it or a piece of it. */
const mainWeight = (name: string): boolean => !SHARD.test(name) &&
  !/(?:^|[/_.-])(?:vae|ae|tae|loras?|clip|t5|mmproj|encoders?|controlnet|inpaint(?:ing)?|refiner|upscalers?|embeddings?)(?:[/_.-]|$)/i.test(name) &&
  !/(?:^|\/)(?:unet|transformer|safety_checker|text_encoder\w*|image_encoder|prior|decoder|tokenizer\w*)\//i.test(name) &&
  !/(?:^|[/_.-])(?:svdq|mflux|nunchaku)[-_.]/i.test(name)
/** A page's name is written for programs. */
/** Short names of kinds stay in capitals, and a name all in small letters gets its first ones. */
const nice = (name: string): string => name.replace(/[-_]?(?:noVAE|safetensors)\b/gi, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ')
  .map((w) => /^(?:sd|sdxl|xl|lcm|gguf|nsfw|ai|hd|vae)$/i.test(w) ? w.toUpperCase() : /^v\d/i.test(w) || !/^[a-z]/.test(w) ? w : w[0]!.toUpperCase() + w.slice(1)).join(' ') || name
/** The name without who put it there and how it is packed. */
const plain = (repo: string): string => repo.split('/').at(-1)!.toLowerCase().replace(/[-_.]?(?:gguf|comfyui|diffusers|fp\d+(?:-e4m3fn)?|bf16|nf4|int[48]|\dbit|q\d\w*)(?=$|[-_.])/g, '').replace(/[^a-z0-9]+/g, '')
