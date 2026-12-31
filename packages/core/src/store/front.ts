import path from 'node:path'
import type { Hardware, InstalledModel, ModelCompatibility, ModelSpec, ShopCard, ShopDetails, ShopFilters, ShopFound, ShopFront, ShopNewer, ShopNumbers, ShopPage, ShopRow, Suggestion } from '@app/shared'
import type { Shop } from '../shelf.ts'
import { readState, writeState } from './files.ts'
import { bareName, belongs, cardsOf, chatListing, freedomOf, goodAt, keyOf, type Upload } from './good.ts'
import { hopeless, numbersOf, roughly, runsWell } from './numbers.ts'
import { modelUse } from './use-here.ts'

export interface FrontOptions {
  /** Where the last list is kept. */
  file: string
  shop: Shop
  catalog: () => ModelSpec[]
  models: () => InstalledModel[]
  hardware: () => Promise<Hardware>
  suggest: (hw: Hardware) => Suggestion[]
  /** How every size of a place would run here. */
  look: (repo: string) => Promise<ShopDetails>
  compatibility?: (arches: string[]) => Promise<(arch: string) => ModelCompatibility>
  /** What was measured here with a model. */
  tested: (specId: string) => ShopPage['tested']
  /** Bytes a second, from the downloads so far. */
  line: () => number | null
  onChange: (f: ShopFront) => void
  now?: () => number
}
interface Kept { at: number | null; cards: ShopCard[]; rows: { id: ShopRow['id']; keys: string[] }[]; newer: ShopNewer[]; /** From looking at a model, for the state it had then. */ exact: Record<string, { at: string | null; numbers: ShopNumbers }> }

const ROUND = 15 * 60_000, SOON = 60_000, DAY = 86_400_000, MOST = { row: 8, cards: 200, exact: 100, mine: 6, pages: 2, few: 12, looks: 2 }
/** The first page is seen by everybody, also by children. A search still finds them. */
const ADULT = /not-for-all-audiences|nsfw|erotic|explicit|\bporn|hentai|\blewd|\bsmut|craving|\bsex/i
const TITLES: Record<ShopRow['id'], string> = { fits: 'Right for this computer', new: 'New', used: 'Much used now' }
const many = new Intl.NumberFormat('en', { notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 1 })

/** Puts new cards into a row without moving the ones that stay: who is new takes the place of who is gone. */
export function exchange(before: readonly string[], now: readonly string[]): string[] {
  const stays = new Set(now), fresh = now.filter((k) => !before.includes(k)), out = before.flatMap((k) => (stays.has(k) ? [k] : fresh.length ? [fresh.shift()!] : []))
  return [...out, ...fresh]
}

interface Line { family: string; version: number[]; size: number | null; kind: string }
const SAYS_LITTLE = /^(it|instruct|chat|preview|base|hf|a\d+(\.\d+)?b|v?\d{4,8}|exp|release|latest)$/
/** The line of names a model belongs to: Qwen3.8-27B is version 3.8 of Qwen with 27 billion numbers. */
export function lineOf(name: string): Line | null {
  const words = bareName(name.trim().replace(/\s+/g, '-')).toLowerCase().split(/[-_]+/).filter(Boolean), first = /^([a-z]+)(\d+(?:\.\d+)*)?$/.exec(words[0] ?? '')
  if (!first) return null
  let version = first[2] ?? null, size: number | null = null
  const kind: string[] = []
  for (const w of words.slice(1)) {
    const b = /^e?(\d+(?:\.\d+)?)b$/.exec(w), v = /^v?(\d{1,2}(?:\.\d+)*)$/.exec(w)
    if (b) size ??= Number(b[1]); else if (v && version === null) version = v[1]!; else if (!SAYS_LITTLE.test(w)) kind.push(w)
  }
  return version === null ? null : { family: first[1]!, version: version.split('.').map(Number), size, kind: kind.sort().join(' ') }
}
export function isNewer(mine: Line, other: Line): boolean {
  if (mine.family !== other.family || mine.kind !== other.kind || (mine.size && other.size && (other.size < mine.size * 0.5 || other.size > mine.size * 1.6))) return false
  for (let i = 0; i < Math.max(mine.version.length, other.version.length); i++) { const d = (other.version[i] ?? 0) - (mine.version[i] ?? 0); if (d) return d > 0 }
  return false
}

