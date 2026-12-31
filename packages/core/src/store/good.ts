import type { Changed, Freedom, ModelCompatibility, ShopCard, ShopModel, ShopWork } from '@app/shared'
import { canTalk } from './kinds.ts'

/** One upload as the list of Hugging Face describes it, already cleaned. */
export interface Upload extends ShopModel {
  createdAt: string | null
  /** What it was made from, and how the maker calls that: quantized, finetune, merge, adapter. */
  base: string | null
  relation: string | null
  tags: string[]
  task: string | null
  arch: string | null
  /** Numbers in the first file, which can also be a small helper. */
  total: number | null
  contextMax: number | null
  tools: boolean
  languages: string[]
}

/** People who are known for packing models of others carefully, as of 28 December 2026. The makers themselves come before them. */
const PACKERS = ['ggml-org', 'unsloth', 'bartowski', 'lmstudio-community']
/** Makers by their name there, for the card. Everybody else is shown under the name they have. */
const MAKERS: Record<string, string> = { qwen: 'Qwen', google: 'Google', 'meta-llama': 'Meta', 'meta-models': 'Meta', mistralai: 'Mistral AI', 'deepseek-ai': 'DeepSeek', microsoft: 'Microsoft', openai: 'OpenAI', 'zai-org': 'Z.ai', moonshotai: 'Moonshot AI', minimaxai: 'MiniMax', 'ibm-granite': 'IBM', nvidia: 'NVIDIA', liquidai: 'Liquid AI', huggingfacetb: 'Hugging Face', cohereforai: 'Cohere', coherelabs: 'Cohere', allenai: 'Ai2', tencent: 'Tencent', baidu: 'Baidu', 'bytedance-seed': 'ByteDance', xiaomimimo: 'Xiaomi', 'stepfun-ai': 'StepFun', 'lgai-exaone': 'LG AI' }
const isMaker = (owner: string): boolean => Object.hasOwn(MAKERS, owner.toLowerCase())
const makerName = (owner: string): string => (isMaker(owner) ? MAKERS[owner.toLowerCase()]! : owner)

const owner = (repo: string): string => repo.split('/')[0]!, nameIn = (repo: string): string => repo.split('/').pop()!
/** The name of a model without what only says how it was packed. */
export const bareName = (name: string): string => { let n = name, was; do { was = n; n = n.replace(/[-_.](i1|gguf|ggufs|imatrix|imat|quantized|unquantized|qat|mobile|mobile-transformers|ud|bf16|f16|fp16|gsq|rco|i?q\d(_[a-z0-9]+)*|\d-?bit)$/i, '') } while (n !== was); return n }
/** The name for people: “gemma-4-12B-it” is Gemma 4 12B. */
function spoken(name: string): string {
  const n = bareName(name).replace(/[-_]+/g, ' ').trim().replace(/ it$/i, ''), family = FAMILIES.find(([f]) => n.toLowerCase().replace(/ /g, '-').startsWith(f.toLowerCase()))?.[0]
  return family ? family + n.slice(family.length) : n
}
export const keyOf = (repo: string): string => bareName(nameIn(repo)).toLowerCase().replace(/[-_\s]+/g, '-')

const FREED = /uncensor|abliterat|unfiltered|jailbr|heretic|derestrict|decensor|refusal[- ]?(free|removed)/i, MERGED = /(^|[-_ ])(merge[ds]?|slerp|frankenmerge|mergekit)([-_ ]|$)/i, DISTILLED = /distil/i
/** What somebody did to a model of others, or null for one as its maker gave it out. */
export function changedOf(u: Pick<Upload, 'repo' | 'by' | 'tags' | 'relation' | 'base'>): Changed | null {
  const said = [nameIn(u.repo), ...u.tags.filter((t) => !t.includes(':')), u.base ?? '']
  if (said.some((t) => FREED.test(t))) return 'uncensored'
  if (u.relation === 'merge' || said.some((t) => MERGED.test(t))) return 'merged'
  // A maker who makes a small model from a large one gives out a model like any other, whoever packs it.
  const makers = isMaker(u.by) || (u.relation === 'quantized' && !!u.base && isMaker(owner(u.base)) && DISTILLED.test(u.base))
  if (said.some((t) => DISTILLED.test(t)) && !makers) return 'distilled'
  return (u.relation === 'finetune' || u.relation === 'adapter') && !isMaker(u.by) ? 'trained further' : null
}

