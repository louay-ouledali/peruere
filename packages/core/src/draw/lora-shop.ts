import { createHash } from 'node:crypto'
import type { LoraOffer, LoraSort } from '@app/shared'
import type { DownloadFile } from '../store/downloads.ts'
import { cardText, describedBy, detailUrl, fileId, filesOf, HUB, HubPages, isGated, lineage, namedLicense, offeredFiles, picturesOf, preview, queryOf, type Asks } from './hub.ts'
import { object, RECIPES, repoId, strings, words, type Recipe } from './recipes.ts'
import { shopWeights } from './weights.ts'
import { Refused } from '../store/remote.ts'

export type { Asks } from './hub.ts'
export const LARGEST = 1.5e9
const LICENSES: Record<string, string> = { 'apache-2.0': 'Apache 2.0', mit: 'MIT', 'cc0-1.0': 'CC0', 'cc-by-4.0': 'CC BY 4.0', openrail: 'OpenRAIL', 'openrail++': 'OpenRAIL++ M', 'creativeml-openrail-m': 'CreativeML OpenRAIL M', 'bigscience-openrail-m': 'BigScience OpenRAIL M' }
/** Not for adults only, and nobody's face or name without asking them. */
export const NOT_HERE = /nsfw|not-for-all|porn|hentai|nud(e|ity)|naked|erotic|\bxxx|\bsex|lewd|fetish|undress|topless|lingerie|\badult|celebrit|deepfake|real[-_ ]?person|actress|\bactor\b|influencer|boob|breast|cleavage|busty|seducti|temptation|cheerleader|uncensored|lustify|big ?asp/i
export const blocked = (items: string[]): boolean => items.some((t) => NOT_HERE.test(t))
export const spaced = (s: string): string => s.replace(/[-_.]/g, ' ')
const listedFiles = (m: Record<string, unknown>): string[] => Array.isArray(m.siblings) ? m.siblings.map(object).flatMap((f) => typeof f.rfilename === 'string' ? [f.rfilename] : []) : []
/** What some write where a word would stand that wakes the style. */
const EMPTY = /^(?:none|null|n\/?a|undefined|nan|-+)$/i
const said = (v: unknown): string => { const w = words(v, 200); return EMPTY.test(w) ? '' : w }
/** The name of a whole model with its number. Some are marked as a style by mistake. A search still finds them. */
const WHOLE_MODEL = /(?:sdxl|xl|illustrious)[-_ ]?v?\d{2,}$/i
export const licenseLabel = (name: string): string => Object.hasOwn(LICENSES, name.toLowerCase()) ? LICENSES[name.toLowerCase()]! : name
function terms(name: string): NonNullable<LoraOffer['terms']> {
  if (/(?:^|[\s-])nc(?:-|$)|non[ -]?commercial|research[ -]?only|personal[ -]?use/i.test(name)) return 'not for earning money'
  return /^(apache-2\.0|mit|cc0-1\.0|bsd-[23]-clause|isc|unlicense|wtfpl|0bsd)$/i.test(name) ? 'free' : 'with rules'
}
export function vet(value: unknown) {
  const m = object(value), card = object(m.cardData), tags = strings(m.tags), files = listedFiles(m), prompt = said(card.instance_prompt)
  // Heaps of files and tools for training are no styles.
  if (!repoId(m.id) || m.disabled === true || /scraped|backup|training[-_ ]?adapter|upscal|esrgan|remacri|ultrasharp|\/\d+x[-_]|loras?[-_ ]collection|(?:^|[/_-])test(?:ing)?(?:[_-]|$)/i.test(m.id) || blocked([spaced(m.id), ...tags, prompt, words(card.description, 1000), words(card.model_description, 1000), ...strings(card.trigger_words), ...files.map(spaced)])) return null
  const gated = isGated(m)
  if (files.length && !files.some(isWeight)) return null
  return { id: m.id, author: words(m.author, 60) || m.id.split('/')[0]!, downloads: typeof m.downloads === 'number' && Number.isFinite(m.downloads) ? m.downloads : 0,
    license: namedLicense(card, tags), prompt, gated,
    about: words(card.description, 240) || words(card.model_description, 240) }
}
export const nameOf = (id: string): string => { const n = id.split('/')[1]!.replace(/[-_.]+/g, ' ').replace(/\b(sd ?xl|sd ?1 ?5|sdxl ?1 ?0|xl|lora|v?1 ?0)\b/gi, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim(); return n ? n[0]!.toUpperCase() + n.slice(1, 60) : id.split('/')[1]! }

const isWeight = (name: string): boolean => /\.(safetensors|gguf)$/i.test(name)
export const NOT_A_LORA = 'This is not a LoRA.', WHOLE = 'This is a whole model, not a LoRA.'
/**
 * People put whole models and other things among the LoRAs. The list can't know it from a name, so what a row says decides the order:
 * 2 it is surely a style that adds to a model, 1 it may be, 0 it looks like something else.
 */
function sureness(row: Record<string, unknown>): number {
  const tags = strings(row.tags), files = listedFiles(row), sizes = offeredFiles(row, isWeight).map((f) => f.bytes).filter(Boolean)
  if (files.some((f) => f === 'model_index.json' || /^(unet|transformer|vae|text_encoder\w*)\//.test(f)) || tags.some((t) => /upscal|super[-_ ]?resolution/i.test(t)) || (sizes.length && sizes.every((b) => b > LARGEST))) return 0
  return tags.some((t) => /^(diffusers:lora|template:(sd|diffusion)-lora)$/.test(t)) || files.some((f) => isWeight(f) && /lora|lokr|loha/i.test(f)) || (sizes.length && sizes.every((b) => b < LARGEST / 3)) ? 2 : 1
}
type Vetted = NonNullable<ReturnType<typeof vet>>
interface Entry { raw: Vetted; recipe: Recipe; offer: LoraOffer }

function summarize(raw: Vetted, recipe: Recipe, row: Record<string, unknown>, fits: LoraOffer['fits']): LoraOffer {
  const card = object(row.cardData), wake = [...strings(card.trigger_words), ...raw.prompt.split(',')].map((s) => words(s, 60)).filter((w) => w && !EMPTY.test(w))
  const files = offeredFiles(row, isWeight), page = `${HUB}/${raw.id}`
  return {
    id: raw.id, repo: raw.id, name: nameOf(raw.id), by: raw.author, kind: recipe.id, downloads: raw.downloads,
    license: { name: raw.license ? licenseLabel(raw.license) : 'Licence not listed', url: page },
    terms: raw.license ? terms(raw.license) : undefined, picture: !raw.gated, gated: raw.gated,
    about: raw.about || undefined, words: [...new Set(wake)].slice(0, 5), fits, files,
    bytes: files.length === 1 ? files[0]!.bytes : 0,
  }
}

export class LoraShop {
  #pages: HubPages
  #offers = new Map<string, Entry>()
  private readonly ask: Asks
  constructor(ask: Asks) { this.ask = ask; this.#pages = new HubPages(ask) }

  async find(kind: string, text: string, recipes = RECIPES): Promise<LoraOffer[]> {
    const recipe = recipes.find((r) => r.id === kind)
    if (!recipe) return []
    const page = await this.page(recipe, [], text)
    if (page.notice) throw new Error(page.notice)
    return page.offers.filter((o) => !o.gated && o.fits !== 'no' && Object.values(LICENSES).includes(o.license.name))
  }

  async page(recipe: Recipe, exact: string[], text: string, sort: LoraSort = 'downloads', next?: string) {
    const search = words(text, 100)
    if (!recipe.lora || NOT_HERE.test(search)) return { offers: [], next: null, unlicensed: 0 }
    const bases = [...new Map([...exact, ...recipe.bases, ...recipe.sisters ?? []].map((b) => [b.toLowerCase(), b])).values()]
    const score = (r: Record<string, unknown>): number => sort === 'createdAt'
      ? (typeof r.createdAt === 'string' ? Date.parse(r.createdAt) || 0 : 0)
      : (typeof r[sort] === 'number' && Number.isFinite(r[sort]) ? Number(r[sort]) : 0)
    const page = await this.#pages.page(JSON.stringify([recipe.id, bases, search, sort]), bases.map((b) => queryOf(['lora', `base_model:adapter:${b}`], search, sort)), next, score)
    let unlicensed = 0
    const compatible = new Set(bases.map((b) => b.toLowerCase()))
    const names = new Set<string>()
    const offers = [...page.rows].sort((a, b) => sureness(b) - sureness(a)).flatMap((row) => {
      const raw = vet(row)
      if (!raw || (!search && (!sureness(row) || WHOLE_MODEL.test(raw.id)))) return []
      if (!raw.license) unlicensed++
      const parents = lineage(object(row.cardData), strings(row.tags))
      const fits = parents.some((b) => compatible.has(b.toLowerCase())) ? 'yes'
        : RECIPES.some((r) => r.id !== recipe.id && [...r.bases, ...r.sisters ?? []].some((b) => parents.some((parent) => parent.toLowerCase() === b.toLowerCase()))) ? 'no' : 'unknown'
      const offer = summarize(raw, recipe, row, fits)
      // Copies of one style stand once, and the first is the one most people use.
      if (names.has(offer.name.toLowerCase())) return []
      names.add(offer.name.toLowerCase())
      if (this.#offers.size >= 2_000) this.#offers.delete(this.#offers.keys().next().value!)
      this.#offers.set(raw.id, { raw, recipe, offer })
      return [offer]
    })
    return { offers, next: page.next, unlicensed, notice: page.notice }
  }

  async restore(id: string, recipe: Recipe, modelRepo?: string): Promise<void> {
    if (this.#offers.get(id)?.recipe.id === recipe.id) return
    if (!repoId(id)) throw new Error('This LoRA is unavailable.')
    const row: Record<string, unknown> = { ...object(await this.ask.json(detailUrl(id))), id }
    const raw = vet(row)
    if (!raw) throw new Error('This LoRA is unavailable.')
    const parents = lineage(object(row.cardData), strings(row.tags))
    const bases = [...recipe.bases, ...recipe.sisters ?? [], ...(modelRepo ? [modelRepo] : [])]
    const fits = parents.some((parent) => bases.some((base) => base.toLowerCase() === parent.toLowerCase())) ? 'yes' : 'unknown'
    this.#offers.set(id, { raw, recipe, offer: summarize(raw, recipe, row, fits) })
  }

  async open(id: string, selected?: string): Promise<{ offer: LoraOffer; file: DownloadFile | null }> {
    const entry = this.#offers.get(id)
    if (!entry) throw new Error('Look for it again first.')
    const { raw, recipe } = entry
    const m = raw.gated ? {} : object(await this.ask.json(detailUrl(id)))
    const card = object(m.cardData), tags = strings(m.tags)
    const gated = raw.gated || isGated(m)
    const weights = filesOf(id, m).filter((f) => isWeight(f.source) && f.bytes >= 1_000)
    const choices = weights.filter((f) => f.sha256 && f.bytes <= LARGEST)
    const publisher = { ...raw, gated, license: namedLicense(card, tags) || raw.license,
      prompt: said(card.instance_prompt) || raw.prompt,
      about: words(card.description, 240) || words(card.model_description, 240) || raw.about }
    if (m.disabled === true || blocked([...tags, publisher.prompt, publisher.about, ...strings(card.trigger_words), ...listedFiles(m).map(spaced)])) throw new Error('This LoRA is unavailable.')
    const picked = selected ? choices.find((f) => fileId(f.source) === selected) : choices.length === 1 ? choices[0] : undefined
    if (selected && !picked) throw new Error('This file is unavailable.')
    const about = publisher.about || (!gated ? describedBy(await cardText(this.ask, id, m)) : '')
    if (blocked([about])) throw new Error('This LoRA is unavailable.')
    const pictures = gated ? [] : picturesOf(filesOf(id, m))
    const offer = { ...summarize({ ...publisher, about }, recipe, m, entry.offer.fits), pictures, picture: pictures.length > 0 }
    if (!offer.words.length) offer.words = entry.offer.words
    const file = !gated && picked && publisher.license ? {
      name: picked.source.toLowerCase().endsWith('.gguf') ? 'lora.gguf' : 'lora.safetensors',
      url: picked.url, bytes: picked.bytes, sha256: picked.sha256!,
    } : null
    // Too large for any LoRA.
    if (!gated && weights.length && weights.every((f) => f.bytes > LARGEST)) offer.problem = WHOLE
    if (picked) { offer.fileName = picked.source; offer.bytes = picked.bytes }
    if (file && this.ask.range) {
      const read = this.ask.range
      let w
      try { w = await shopWeights({ name: file.name, size: file.bytes }, (offset, length) => read(file, offset, length), [...RECIPES.filter((r) => r.id !== recipe.id), recipe]) }
      catch (e) {
        if (e instanceof Refused) throw e
        if (e instanceof Error && (e.message.startsWith('This file') || e.message.startsWith('This is not') || e.message.startsWith('The .safetensors'))) offer.fits = 'no'
        else throw e
      }
      if (w) {
        if (blocked(w.words)) throw new Error('This LoRA is unavailable.')
        offer.fits = w.is !== 'lora' || (w.kind && w.kind !== recipe.id) ? 'no' : w.kind ? 'yes' : 'unknown'
        if (!offer.words.length) offer.words = w.words
        // Weights of a family that draws are a model. Anything else that is no LoRA, such as a program that enlarges pictures, is neither.
        if (w.is !== 'lora') offer.problem = w.kind ? WHOLE : NOT_A_LORA
      }
    }
    offer.files = choices.map((f) => ({ id: fileId(f.source), name: f.source, bytes: f.bytes, fits: f === picked ? offer.fits : 'unknown' }))
    return { offer, file }
  }

  look(id: string): Promise<string | null> {
    return preview(this.ask, async () => {
      const entry = this.#offers.get(id)
      if (!entry || entry.raw.gated) return
      const model = object(await this.ask.json(detailUrl(id)))
      if (isGated(model) || !vet({ ...model, id })) return
      return picturesOf(filesOf(id, model))[0]
    })
  }
}