/** The first page of the store, the search with filters, and the page of one model. Nothing is asked before somebody opens it. */
export class Front {
  #o: FrontOptions
  #kept: Kept
  #looking: Promise<void> | null = null
  /** When the last look began, also one that failed. */
  #tried = 0
  #problem: string | null = null
  constructor(o: FrontOptions) {
    this.#o = o
    const k = readState(o.file) as Partial<Kept> | null
    const cards = Array.isArray(k?.cards) ? k.cards.filter((c) => c && typeof c.key === 'string' && typeof c.repo === 'string') : []
    this.#kept = { at: typeof k?.at === 'number' ? k.at : null, cards, rows: Array.isArray(k?.rows) ? k.rows.filter((r) => r && Object.hasOwn(TITLES, r.id) && Array.isArray(r.keys)) : [], newer: Array.isArray(k?.newer) ? k.newer.filter((n) => n?.card && typeof n.modelId === 'string') : [], exact: k?.exact && typeof k.exact === 'object' ? k.exact : {} }
  }
  #now(): number { return this.#o.now?.() ?? Date.now() }

  /** What is known, at once. The look at Hugging Face goes on behind it and tells the window when it is done. */
  async open(again = false): Promise<ShopFront> {
    const now = this.#now(), rest = again ? SOON : ROUND
    if (!this.#looking && now - Math.max(this.#tried, this.#kept.at ?? 0) >= rest) {
      this.#tried = now
      this.#looking = this.#round().then(() => { this.#problem = null }, (e: unknown) => { this.#problem = e instanceof Error ? e.message : String(e) }).finally(async () => { this.#looking = null; this.#o.onChange(await this.#shown()) })
      this.#looking.catch((e: unknown) => console.error('store:', e))
    }
    return this.#shown()
  }
  /** For the line below the message box: what is known, after a new look when the last one is a day old. */
  async daily(): Promise<ShopFront> {
    if (this.#looking || this.#now() - Math.max(this.#tried, this.#kept.at ?? 0) >= DAY) { await this.open(); await this.settled() }
    return this.#shown()
  }
  /** For tests, and before the app ends. */
  async settled(): Promise<void> { await this.#looking }

  async #shown(): Promise<ShopFront> {
    const hw = await this.#o.hardware(), { at, cards, rows, newer } = this.#kept, known = new Map(cards.map((c) => [c.key, c]))
    // How often it was fetched and since when it is out is only known from Hugging Face.
    const own = this.#fromOwnList(hw).map((c) => { const there = known.get(c.key); return there ? { ...c, downloads: there.downloads, likes: there.likes, createdAt: there.createdAt, updatedAt: there.updatedAt, places: there.places, languages: there.languages, arch: there.arch } : c }), all = new Map([...cards, ...own].map((c) => [c.key, c]))
    const of = (id: ShopRow['id']): string[] => rows.find((r) => r.id === id)?.keys ?? []
    // The app's own list is there without any connection.
    const fits = [...own.map((c) => c.key), ...of('fits').filter((k) => !own.some((c) => c.key === k))].slice(0, MOST.row)
    const show = (id: ShopRow['id'], keys: string[]): ShopRow => ({ id, title: TITLES[id], cards: keys.flatMap((k) => { const c = all.get(k); return c ? [{ ...this.#here(c, hw), why: this.#why(id, c) }] : [] }) })
    return { at: at === null ? null : new Date(at).toISOString(), rows: [show('fits', fits), show('new', of('new')), show('used', of('used'))].filter((r) => r.cards.length), newer: newer.filter((n) => this.#o.models().some((m) => m.id === n.modelId)).map((n) => ({ ...n, card: this.#here(n.card, hw) })), looking: !!this.#looking, ...(this.#problem ? { problem: `${this.#problem}${cards.length ? ' Here is the list from the last time.' : ''}` } : {}) }
  }
  #why(id: ShopRow['id'], c: ShopCard): string {
    if (id === 'used') return `Fetched ${many.format(c.downloads)} times in a month`
    if (id === 'new' && c.createdAt) { const days = Math.max(0, Math.floor((this.#now() - Date.parse(c.createdAt)) / DAY)); return days < 1 ? 'Out since today' : days === 1 ? 'Out since yesterday' : `Out for ${days} days` }
    return c.why ?? 'Fits on your graphics card'
  }
  /** What the app proposes from its own list, with exact numbers. */
  #fromOwnList(hw: Hardware): ShopCard[] {
    const specs = this.#o.catalog()
    return this.#o.suggest(hw).flatMap((s) => { const spec = specs.find((m) => m.id === s.specId); return spec ? [{ ...cardOfSpec(spec), numbers: numbersOf(spec.files.reduce((n, f) => n + f.bytes, 0), s.fit, this.#o.line()), why: s.why }] : [] })
  }
  /** The same card with what is true on this computer now. */
  #here(c: ShopCard, hw: Hardware): ShopCard {
    const models = this.#o.models(), specs = this.#o.catalog(), exact = this.#kept.exact[c.repo], line = this.#o.line()
    const numbers = c.numbers ?? (exact && exact.at === c.updatedAt ? { ...exact.numbers, downloadS: line ? Math.max(1, Math.round(exact.numbers.bytes / line)) : null } : roughly(c, hw, line))
    return { ...c, numbers, useHere: modelUse(numbers?.runs === 'unknown' ? undefined : numbers?.runs),
      installed: models.some((m) => { const spec = specs.find((s) => s.id === m.specId); return (m.source ? keyOf(m.source.repo) === c.key : keyOf(m.name) === c.key) || (!!spec && keyOf(spec.source.repo) === c.key) }) }
  }

  async #round(): Promise<void> {
    const { shop } = this.#o, hw = await this.#o.hardware(), [hot, used] = [await shop.list({ text: '', sort: 'trendingScore', limit: 100 }), await shop.list({ text: '', sort: 'downloads', limit: 100 })]
    if (hot.notice || used.notice) throw new Error(hot.notice ?? used.notice)
    const recent = this.#o.compatibility ? await shop.list({ text: '', sort: 'createdAt', limit: 100 }) : null
    if (recent?.notice) throw new Error(recent.notice)
    const uploads = [...new Map([...hot.uploads, ...used.uploads, ...recent?.uploads ?? []].map((u) => [u.repo, u])).values()].filter((u) => !ADULT.test([u.repo, ...u.tags].join(' ')))
    const cards = await this.#cards(uploads), good = cards.filter((c) => belongs(c) && !hopeless(c, hw)), now = this.#now()
    const age = (c: ShopCard): number => (c.createdAt ? now - Date.parse(c.createdAt) : Number.MAX_SAFE_INTEGER), top = (all: ShopCard[], by: (a: ShopCard, b: ShopCard) => number): string[] => [...all].sort(by).slice(0, MOST.row).map((c) => c.key)
    const rows: Record<ShopRow['id'], string[]> = {
      fits: top(good.filter((c) => c.good.includes('talk') && roughly(c, hw, null)?.runs === 'card'), (a, b) => (b.paramsB ?? 0) - (a.paramsB ?? 0) || age(a) - age(b)),
      // Anybody can put something there a minute ago. On the first page stands what a known maker gave out, or what many others liked already.
      new: top(cards.filter((c) => age(c) < 45 * DAY && (c.trusted || c.likes >= 40 || c.downloads >= 2_000) && (good.includes(c)
        || (!hopeless(c, hw) && chatListing(c) && !c.changed && (c.compatibility?.state === 'maybe' || c.compatibility?.state === 'newer')))), (a, b) => age(a) - age(b)), used: top(good, (a, b) => b.downloads - a.downloads),
    }
    const newer = await this.#newer(good), before = this.#kept
    // New ones from somebody unknown stand in the new row only, and are kept for it.
    const kept = good.slice(0, MOST.cards), alsoNew = cards.filter((c) => rows.new.includes(c.key) && !kept.includes(c))
    this.#kept = { ...before, at: now, cards: [...kept, ...alsoNew], newer, rows: (Object.keys(rows) as ShopRow['id'][]).map((id) => ({ id, keys: exchange(before.rows.find((r) => r.id === id)?.keys ?? [], rows[id]) })) }
    this.#save()
    // By the rough count these don't fit, but some keep a part on the disk. So the first of them are looked at once.
    const near = [...new Set([...rows.new, ...rows.used])].flatMap((k) => good.find((c) => c.key === k) ?? []).filter((c) => roughly(c, hw, null)?.runs === 'none' && this.#kept.exact[c.repo]?.at !== c.updatedAt).slice(0, MOST.looks)
    if (near.length) this.#o.onChange(await this.#shown())
    for (const c of near) await this.page(c.repo).catch(() => {})
  }

  async #cards(uploads: Upload[]): Promise<ShopCard[]> {
    const compatibility = await this.#o.compatibility?.(uploads.flatMap((u) => u.arch ?? []))
    return cardsOf(uploads, compatibility)
  }
  #save(): void { writeState(this.#o.file, this.#kept) }

  /** Newer ones of what is here. A trouble with one of them is no reason to lose the rest. */
  async #newer(cards: ShopCard[]): Promise<ShopNewer[]> {
    const { shop } = this.#o, specs = this.#o.catalog(), out: ShopNewer[] = [], asked = new Map<string, ShopCard[]>()
    for (const m of this.#o.models().slice(0, MOST.mine)) {
      const spec = specs.find((s) => s.id === m.specId), source = m.source, name = spec?.name ?? (source ? bareName(source.repo.split('/').pop()!) : m.name)
      try {
        if (source) {
          const at = await shop.about(source.repo), changed = m.files.filter((f) => f.role === 'weights').some((f) => { const n = path.basename(f.path); return !!at.sums[n] && !!source.sums[n] && at.sums[n] !== source.sums[n] })
          if (changed) { const [card] = cardsOf([at.upload]); if (card) out.push({ modelId: m.id, name: m.name, what: 'file', card: { ...card, why: 'The maker put a newer file there' } }) }
        }
        const mine = lineOf(name)
        if (!mine) continue
        if (!asked.has(mine.family)) asked.set(mine.family, cardsOf((await shop.list({ text: mine.family, sort: 'downloads', limit: 60 })).uploads).filter(belongs))
        const next = [...cards, ...asked.get(mine.family)!].flatMap((c) => { const l = lineOf(c.name); return l && isNewer(mine, l) ? [{ c, l }] : [] }).sort((a, b) => (isNewer(a.l, b.l) ? 1 : isNewer(b.l, a.l) ? -1 : 0))[0]
        if (next) out.push({ modelId: m.id, name: m.name, what: 'model', card: { ...next.c, why: `Newer than your ${name}` } })
      } catch (e) { console.error('store: a newer one could not be looked for:', e instanceof Error ? e.message : e) }
    }
    return out
  }

  /** The search. Hugging Face takes the words, the order and the rough size, the rest is sorted out here. */
  async find(text: string, f: ShopFilters = {}, next?: string): Promise<ShopFound> {
    const hw = await this.#o.hardware(), order = f.order ?? 'right', sort = order === 'new' ? 'createdAt' : 'downloads', oldest = f.days ? this.#now() - f.days * DAY : null
    // The smallest usable size takes about a quarter of a byte for each number. That is only a first sieve.
    const size = f.work === 'small' ? 4 : f.most ? Math.ceil(f.most / 0.25e9) : undefined, words = [text.trim(), f.maker?.trim()].filter(Boolean).join(' ')
    const fits = (c: ShopCard): boolean => {
      const n = c.numbers
      return (f.changed || !c.changed) && (!f.work || c.good.includes(f.work)) && (!f.most || (!!n && n.bytes <= f.most)) && (!f.card || n?.runs === 'card') && (!f.well || (c.starts === true && runsWell(n))) && (!f.free || c.freedom === 'free')
        && (!f.maker || `${c.maker} ${c.repo}`.toLowerCase().includes(f.maker.trim().toLowerCase())) && (!f.language || c.languages.includes(f.language.toLowerCase())) && (oldest === null || (!!c.createdAt && Date.parse(c.createdAt) >= oldest))
    }
    const uploads: Upload[] = []
    let at = next ?? null, cards: ShopCard[] = [], notice: string | undefined
    // A narrow filter leaves little of one page. A few more are asked for, never all.
    for (let i = 0; i < MOST.pages; i++) {
      const page = await this.#o.shop.list({ text: words, sort, ...(at ? { next: at } : {}), ...(size ? { size } : {}), ...(f.work === 'pictures' ? { work: 'pictures' as const } : {}), ...(f.quant ? { names: true } : {}) })
      notice = page.notice
      const quant = f.quant ? new RegExp(`(^|[-_./])${f.quant.replace(/[^\w]/g, '')}(?=[-_./])`, 'i') : null
      uploads.push(...page.uploads.filter((u) => !quant || u.files?.some((n) => quant.test(n))))
      cards = (await this.#cards(uploads)).map((c) => this.#here(c, hw)).filter(fits); at = page.next
      if (notice || !at || cards.length >= MOST.few) break
    }
    const right = (c: ShopCard): number => (belongs(c) ? 0 : 4) + (c.starts === false ? 8 : 0) + (runsWell(c.numbers) ? 0 : c.numbers?.runs === 'none' ? 2 : 1), size_ = (c: ShopCard): number => c.numbers?.bytes ?? Number.MAX_SAFE_INTEGER
    const sorted = order === 'right' ? [...cards].sort((a, b) => right(a) - right(b) || b.downloads - a.downloads) : order === 'small' ? [...cards].sort((a, b) => size_(a) - size_(b)) : order === 'new' ? [...cards].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')) : [...cards].sort((a, b) => b.downloads - a.downloads)
    return { cards: sorted, next: at, notice }
  }

  async page(repo: string): Promise<ShopPage> {
    const { shop } = this.#o, hw = await this.#o.hardware(), [d, about] = await Promise.all([this.#o.look(repo), shop.about(repo)]), line = this.#o.line(), specs = this.#o.catalog()
    // Nobody misses the page of a model because its description didn't come.
    const words = await shop.words(d.repo, d.revision).catch(() => ''), best = d.options.find((x) => x.id === d.best)
    const numbers = Object.fromEntries(d.options.map((x) => [x.id, numbersOf(x.bytes, x.problem ? null : x.fit, line)])), card = (await this.#cards([about.upload]))[0]!
    if (best) {
      const { [d.repo]: _, ...others } = this.#kept.exact
      this.#kept = { ...this.#kept, exact: Object.fromEntries([...Object.entries(others).slice(-MOST.exact + 1), [d.repo, { at: card.updatedAt, numbers: numbers[best.id]! }]]) }
      this.#save()
    }
    const spec = specs.find((s) => d.options.some((x) => x.downloadId === s.id))
    const checked = d.options.filter((x) => x.compatibility && !x.problem)
    const actual = checked.find((x) => x.id === d.best) ?? checked[0]
    const compatibility = actual?.compatibility ?? card.compatibility
    const starts = actual ? compatibility?.state === 'yes' ? true : null : card.starts
    return {
      ...d, card: { ...this.#here({ ...card, starts, compatibility }, hw), installed: d.options.some((x) => x.installed) }, numbers, words, parts: { draft: d.options.some((x) => x.files.some((f) => f.role === 'draft') || x.facts?.drafts), eyes: d.pictures },
      tested: spec ? [{ text: spec.summary, source: `The app's own list, looked at on ${spec.checkedAt}` }, ...this.#o.tested(spec.id)] : [],
    }
  }
}

/** A model of the app's own list as a card like all others. */
function cardOfSpec(s: ModelSpec): ShopCard {
  const by = s.source.repo.split('/')[0]!, tags = s.strengths.includes('code') && !s.strengths.includes('chat') ? ['code'] : []
  return {
    key: keyOf(s.source.repo), name: s.name, maker: s.maker, by, repo: s.source.repo, url: `https://huggingface.co/${s.source.repo}`, trusted: true, places: 1, createdAt: null, updatedAt: null, downloads: 0, likes: 0, paramsB: s.paramsB, contextMax: s.contextMax, arch: null, starts: true,
    good: goodAt({ name: s.name, tags, task: s.pictures ? 'image-text-to-text' : null, tools: s.tools }, s.paramsB), languages: [], license: s.license, freedom: freedomOf(s.license), gated: false, numbers: null, installed: false,
  }
}
