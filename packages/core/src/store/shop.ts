import { createHash } from 'node:crypto'
import type { GgufFacts, ModelSpec, RemoteFile, ShopModel } from '@app/shared'
import type { Found, Shop } from '../shelf.ts'
import { officialHost } from './downloads.ts'
import { isSafeName } from './files.ts'
import { factsFrom, GgufError, partsOf, quantIn, readHeader, readList, type Header, type Source } from './gguf.ts'
import { canTalk, familyName, forTalking, LICENSES } from './kinds.ts'
import { rank, roleOf, stem } from './library.ts'
import type { Upload } from './good.ts'
import { getJson, getPage, getText, Refused, remoteFile, TooMuch, Unreachable, type Budget, type RemoteOptions } from './remote.ts'

export interface ShopOptions extends RemoteOptions {
  catalog: () => ModelSpec[]
  isInstalled: (id: string) => boolean
  origin: string
  /** Bytes that may be read to judge one model with all its sizes, and the time for it. */
  budget: number
  lookMs: number
}
type Option = Found['options'][number]

const MAX = { results: 30, answer: 16e6, words: 400_000, options: 80, path: 250, /** Far above every real model. */ limits: { header: 48 * 1024 ** 2, tensors: 50_000 }, kept: 20 }
/** A model that was looked at stays known this long: opening its effort board and downloading it ask again. */
const FRESH_MS = 10 * 60_000
/** Looked for around the place where the list of tensors begins in another size of the same model. */
const NEAR = 64 * 1024

const text = (v: unknown, most = 80): string => (typeof v === 'string' ? v.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, most) : '')
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const isRepo = (v: unknown): v is string => typeof v === 'string' && v.length <= 200 && /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9_][\w.-]*$/.test(v) && !v.includes('..')
const shaOf = (t: string): string => createHash('sha256').update(t).digest('hex')

/** The id a download gets: the one of the catalogue when these are its files, else one that no catalogue entry can have. */
export function shopId(repo: string, option: Pick<Option, 'id' | 'files'>, specs: ModelSpec[]): string {
  const sums = (files: RemoteFile[]): string => files.filter((f) => f.role === 'weights').map((f) => f.sha256).sort().join()
  const spec = specs.find((s) => s.source.repo.toLowerCase() === repo.toLowerCase() && sums(s.files) === sums(option.files))
  if (spec) return spec.id
  const readable = option.id.split('/').pop()!.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^[-.]+/, '').slice(0, 40).replace(/[-.]+$/, '')
  return `shop-${readable ? `${readable}-` : ''}${shaOf(`${repo.toLowerCase()}\n${option.id}`).slice(0, 12)}`
}