/** Names of families, and the kinds of file that really are one. Some makers build on the plan of another family, so that one is in the list too. */
const FAMILIES: [name: string, says: RegExp, arch: RegExp][] = [
  ['DeepSeek', /deepseek/i, /^(deepseek|llama$)/], ['Qwen', /qwen|qwq/i, /qwen/], ['Gemma', /gemma/i, /^gemma/], ['Llama', /llama/i, /^(llama|deci)/], ['GPT-OSS', /gpt-?oss/i, /^gpt-oss/],
  ['GLM', /(^|[-_])(chat)?glm/i, /^(glm|chatglm|deepseek2)/], ['Mistral', /(mi|mini|magi|dev)stral|mixtral/i, /^(llama$|mistral)/], ['Phi', /(^|[-_])phi[-_]?\d/i, /^(phi|llama$)/], ['Kimi', /kimi/i, /^(kimi|deepseek)/], ['MiniMax', /minimax/i, /^minimax/], ['Granite', /granite/i, /^(granite|llama$)/], ['Muse', /(^|[-_])muse[-_]/i, /^muse/],
]
/** One sentence when the name promises another family than the file holds. Names of two families are fine as long as one of them is true. */
export function clashOf(name: string, arch: string | null): string | null {
  if (!arch) return null
  const said = FAMILIES.filter(([, says]) => says.test(name))
  if (!said.length || said.some(([, , is]) => is.test(arch))) return null
  const really = FAMILIES.find(([, , is]) => is.test(arch) && !is.test('llama'))?.[0]
  return `The name says ${said[0]![0]}, but the file is ${really ? `a ${really} model` : 'of another family'}.`
}

/** What the licence means for somebody who doesn't read licences. */
export const freedomOf = (l: ShopModel['license']): Freedom => (!l ? 'unknown' : l.commercialUse === true ? 'free' : 'conditions')

/** Billions of numbers. The list counts the first file, which is a helper at times, so the name has to agree roughly. */
export function sizeOf(name: string, total: number | null): number | null {
  const said = [...name.matchAll(/(?<![\w.])(?:e)?(\d+(?:\.\d+)?)\s?([bm])(?![a-z0-9])/gi)].map((m) => Number(m[1]) / (m[2]!.toLowerCase() === 'm' ? 1_000 : 1)).filter((n) => n > 0 && n < 5_000)
  const named = said.length ? Math.max(...said) : null, counted = total ? total / 1e9 : null
  if (counted !== null && (named === null ? counted >= 0.1 : counted > named * 0.5 && counted < named * 2)) return Math.round(counted * 10) / 10
  return named
}

const CODE = /cod(e|er|ing|estral)|devstral|starcoder/i
export function goodAt(u: Pick<Upload, 'name' | 'tags' | 'task' | 'tools'>, paramsB: number | null): ShopWork[] {
  return [...(CODE.test(u.name) || u.tags.includes('code') ? ['code' as const] : ['talk' as const]), ...(u.task === 'image-text-to-text' || u.task === 'any-to-any' ? ['pictures' as const] : []), ...(u.tools ? ['tools' as const] : []), ...(paramsB !== null && paramsB <= 4 ? ['small' as const] : [])]
}

/** Whose files are taken: the maker's, then those of a known packer, then whoever is asked for most. */
const rankOf = (u: Upload, maker: string): number => (u.by.toLowerCase() === maker.toLowerCase() && isMaker(maker) ? 0 : PACKERS.includes(u.by.toLowerCase()) ? 1 + PACKERS.indexOf(u.by.toLowerCase()) : 99)

