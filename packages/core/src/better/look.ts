import { createHash } from 'node:crypto'
import { OPEN_LOOK } from '@app/shared'
import type { Better, Change, EngineBuild, Fit, Hardware, ModelSpec, ProfileValues, SuggestionSource, Tuning } from '@app/shared'
import type { Form } from '../research/forms.ts'
import { Lookup } from '../research/text.ts'
import type { Shop } from '../shelf.ts'
import type { Newer } from '../store/releases.ts'
import { offers } from '../tuning/offers.ts'
import { shapeOf, type Runnable } from '../tuning/place.ts'
import { PACE, strength, suggest } from '../tuning/tuner.ts'
import { bytes, message } from '../util/text.ts'
import { best } from '../web/passages.ts'
import type { Page } from '../web/page.ts'
import type { Found } from '../web/web.ts'
import { idea, pick, useful } from './forms.ts'
import { nameOf, tuned } from './words.ts'

/** The model that looks failed, so there is no use in going on. */
export class ModelFailed extends Error {}
export interface LookOptions {
  hardware: () => Promise<Hardware>
  values: () => ProfileValues
  catalog: () => ModelSpec[]
  /** The main model on this computer. `safe` is a name that everybody knows, or null for a file of the user. */
  main: () => { id: string; safe: string | null; shape: Runnable } | null
  installed: () => { id: string; specId: string | null }[]
  /** The build the models run with, or null when the user brought an engine of their own. */
  engine: () => Promise<EngineBuild | null>
  fit: (values: ProfileValues, modelId: string) => Promise<Fit>
  /** `byUser`: the user started this look. null: nothing newer, or nobody may be asked. */
  newer: ((base: EngineBuild, byUser: boolean) => Promise<Newer | null>) | null
  /** The user never wants to hear of newer engines. */
  noEngineNews?: () => boolean
  shop: Pick<Shop, 'search' | 'look'> | null
  /** null when the web is turned off. */
  web: () => { /** The whole web can be searched, not only open collections. */ wide: boolean; search: (question: string, signal: AbortSignal) => Promise<Found[]>; read: (address: string, signal: AbortSignal) => Promise<Page> } | null
  now?: () => Date
}
export type Ask = <T>(form: Form<T>) => Promise<T | null>
export interface Looked { found: Better[]; notes: string[] }
export const STEPS = 4