/** Searches Hugging Face and reads what is known about a model there, without downloading it. */
export function openShop(options: Partial<ShopOptions> & Pick<ShopOptions, 'catalog' | 'isInstalled'>): Shop {
  const o: ShopOptions = { allowed: officialHost, origin: 'https://huggingface.co', timeoutMs: 20_000, budget: 96 * 1024 ** 2, lookMs: 120_000, ...options }
  const looked = new Map<string, { at: number; found: Promise<Found> }>()
  /** By repo and revision: files at one revision never change. */
  const judged = new Map<string, Option[]>()
  const forget = (m: Map<string, unknown>): void => { while (m.size > MAX.kept) m.delete(m.keys().next().value!) }

  function describe(v: unknown): ShopModel | null {
    const m = record(v), card = record(m.cardData)
    if (!isRepo(m.id)) return null
    const [by, name] = m.id.split('/') as [string, string]
    const updated = typeof m.lastModified === 'string' ? Date.parse(m.lastModified) : NaN
    const url = `https://huggingface.co/${m.id}`
    return {
      repo: m.id, by, name: name.replace(/[-_.]?(i1-)?gguf$/i, '').replace(/[-_]+/g, ' ').trim() || name, known: o.catalog().some((s) => s.source.repo.split('/')[0]!.toLowerCase() === by.toLowerCase()),
      downloads: count(m.downloads), likes: count(m.likes), updatedAt: Number.isNaN(updated) ? null : new Date(updated).toISOString(), license: licenseOf(card, list(m.tags), url), gated: m.private === true || m.gated === true || (typeof m.gated === 'string' && m.gated !== 'false' && m.gated !== ''), url,
    }
  }

  /** More than `describe`: what is needed to tell models of the same kind apart. */
  function uploadOf(v: unknown): Upload | null {
    const m = record(v), base = describe(v)
    if (!base) return null
    const g = record(m.gguf), card = record(m.cardData), made = typeof m.createdAt === 'string' ? Date.parse(m.createdAt) : NaN, tags = list(m.tags).slice(0, 200).map((t) => text(t, 120)).filter(Boolean)
    const arch = typeof g.architecture === 'string' && familyName(g.architecture) ? g.architecture : null
    // The tag names the way it was made, the card of the model only the source.
    const from = tags.flatMap((t) => { const x = /^base_model:(quantized|finetune|merge|adapter):(.+)$/.exec(t); return x && isRepo(x[2]) ? [{ relation: x[1]!, base: x[2] }] : [] }), first = from.find((x) => x.relation === 'merge') ?? from[0], named = [card.base_model].flat().find(isRepo)
    return {
      ...base, createdAt: Number.isNaN(made) ? null : new Date(made).toISOString(), base: first?.base ?? named ?? null, relation: first?.relation ?? null, tags, task: text(m.pipeline_tag) || null, arch, total: count(g.total) || null, contextMax: count(g.context_length) || null,
      tools: typeof g.chat_template === 'string' && /\btools\b/.test(g.chat_template), languages: [...new Set([card.language].flat().slice(0, 60).map((x) => text(x, 12).toLowerCase()).filter((x) => /^[a-z]{2,3}$/.test(x)))],
    }
  }
  async function look(repo: string): Promise<Found> {
    const info = record(await getJson(`${o.origin}/api/models/${repo}?blobs=true`, o, MAX.answer))
    const model = describe(info)
    if (!model || typeof info.sha !== 'string' || !/^[0-9a-f]{40}$/.test(info.sha)) throw new Refused('Hugging Face describes this model in a way the app doesn\'t understand.')
    const key = `${model.repo}@${info.sha}`
    let options = judged.get(key)
    if (!options) {
      options = optionsIn(list(info.siblings), (path) => `${o.origin}/${model.repo}/resolve/${info.sha as string}/${path.split('/').map(encodeURIComponent).join('/')}`)
      const nothing = model.gated ? 'The maker only hands this out after signing in at Hugging Face, so the app can\'t download it.' : !forTalking(info.pipeline_tag) ? 'This model is not made for conversations, so the app has no use for it.' : null
      if (nothing) for (const x of options) x.problem = nothing
      // A result with holes from a bad connection is shown, but not remembered.
      else if (await judge(options)) { judged.set(key, options); forget(judged) }
    }
    return { ...model, revision: info.sha, pictures: options.some((x) => x.files.some((f) => f.role === 'vision')), options }
  }

  /**
   * Finds out how each size is built. The head of a file is 1 to 20 MB, nearly all of it the vocabulary, and a repo can have 25 sizes.
   * So one head is read completely. For the other sizes of that model only the list of tensors is fetched, some 0.2 MB: it stands at almost the same place,
   * and it is what differs, because it tells how the experts, the lookup tables and the rest are packed. Scaling by file size would be simpler but wrong,
   * since small sizes keep some parts at a high precision. `readList` proves that the right list was found; if not, that head is read completely too.
   * Returns false when the connection failed on the way.
   */
  async function judge(options: Option[]): Promise<boolean> {
    const budget: Budget = { left: o.budget, signal: AbortSignal.timeout(o.lookMs) }
    let whole = true
    const usable = options.filter((x) => !x.problem).sort((a, b) => a.bytes - b.bytes)
    const weights = (x: Option): RemoteFile[] => x.files.filter((f) => f.role === 'weights')
    const full = (file: RemoteFile): Promise<Header> => readHeader(remoteFile(file, o, budget), MAX.limits)

    const settle = async (x: Option, first: () => Promise<Header>): Promise<Header | null> => {
      try {
        const files = weights(x)
        const headers = [await first(), ...await inTurn(files.slice(1), 4, full)]
        const what = headers[0]!.meta.get('general.type')
        if (what !== undefined && what !== 'model') throw new GgufError('This file is an addition to a model, not a model.')
        const { role, ...facts } = factsFrom(headers)
        if (role !== 'weights') throw new GgufError('This file is only a helper for a model.')
        x.facts = facts satisfies GgufFacts
        x.quant ||= facts.quant ?? ''
        await checkDraft(x, budget)
        return headers[0]!
      } catch (e) {
        if (e instanceof Unreachable) { whole = false; x.problem = budget.signal.aborted ? 'Reading about this model took too long. Try again later.' : e.message }
        else if (e instanceof TooMuch) x.problem = 'There are too many different models in one place, so this one was not looked at.'
        else if (e instanceof GgufError || e instanceof Refused) x.problem = e.message
        else throw e
        return null
      }
    }

    // Sizes of the same model share their name. Anything else in the repo has a vocabulary of its own.
    const models = Map.groupBy(usable, (x) => modelOf(weights(x)[0]!.name))
    let reached = false
    for (const sizes of models.values()) {
      let known: Header | null = null
      while (!known && sizes.length) {
        const x = sizes.shift()!
        known = await settle(x, () => full(weights(x)[0]!))
        // The first file can't be reached at all: that is no news about the model, so say it once and plainly.
        if (!known && !whole && !reached) throw new Unreachable(x.problem)
        reached = true
      }
      if (known) await inTurn(sizes, 6, (x) => settle(x, async () => await similar(weights(x)[0]!, known, budget) ?? await full(weights(x)[0]!)))
    }
    return whole
  }

  /** The head of another size of a known model, from its list of tensors alone. null when that isn't certain. */
  async function similar(file: RemoteFile, known: Header, budget: Budget): Promise<Header | null> {
    const first = known.tensors[0]
    if (!first) return null
    const [start, end] = known.listAt
    const from = Math.max(0, start - NEAR), until = Math.min(file.bytes, end + NEAR)
    if (until - from < 24) return null
    const source = remoteFile(file, o, budget, 0)
    const [head, around] = await Promise.all([source.read(0, 24), source.read(from, until - from)])
    if (head.length < 24 || head.toString('latin1', 0, 4) !== 'GGUF') return null
    const tensors = head.readBigUInt64LE(8)
    const mark = Buffer.alloc(12 + Buffer.byteLength(first.name))
    mark.writeBigUInt64LE(BigInt(mark.length - 12)); mark.write(first.name, 8); mark.writeUInt32LE(first.dims.length, mark.length - 4)
    const at = around.indexOf(mark)
    if (at < 0 || tensors > MAX.limits.tensors) return null
    const inside: Source = { name: file.name, size: file.bytes, chunk: 1, read: async (offset, length) => around.subarray(offset - from, offset - from + length) }
    const found = await readList(inside, from + at, Number(tensors), known.meta, MAX.limits)
    // The same tensors with the same shapes: then everything else in the description is the same as well.
    const shapes = new Map(known.tensors.map((t) => [t.name, t.dims.join()]))
    if (!found || found.some((t) => shapes.get(t.name) !== t.dims.join()) || (partsOf(file.name).length === 1 && partsOf(known.name).length === 1 && found.length !== shapes.size)) return null
    const meta = new Map(known.meta)
    // These two are written anew for each size.
    for (const own of ['general.file_type', 'general.name']) meta.delete(own)
    return { name: file.name, size: file.bytes, meta, tensors: found, listAt: [from + at, end] }
  }

  /** The engine starts one kind of separate draft file. Another kind would keep the model from starting, so it is left out. */
  async function checkDraft(x: Option, budget: Budget): Promise<void> {
    const draft = x.files.find((f) => f.role === 'draft')
    if (!draft) return
    const head = await remoteFile(draft, o, budget, 0).read(0, Math.min(4_096, draft.bytes))
    const key = Buffer.from('general.architecture\u0008\0\0\0', 'latin1')
    const at = head.indexOf(key) + key.length
    const length = at >= key.length && at + 8 <= head.length ? Number(head.readBigUInt64LE(at)) : 0
    const arch = length > 0 && length <= 64 ? head.toString('latin1', at + 8, at + 8 + length) : ''
    if (arch === `${x.facts?.arch}-assistant`) return
    x.files = x.files.filter((f) => f !== draft)
    x.bytes -= draft.bytes
  }

  return {
    async list({ text: wanted, sort, limit = 60, next, work, size, names }) {
      const words = wantedWords(wanted), fields = ['downloads', 'likes', 'lastModified', 'createdAt', 'private', 'gated', 'tags', 'cardData', 'pipeline_tag', 'gguf', ...(names ? ['siblings'] : [])]
      const q = new URLSearchParams([['filter', 'gguf'], ['sort', sort], ['direction', '-1'], ['limit', String(Math.min(100, limit))], ...fields.map((x) => ['expand[]', x] as [string, string]), ...(words ? [['search', words] as [string, string]] : []), ...(work === 'pictures' ? [['pipeline_tag', 'image-text-to-text'] as [string, string]] : []), ...(size ? [['num_parameters', `min:0,max:${size}B`] as [string, string]] : []), ...(next ? [['cursor', next] as [string, string]] : [])])
      const { data, next: after, notice } = await getPage(`${o.origin}/api/models?${q}`, o, MAX.answer)
      if (!Array.isArray(data)) throw new Unreachable('Hugging Face gave an answer the app can\'t read. Try again later.')
      return { uploads: data.filter((m) => forTalking(record(m).pipeline_tag)).flatMap((m) => { const u = uploadOf(m); return u ? [{ ...u, ...(names ? { files: list(record(m).siblings).flatMap((x) => { const n = record(x).rfilename; return typeof n === 'string' && /\.gguf$/i.test(n) ? [n.slice(0, MAX.path)] : [] }) } : {}) }] : [] }), next: after, notice }
    },
    async about(repo) {
      if (!isRepo(repo)) throw new Error('This is not the name of a model on Hugging Face.')
      const info = record(await getJson(`${o.origin}/api/models/${repo}?blobs=true`, o, MAX.answer)), upload = uploadOf(info)
      if (!upload || typeof info.sha !== 'string' || !/^[0-9a-f]{40}$/.test(info.sha)) throw new Refused('Hugging Face describes this model in a way the app doesn\'t understand.')
      return { upload, revision: info.sha, sums: Object.fromEntries(list(info.siblings).flatMap((x): [string, string][] => { const f = record(x), sum = record(f.lfs).sha256; return typeof f.rfilename === 'string' && typeof sum === 'string' ? [[f.rfilename.split('/').pop()!, sum.toLowerCase()]] : [] })) }
    },
    async words(repo, revision) { return isRepo(repo) && /^[0-9a-f]{40}$/.test(revision) ? plainWords(await getText(`${o.origin}/${repo}/raw/${revision}/README.md`, o, MAX.words) ?? '') : '' },
    async search(wanted, sort) {
      const words = wantedWords(wanted)
      const q = new URLSearchParams([['filter', 'gguf'], ['sort', sort === 'new' ? 'lastModified' : 'downloads'], ['direction', '-1'], ['limit', '50'], ...['downloads', 'likes', 'lastModified', 'gated', 'tags', 'cardData', 'pipeline_tag'].map((x) => ['expand[]', x] as [string, string]), ...(words ? [['search', words] as [string, string]] : [])])
      const { data: found, notice } = await getPage(`${o.origin}/api/models?${q}`, o, MAX.answer)
      if (notice) throw new Unreachable(notice)
      if (!Array.isArray(found)) throw new Unreachable('Hugging Face gave an answer the app can\'t read. Try again later.')
      return found.filter((m) => forTalking(record(m).pipeline_tag)).map(describe).filter((m) => m !== null).slice(0, MAX.results)
    },
    async look(repo, compatibility = (arch) => canTalk(arch)) {
      if (!isRepo(repo)) throw new Error('This is not the name of a model on Hugging Face.')
      const key = repo.toLowerCase()
      let entry = looked.get(key)
      if (!entry || Date.now() - entry.at > FRESH_MS) {
        entry = { at: Date.now(), found: look(repo) }
        const mine = entry
        looked.delete(key)
        looked.set(key, mine)
        forget(looked)
        const drop = (): void => { if (looked.get(key) === mine) looked.delete(key) }
        // Only a complete result is worth keeping.
        mine.found.then((f) => { if (!judged.has(`${f.repo}@${f.revision}`)) drop() }, drop)
      }
      const found = await entry.found
      const specs = o.catalog()
      return { ...found, options: found.options.map((x) => {
        const downloadId = shopId(found.repo, x, specs), status = x.facts && compatibility(x.facts.arch, { downloadId, files: x.files })
        const problem = x.problem ?? (status?.state === 'no' ? 'The engine of this app can\'t talk with this kind of model.' : undefined)
        return { ...x, files: x.files.map((f) => ({ ...f })), installed: o.isInstalled(downloadId), downloadId,
          ...(status ? { compatibility: status } : {}), ...(problem ? { problem } : {}) }
      }) }
    },
  }
}