/** One card for each model. The changed copies of a model are cards of their own, so they never hide behind its name. */
export function cardsOf(uploads: readonly Upload[], compatibility: (arch: string) => ModelCompatibility = canTalk): ShopCard[] {
  const byRepo = new Map(uploads.map((u) => [u.repo.toLowerCase(), u]))
  /** A copy of a copy leads to the model at the beginning, as far as the list knows it. */
  const rootOf = (u: Upload): string => { let at = u, steps = 0; while (at.base && (at.relation === 'quantized' || (at.relation === null && keyOf(at.base) === keyOf(at.repo))) && steps++ < 4) { const next = byRepo.get(at.base.toLowerCase()); if (!next || next === at) return at.base; at = next } return at.repo }
  const groups = Map.groupBy(new Map(uploads.map((u) => [u.repo.toLowerCase(), u])).values(), (u) => { const c = changedOf(u); return c ? `${keyOf(u.repo)} by ${u.by.toLowerCase()}` : keyOf(rootOf(u)) })
  return [...groups].map(([key, all]): ShopCard => {
    const roots = all.map(rootOf), root = roots.find((r) => isMaker(owner(r))) ?? roots[0]!, maker = owner(root)
    const taken = [...all].sort((a, b) => Number(a.gated) - Number(b.gated) || rankOf(a, maker) - rankOf(b, maker) || b.downloads - a.downloads)[0]!
    const changed = changedOf(taken), name = changed ? taken.name : spoken(nameIn(root)) || taken.name, arch = taken.arch ?? all.find((u) => u.arch)?.arch ?? null
    const paramsB = sizeOf(`${nameIn(root)} ${nameIn(taken.repo)}`, all.map((u) => u.total ?? 0).reduce((a, b) => Math.max(a, b), 0) || null), clash = clashOf(nameIn(taken.repo), taken.arch) ?? clashOf(nameIn(root), taken.arch), trusted = rankOf(taken, maker) < 99
    const dates = all.flatMap((u) => u.createdAt ?? []).sort()
    return {
      key, name, maker: makerName(changed ? taken.by : maker), by: taken.by, repo: taken.repo, url: taken.url, trusted, places: all.length, createdAt: dates[0] ?? null, updatedAt: taken.updatedAt,
      downloads: all.reduce((n, u) => n + u.downloads, 0), likes: all.reduce((n, u) => n + u.likes, 0), paramsB, contextMax: taken.contextMax, arch,
      ...supportFor(arch, compatibility),
      good: goodAt({ ...taken, tags: [...new Set(all.flatMap((u) => u.tags))], tools: all.some((u) => u.tools) }, paramsB), languages: taken.languages, license: taken.license, freedom: freedomOf(taken.license), gated: taken.gated,
      ...(changed ? { changed } : {}), ...(clash ? { clash } : {}), numbers: null, installed: false,
    }
  })
}
/** Made for one task and no talk, such as translating. Hugging Face has no word for that, but the names do. */
const SPECIAL = /(^|[-_ ])(mt\d*|translat\w*|ocr|embed\w*|rerank\w*|guard|tts|asr)([-_ .]|$)/i
export const chatListing = (c: ShopCard): boolean => !c.gated && !c.clash && !SPECIAL.test(nameIn(c.repo))
/** What may stand in a row: it starts here, is free, open to everybody, unchanged, true to its name, and comes from somebody known. */
export const belongs = (c: ShopCard): boolean => (c.starts === true || c.compatibility?.state === 'maybe' || c.compatibility?.state === 'newer') && chatListing(c) && c.freedom === 'free' && !c.changed && c.trusted

export function supportFor(arch: string | null, compatibility: (arch: string) => ModelCompatibility): Pick<ShopCard, 'starts' | 'compatibility'> {
  if (!arch) return { starts: null }
  const status = compatibility(arch)
  return { starts: status.state === 'yes' ? true : status.state === 'no' ? false : null, compatibility: status }
}