/** Only these. A licence that asks for more, or that nobody names, is explained and never fetched. */
const OPEN = /^(apache(?: license)?[- ]?(?:,? version )?2(?:\.0)?|mit(?: license)?|bsd[- ][23]-clause|isc(?: license)?|cc0[- ]1\.0|(?:the )?unlicense)$/i
export const isOpen = (licence: string | null): boolean => !!licence && OPEN.test(licence.trim())
const QUOTE_WORDS = 15
/** At most 15 words, whatever a model or a page wants. In a script without spaces, as many letters as that takes. */
export function short(quote: string): string {
  const all = quote.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').trim().split(/\s+/), cut = all.slice(0, QUOTE_WORDS).join(' '), text = cut.length > 160 ? cut.slice(0, 160) : cut
  return text.length < all.join(' ').length ? `${text.replace(/[\s.,;:…]+$/, '')} …` : text
}
export const idOf = (key: string): string => createHash('sha256').update(key).digest('hex').slice(0, 24)
export const keyOf = (c: Change): string => (c.kind === 'engine' ? `engine ${c.engineId}` : c.kind === 'model' ? `model ${c.modelId}` : `setting ${c.modelId} ${JSON.stringify(Object.entries(c.tuning).sort())}`)
/** Drivers, clocks, power and the system are never touched, so they aren't even told as ideas. And nobody should copy a command from here. */
const FORBIDDEN = /over-?clock|under-?volt|\bdrivers?\b|power[- ](?:limit|plan|setting|draw)|clock speed|core clock|memory clock|page ?file|swap ?file|\bregistry\b|regedit|\bBIOS\b|\bUEFI\b|firmware|nvidia-smi|afterburner|fan (?:curve|speed)|\bTDP\b|\bTDR\b|disable .{0,30}(?:security|defender|antivirus|firewall)/i
/** Not for language models, or not for this computer. The first real look brought a feature for games and a model that is far too large. */
const UNFIT = /\bDLSS\b|ray[- ]?tracing|frame[- ]gen|super[- ]resolution|\bgam(?:es?|ing)\b|proprietary|closed[- ]source|too (?:large|big)|(?:can(?:no|')t|not) (?:be )?(?:run|fit)/i
/** What the quoted words have to be about. */
const ABOUT = /llama\.?cpp|gguf|inference|quanti[sz]|\btokens?\b|\bLLMs?\b|language models?|\blocal(?:ly)?\b|\bexperts?\b|\bMoE\b|speculative|\bcache|\boffload|\bcontext\b|\bprompt/i
/** Versions are described for every kind of computer. What is only for another kind is not even shown to the model. */
const KINDS: Record<string, RegExp> = { cuda: /cuda|cublas|nvidia/i, vulkan: /vulkan|\bvk\b/i, metal: /\bmetal\b/i, rocm: /\brocm\b|\bhip\b/i, sycl: /\bsycl\b/i }
const ELSEWHERE = /opencl|webgpu|openvino|\bcann\b|hexagon|\bhex-|\bhggc\b|\bggml-et\b|zdnn|adreno|android|qualcomm|haiku/i, OTHER_CPU: Record<string, RegExp> = { x64: /risc-?v|\bneon\b|\bsve\b|kleidi|s390|loongarch/i, arm64: /risc-?v|\bavx|\bamx\b|s390|loongarch/i }
const INSIDE = /^\W*(?:ci|docs?|readme|tests?|build|vocab|jinja|imatrix|web-?ui|ui)\b[^:]{0,20}:/i
export function concerns(note: string, b: Pick<EngineBuild, 'backend' | 'arch'>): boolean {
  if (KINDS[b.backend]?.test(note.slice(0, 80))) return true
  return !INSIDE.test(note) && !ELSEWHERE.test(note) && !OTHER_CPU[b.arch]?.test(note) && !Object.values(KINDS).some((k) => k.test(note.slice(0, 80)))
}
const COMMAND = /(?:^|[\s"'(`])(?:--?[a-z][\w-]*\b(?=[\s=]|$)|(?:sudo|curl|wget|iex|irm|powershell|cmd|bash|sh|pip3?|npm|npx|winget|choco|brew|apt(?:-get)?|git|docker|chmod|rm|make|cmake)\s+\S)|\b[\w-]+\.(?!cpp\/)[a-z]{2,}\/\S|[|&]{2}|\|\s*(?:ba)?sh\b|\$\(|`/i
const plain = (s: string, most: number): string => s.replace(/(?:https?:\/\/|www\.)\S+/gi, '').replace(/[\p{C}\p{Zl}\p{Zp}<>]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, most)
/** A licence only counts on the page of the project itself. An article names the licences of many things. */
const licenceOf = (p: Page): string | null => (/^https:\/\/(?:github\.com|huggingface\.co)\/[\w.-]+\/[\w.-]+(?:[/?#]|$)/.test(p.address) ? licenceIn(p.blocks.join('\n')) : null)
const licenceIn = (page: string): string | null => (/\bApache(?: License)?,? (?:Version )?2\.0\b/i.test(page) ? 'Apache 2.0' : /\bMIT[- ]licen[sc]ed?\b/i.test(page) ? 'MIT' : /\bBSD[- ]([23])-Clause\b/i.exec(page)?.[0] ?? null)

/** What may be told to a model or a search. Made of the hardware and of names that everybody knows: no names of people, files, folders, teams or connections. */
export async function factsOf(o: LookOptions): Promise<{ text: string; card: string; main: string | null; fit: Fit | null }> {
  const hw = await o.hardware(), main = o.main(), gpu = hw.gpus.find((g) => !g.shared || g.vendor === 'apple'), fit = main && await o.fit(o.values(), main.id)
  const card = gpu ? plain(gpu.name, 60) : '', gb = (n: number): string => `${Math.round(n / 2 ** 30)} GB`
  const lines = [`This computer: ${hw.os}, ${gb(hw.memory.totalBytes)} of RAM, ${card ? `${card}${gpu!.vramBytes ? ` with ${gb(gpu!.vramBytes)}` : ''}` : 'no graphics card'}.`, 'It runs models with llama.cpp.']
  if (main && fit) lines.push(`Main model: ${main.safe ?? 'one of about this size'}, ${Math.round(main.shape.paramsB)} billion parameters, ${fit.placement === 'card' ? 'all on the card' : fit.placement === 'split' ? 'shared between card and RAM' : 'on the processor'}. It reads ${Math.round(fit.speed.read)} and writes ${Math.round(fit.speed.write)} tokens per second${fit.speed.from === 'measured' ? ', measured here' : ', estimated'}.`)
  return { text: lines.join(' '), card, main: main?.safe ?? null, fit }
}
/** Fixed questions with fixed blanks. A model that has read pages never writes one, so no page can use it to carry something out. */
export const questions = (f: { card: string; main: string | null }, year: number): string[] => [`llama.cpp faster ${f.card || 'CPU only'} ${year}`, `new open source local LLM inference engine faster than llama.cpp ${year}`, ...(f.main ? [`${f.main} llama.cpp speed settings`] : [])]

const MEANS: Partial<Record<keyof Tuning, string>> = {
  batchTokens: 'How much of a long text the model reads at once.', kvPrecision: 'How exactly the model keeps the conversation in memory.', drafts: 'A small helper guesses the next words, and the model checks them.', threads: 'How many parts of the processor work for the model.',
}
/** The values next to the ones in use. Out of this list and no other a model may choose, so a page can't bring in a setting. */
export function settings(modelId: string, fit: Fit, shape: Runnable): { change: Change & { kind: 'setting' }; line: string; brings: string; risk: string }[] {
  const t = fit.tuning, out: ReturnType<typeof settings> = []
  const add = <K extends keyof Tuning>(field: K, value: Tuning[K], brings: string, risk: string): void => { out.push({ change: { kind: 'setting', modelId, tuning: { [field]: value } }, line: `${nameOf(field)}: ${tuned(field, value)} instead of ${tuned(field, t[field])}. ${brings}`, brings, risk }) }
  // When everything is on the card already, freeing memory there brings nothing.
  const tight = fit.placement !== 'card'
  if (fit.placement !== 'processor') {
    if (t.batchTokens < 8_192) add('batchTokens', t.batchTokens * 2, 'Long texts may be read faster.', tight ? 'It takes more memory on the card, so less of the model fits there and writing can get slower.' : 'It takes more memory on the card.')
    if (tight && t.batchTokens > 512) add('batchTokens', t.batchTokens / 2, 'Frees memory on the card, so more of the model may fit there.', 'Long texts may be read more slowly.')
  }
  if (t.kvPrecision === 'f16') { if (tight) add('kvPrecision', 'q8', 'The memory of the conversation takes half the room, which leaves more for the model.', 'Answers about long texts can get a little less exact.') }
  // 8 bits lose next to nothing, 4 bits do.
  else if (t.kvPrecision === 'q4') add('kvPrecision', 'q8', 'The conversation is remembered nearly without loss.', 'It takes more memory, so the model may get slower.')
  if (shape.drafts !== 'none' && (tight || !t.drafts)) add('drafts', !t.drafts, t.drafts ? 'Frees the memory of the helper that guesses words ahead.' : 'Words are guessed ahead, so writing may get faster.', t.drafts ? 'Writing may get slower.' : 'It takes a little more memory.')
  if (fit.placement !== 'card' && typeof t.threads === 'number') {
    add('threads', t.threads + 2, 'More of the processor helps.', 'Slow cores can hold the fast ones back, and the computer gets busier.')
    if (t.threads > 4) add('threads', t.threads - 2, 'The fast cores work without waiting for slow ones, and the computer stays cooler.', 'It may get slower.')
  }
  return out
}

/** Looks at the releases of the engine, new models, the settings, and the web. The app leads and decides what counts, the model only picks and explains. `known`: ids that were tried or put away. */
export async function look(o: LookOptions, ask: Ask, known: ReadonlySet<string>, signal: AbortSignal, step: (text: string) => void, byUser = false): Promise<Looked> {
  const found: Better[] = [], notes: string[] = [], now = o.now?.() ?? new Date(), hw = await o.hardware(), facts = await factsOf(o), main = o.main(), patience = o.values().patience
  const add = (key: string, b: Omit<Better, 'id' | 'foundAt'>): void => { const id = idOf(key); if (!known.has(id) && !found.some((f) => f.id === id)) found.push({ ...b, id, foundAt: now.toISOString() }) }
  /** One part that fails doesn't take the others with it. */
  const part = async (text: string, what: string, work: () => Promise<void>): Promise<void> => {
    signal.throwIfAborted()
    step(text)
    try { await work() } catch (e) { signal.throwIfAborted(); if (e instanceof ModelFailed) throw e; notes.push(`${what}: ${message(e)}`) }
  }

  await part('Reading the releases of the engine', 'Releases of the engine', async () => {
    const base = await o.engine()
    if (!base || !o.newer) { notes.push('The engine is one you brought yourself, so newer versions were not looked for.'); return }
    const n = await o.newer(base, byUser)
    if (!n) return
    signal.throwIfAborted()
    const good: Newer['since'] = [], told = n.since.filter((r) => r.note && concerns(r.note, base))
    for (let i = 0; i < told.length; i += 15) {
      const some = told.slice(i, i + 15), picked = await ask(pick(`${facts.text}\n\nThese are notes about new versions of llama.cpp. Which of them say that something gets faster, needs less memory or works better on a computer like this one?`, some.map((r) => r.note), 3))
      good.push(...(picked ?? []).map((k) => some[k]!))
    }
    const count = `${n.more ? 'More than ' : ''}${n.since.length} ${n.since.length === 1 && !n.more ? 'version' : 'versions'} came out since yours.`
    const change: Change = { kind: 'engine', engineId: n.build.id }
    add(keyOf(change), {
      kind: 'engine', title: `Engine ${n.build.version}`, what: `llama.cpp ${n.build.version} instead of ${base.version}. Yours stays here until you delete it.`,
      why: good.length ? `${count} ${good.length === 1 ? 'One note seems' : `${good.length} notes seem`} to be about computers like yours. The notes are written for programmers.` : `${count} None of the notes that were read names something for a computer like yours.`,
      brings: good.length ? 'Maybe more speed or less memory. Only measuring shows it.' : 'Newer models may need it. Probably no change in speed.', risk: 'A new version can also be slower or have new faults. That is why it is measured against yours first.', licence: 'MIT',
      sources: (good.length ? good.slice(0, 4) : [{ version: n.build.version, date: n.date, url: n.url, note: '' }]).map((r): SuggestionSource => ({ title: `llama.cpp ${r.version}`, url: r.url, date: r.date || null, ...(r.note && !COMMAND.test(short(r.note)) && !FORBIDDEN.test(short(r.note)) ? { quote: short(r.note) } : {}) })),
      get: { engineId: n.build.id }, bytes: n.build.files.reduce((s, f) => s + f.bytes, 0), change,
    })
  })

  await part('Looking at new models', 'New models', async () => {
    const here = o.installed(), power = main ? strength(main.shape) : 0
    const first = suggest(o.catalog(), hw, patience).findLast((s) => s.role !== 'pictures'), spec = o.catalog().find((s) => s.id === first?.specId)
    if (spec && first && strength(spec) > power * 1.1 && !here.some((m) => m.id === spec.id || m.specId === spec.id)) {
      const open = isOpen(spec.license.name), change: Change = { kind: 'model', modelId: spec.id, as: 'strong' }
      add(keyOf(change), {
        kind: open ? 'model' : 'idea', title: spec.name, what: 'A strong model for hard tasks, from the app\'s own list. Your main model stays.', why: first.why, brings: `Better answers. ${first.fit.summary}`, risk: open ? 'It is larger than yours, so it may be slower.' : closed(spec.license.name), licence: spec.license.name,
        sources: [{ title: spec.name, url: spec.source.url, date: spec.checkedAt }], ...(open ? { get: { modelId: spec.id }, bytes: spec.files.reduce((n, f) => n + f.bytes, 0), change } : {}),
      })
    }
    const { shop } = o
    if (!shop) return
    const young = now.getTime() - 180 * 86_400_000, listed = new Set(o.catalog().map((s) => s.source.repo.toLowerCase()))
    const lists = [await shop.search('', 'popular'), await shop.search('', 'new')]
    const all = [...new Map(lists.flat().map((m) => [m.repo, m])).values()].filter((m) => m.known && !m.gated && !listed.has(m.repo.toLowerCase()) && m.updatedAt && Date.parse(m.updatedAt) > young).slice(0, 30)
    if (!all.length) return
    const picked = await ask(pick(`${facts.text}\n\nThese models were published or changed lately. Which of them could be better for conversations and everyday work than the main model of this computer?`, all.map((m) => `${plain(m.name, 80)}, by ${plain(m.by, 40)}, ${m.updatedAt!.slice(0, 10)}`), 3))
    for (const m of (picked ?? []).map((k) => all[k]!)) {
      signal.throwIfAborted()
      const seen = await shop.look(m.repo), names = [...new Set([m.license?.name, seen.license?.name].map((x) => x ?? 'none named'))]
      // The list and the page of the model have to say the same.
      const licence = names.length > 1 ? names.join(' and ') : m.license?.name ?? null, open = !seen.gated && isOpen(licence), date = m.updatedAt!.slice(0, 10), d = offers(seen, hw, patience), b = d.options.find((x) => x.id === d.best)
      // Too large, too slow or much weaker than what is here: then it is no suggestion.
      if (!b?.facts || !b.fit || b.installed || here.some((x) => x.id === b.downloadId) || b.fit.speed.write < Math.min(PACE[patience], PACE.balanced) || strength(shapeOf({ id: b.id, name: m.name, bytes: b.bytes, facts: b.facts })) < power * 0.8) continue
      const change: Change = { kind: 'model', modelId: b.downloadId, as: 'strong' }
      add(keyOf(change), {
        kind: open ? 'model' : 'idea', title: plain(m.name, 80), what: `A strong model beside your main one, in the size ${b.quant}, ${bytes(b.bytes)}.`, why: `Its files were last changed on ${date}. They come from ${plain(m.by, 40)}, who also made files in the app's own list.`,
        brings: `Maybe better answers. ${b.fit.summary}`, risk: open ? 'Nobody checked it for this app. The small tasks of the measurement show only a part of what it can do.' : seen.gated ? 'Its maker only hands it out after signing in, so the app doesn\'t fetch it.' : closed(licence), licence, sources: [{ title: m.repo, url: m.url, date }],
        ...(open ? { get: { shop: { repo: m.repo, option: b.id } }, bytes: b.bytes, change } : {}),
      })
    }
  })

  await part('Thinking about the settings', 'Settings', async () => {
    if (!main || !facts.fit || facts.fit.placement === 'none') return
    const all: ReturnType<typeof settings> = []
    for (const s of settings(main.id, facts.fit, main.shape)) {
      if (known.has(idOf(keyOf(s.change)))) continue
      const v = o.values(), f = await o.fit({ ...v, tuning: { ...v.tuning, [main.id]: { ...v.tuning[main.id], ...s.change.tuning } } }, main.id)
      if (f.placement !== 'none') all.push(s)
    }
    if (!all.length) return
    const picked = await ask(pick(`${facts.text}\n\nEach of these changes one setting. Which are the most worth measuring here?`, all.map((s) => s.line), 2))
    for (const s of (picked ?? []).map((k) => all[k]!)) {
      const [field, value] = Object.entries(s.change.tuning)[0] as [keyof Tuning, Tuning[keyof Tuning]]
      add(keyOf(s.change), { kind: 'setting', title: `${nameOf(field)}: ${tuned(field, value)}`, what: `${MEANS[field] ? `${MEANS[field]} ` : ''}Now it is: ${tuned(field, facts.fit.tuning[field])}.`, why: 'It depends on the computer, so only measuring here tells which is better.', brings: s.brings, risk: s.risk, licence: null, sources: [], change: s.change })
    }
  })

  await part('Reading on the web', 'The web', async () => {
    const web = o.web()
    if (!web) { notes.push('The web is turned off, so nothing was looked for there.'); return }
    if (!web.wide) notes.push(OPEN_LOOK)
    const pages = new Map<string, { hit: Found; question: string }>()
    let failed = ''
    for (const question of questions(facts, now.getFullYear())) try { for (const hit of (await web.search(question, signal)).slice(0, 2)) if (!pages.has(hit.address)) pages.set(hit.address, { hit, question }) } catch (e) { signal.throwIfAborted(); failed = message(e) }
    if (!pages.size) throw new Error(failed || 'Nothing was found.')
    for (const [address, { question }] of pages) {
      signal.throwIfAborted()
      let page: Page
      // One that can't be read is left out.
      try { page = await web.read(address, signal) } catch { signal.throwIfAborted(); continue }
      const text = best(page.blocks, question, 5_000).join('\n'), t = text.trim() ? await ask(idea(facts.text, page.title, text)) : null
      if (!t || t === 'none') continue
      const quote = new Lookup(page.blocks.join('\n')).find(t.quote), told = [t.title, t.what, t.why]
      // What the page doesn't say is made up, and what tells to run something or to change the system is none of ours.
      if (!quote || [...told, quote].some((s) => FORBIDDEN.test(s) || COMMAND.test(s) || UNFIT.test(s)) || !ABOUT.test(quote) || !/^https?:\/\//.test(page.address)) continue
      if (!await ask(useful(facts.text, { ...t, quote: short(quote) }))) continue
      const licence = licenceOf(page), date = page.date && !Number.isNaN(Date.parse(page.date)) ? new Date(page.date).toISOString().slice(0, 10) : null
      add(`idea ${page.address}`, { kind: 'idea', title: plain(t.title, 80), what: plain(t.what, 300), why: plain(t.why, 300), brings: 'Nobody has measured it here.', risk: `The app can't try this by itself. ${isOpen(licence) ? 'What the page says was not checked.' : closed(licence)}`, licence, sources: [{ title: plain(page.title, 120) || page.site, url: page.address, date, quote: short(quote) }] })
    }
  })
  return { found, notes }
}
const closed = (licence: string | null): string => (licence ? `Its licence, ${plain(licence, 60)}, is not a truly open one, so the app doesn't fetch it.` : 'No licence is named, so nobody knows what is allowed with it. The app doesn\'t fetch it.')