/** An address copied from the browser works too. */
const wantedWords = (wanted: string): string => text(wanted, 200).replace(/^https?:\/\/(www\.)?huggingface\.co\/([^/\s?#]+\/[^/\s?#]+).*$/i, '$2')
/** The page of the maker as text: no HTML, no pictures, no addresses. Somebody unknown wrote it, so it is only ever shown. */
export function plainWords(page: string): string {
  return page.replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/<!--[\s\S]*?(-->|$)/g, '').replace(/<(script|style|svg|table)\b[\s\S]*?(<\/\1\s*>|$)/gi, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/https?:\/\/\S+/g, '').replace(/^#{1,6}\s+/gm, '').replace(/[*_`]{1,3}/g, '').replace(/^\s*\|.*$/gm, '').replace(/(?![\n\t])[\p{Cc}\p{Cf}\p{Co}]/gu, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 12_000)
}
/** The name of a model without its precision, wherever that stands. */
const modelOf = (name: string): string => stem(name).replace((quantIn(name.replace(PART_OF, '')) ?? '').toLowerCase(), '')
const PART_OF = /-\d{5}-of-\d{5}(?=\.gguf$)/i

/** Runs a few at a time, and keeps the order. */
async function inTurn<A, B>(all: A[], width: number, run: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = []
  let next = 0
  await Promise.all(Array.from({ length: Math.min(width, all.length) }, async () => { while (next < all.length) { const i = next++; out[i] = await run(all[i]!) } }))
  return out
}

/** Puts the files of a repo together: every size with all its parts, and the helpers that belong to it. */
function optionsIn(siblings: unknown[], address: (path: string) => string): Option[] {
  const files = siblings.flatMap((s): (RemoteFile & { path: string })[] => {
    const f = record(s), lfs = record(f.lfs)
    const path = f.rfilename
    // Statistics for making other files, and models that are only the draft half of a pair.
    if (typeof path !== 'string' || path.length > MAX.path || !/\.gguf$/i.test(path) || /imatrix|(^|[-_/.])(dflash|eagle3?|medusa|draft|vocab|lora)([-_/.])/i.test(path)) return []
    const name = path.split('/').pop()!
    return [{ path, name, url: address(path), bytes: count(f.size), sha256: typeof lfs.sha256 === 'string' ? lfs.sha256.toLowerCase() : '', role: roleOf(name) }]
  })
  const byPath = new Map(files.map((f) => [f.path, f]))
  const wrong = (f: RemoteFile): string | undefined => (!isSafeName(f.name) ? 'A file has a name that is not safe on every computer, so the app leaves it alone.'
    : !Number.isSafeInteger(f.bytes) || f.bytes <= 0 || !/^[0-9a-f]{64}$/.test(f.sha256) ? 'There is no checksum for this file, so the app could not tell whether it arrived unchanged.' : undefined)
  const weights = files.filter((f) => f.role === 'weights')
  const helpers = files.filter((f) => f.role !== 'weights' && !wrong(f) && partsOf(f.name).length === 1)
  const models = new Set(weights.map((f) => modelOf(f.name))).size

  const groups = new Map<string, Option>()
  for (const f of weights) {
    const paths = partsOf(f.path)
    const id = paths.length > 1 ? paths[0]!.replace(/-\d{5}-of-\d{5}\.gguf$/i, '') : f.path.slice(0, -5)
    if (groups.has(id) || groups.size >= MAX.options) continue
    const parts = paths.flatMap((p) => byPath.get(p) ?? [])
    const missing = parts.length < paths.length
    const chosen = [...parts]
    for (const role of ['vision', 'draft'] as const) {
      const fits = helpers.filter((h) => h.role === role && !parts.some((p) => p.name.toLowerCase() === h.name.toLowerCase()) && (models === 1 || modelOf(h.name) === modelOf(f.name)))
      const helper = fits.sort((a, b) => rank(quantIn(a.name)) - rank(quantIn(b.name)) || a.path.localeCompare(b.path))[0]
      if (helper) chosen.push(helper)
    }
    const problem = missing ? 'Some parts of this size are missing at the source.' : parts.map(wrong).find((w) => w)
    groups.set(id, {
      id, quant: quantIn(f.name.replace(PART_OF, '')) ?? '', bytes: chosen.reduce((n, x) => n + x.bytes, 0), files: chosen.map(({ path: _, ...rest }) => rest), facts: null, installed: false, downloadId: '', ...(problem ? { problem } : {}),
    })
  }
  return [...groups.values()].sort((a, b) => a.bytes - b.bytes)
}

function licenseOf(card: Record<string, unknown>, tags: unknown[], repo: string): ShopModel['license'] {
  const tag = tags.find((t): t is string => typeof t === 'string' && t.startsWith('license:'))
  const ids = [...new Set([...[card.license].flat().slice(0, 4), tag?.slice(8)].map((x) => text(x).toLowerCase()).filter(Boolean))], id = ids[0]
  if (!id) return null
  // Two names that don't agree, or an open one with a name of its own beside it: nobody can say which one counts, so none is taken for true.
  const own = id === 'other' ? '' : text(card.license_name, 60), bare = (s: string): string => s.toLowerCase().replace(/licen[sc]e|version|[^a-z0-9]/g, '')
  if (ids.length > 1 || (own && ![id, Object.hasOwn(LICENSES, id) ? LICENSES[id]![0] : id].some((x) => bare(x) === bare(own)))) return { name: [...ids, ...(own ? [own] : [])].join(' and ').slice(0, 120), url: repo, commercialUse: null }
  const known = Object.hasOwn(LICENSES, id) ? LICENSES[id] : undefined
  if (known) return { name: known[0], url: known[1], commercialUse: known[2] }
  const link = text(card.license_link, 300)
  // Only pages of Hugging Face are linked. An address someone typed into a model card could lead anywhere.
  const url = /^https:\/\/huggingface\.co\/[\w./-]+$/.test(link) ? link : /^[\w-][\w.-]*$/.test(link) && !link.includes('..') ? `${repo}/blob/main/${link}` : repo
  return { name: (id === 'other' && text(card.license_name, 60)) || id, url, commercialUse: /(^|-)nc(-|$)|non-?commercial|research-only/.test(`${id} ${text(card.license_name)}`.toLowerCase()) ? false : null }
}
