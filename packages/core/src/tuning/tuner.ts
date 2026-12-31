import type { Fit, Hardware, LockGrid, ModelSpec, Patience, Speed, Suggestion, Tuning, ThinkSeconds } from '@app/shared'
import { bytes, windowSize } from '../util/text.ts'
import { DEFAULTS, place, usableCard, type Placed, type Runnable } from './place.ts'
import { estimate } from './speed.ts'
import { lockGrid } from './locks.ts'
import { guessOf } from '../engine/args.ts'

/** Speeds measured on this very computer, by model and window size. They always win over an estimate. */
export interface Measured { get(modelId: string, contextTokens: number, guessing: string): Speed | null }
const nothing: Measured = { get: () => null }

/** What the engine keeps in RAM besides the model: earlier states of the conversation (up to 2 GB), the part that sees pictures (1 GB), and its own work. */
const BESIDE = 3.5e9

/** Tokens read in one go when the card is nearly full. */
const TIGHT = 256

/** The settings the app proposes before the user changes anything. */
export function propose(m: Runnable, hw: Hardware, own: Partial<Tuning> = {}): Tuning {
  const t: Tuning = { ...DEFAULTS, ...own }
  t.contextTokens = Math.min(t.contextTokens, m.contextMax)
  const card = usableCard(hw, t.backend)
  let p = place(m, hw, t)
  if (own.batchTokens === undefined) t.batchTokens = !card ? 512 : m.layout.expertBytes > 0 && p.placement === 'split' ? 4_096 : 2_048
  // Reading in small bites frees a few hundred megabytes, and the helper that guesses words a little more. Whatever brings the whole model onto the card is worth that.
  if (card && m.layout.expertBytes === 0 && p.placement === 'split' && t.gpuLayers === 'auto') {
    const ways: Partial<Tuning>[] = [...(own.batchTokens === undefined ? [{ batchTokens: TIGHT }] : []), ...(own.drafts === undefined && m.drafts !== 'none' ? [{ drafts: false }, ...(own.batchTokens === undefined ? [{ batchTokens: TIGHT, drafts: false }] : [])] : [])]
    for (const way of ways) { const tight = place(m, hw, { ...t, ...way }); if (tight.placement === 'card') { Object.assign(t, way); p = tight; break } }
  }
  // A model file larger than the RAM share would push other programs out. The limit keeps their memory free, and costs almost no speed.
  if (own.ramLimitBytes === undefined && p.placement === 'split' && m.layout.expertBytes > 0) t.ramLimitBytes = Math.round(hw.memory.totalBytes * 0.42)
  // Windows keeps the whole file in the engine's RAM, also the part that went to the card. With a 17.7 GB model that took 9 GB more than planned.
  if (own.ramLimitBytes === undefined && p.placement === 'split' && m.layout.expertBytes === 0) t.ramLimitBytes = Math.round(p.memory.modelInRam + p.memory.contextInRam + BESIDE)
  if (own.threads === undefined) {
    // On a mixed processor, the fast cores plus a few slow ones. Measured with 6 fast and 10 slow cores: 8 threads beat 6, and 16 were far slower than both.
    const { performanceCores: fast, physicalCores: all } = hw.cpu
    t.threads = Math.max(1, Math.min(fast ? fast + Math.floor((all - fast) / 5) : all, 16))
  }
  return t
}

export function fit(m: Runnable, hw: Hardware, own: Partial<Tuning> = {}, measured: Measured = nothing): Fit {
  const tuning = propose(m, hw, own), p = place(m, hw, tuning)
  const speed = (p.placement !== 'none' && measured.get(m.id, tuning.contextTokens, guessOf(m, tuning))) || estimate(m, hw, tuning, p)
  return { modelId: m.id, placement: p.placement, tuning, memory: p.memory, speed, summary: summary(p, tuning, speed) }
}

function summary(p: Placed, t: Tuning, speed: Speed): string {
  const pace = speed.write >= 25 ? 'faster than you read' : speed.write >= 8 ? 'about as fast as you read' : speed.write >= 2 ? 'slower than you read' : 'very slowly'
  switch (p.placement) {
    case 'card': return `Runs entirely on your graphics card and writes ${pace}.`
    case 'split': return `Shares your graphics card and ${bytes(p.memory.modelInRam + p.memory.contextInRam)} of RAM, and writes ${pace}.`
    case 'processor': return `Runs on your processor with ${bytes(p.memory.modelInRam + p.memory.contextInRam)} of RAM, and writes ${pace}.`
    case 'none': return `Needs more memory than this computer has for a ${windowSize(t.contextTokens)} window.`
  }
}

export function locks(m: Runnable, hw: Hardware, options: { patience: Patience; overload: boolean; /** The user's own limit for a thought. */ seconds?: ThinkSeconds; own?: Partial<Tuning>; measured?: Measured }): LockGrid {
  return lockGrid({ modelId: m.id, efforts: m.efforts, contextMax: m.contextMax, patience: options.patience, overload: options.overload, think: m.think, seconds: options.seconds, fitAt: (contextTokens) => fit(m, hw, { ...options.own, contextTokens }, options.measured) })
}

/** Slowest writing speed a person accepts, in tokens per second. */
export const PACE: Record<Patience, number> = { fast: 40, balanced: 20, patient: 5 }
/** How capable a model is likely to be, from its size: total size counts most, the part used for each word a little. All catalogue models are of the same generation. */
export const strength = (m: Pick<ModelSpec, 'paramsB' | 'activeParamsB'>): number => m.paramsB ** 0.75 * m.activeParamsB ** 0.25

/** Who may answer first, best first: tried with tools, files and four languages on 27 December. The first that fits whole and is quick gets it. */
const DEFAULT_ORDER = ['gemma-4-12b', 'ornith-1.5-9b', 'qwen3.5-9b', 'gemma-4-e4b', 'qwen3.5-4b', 'gemma-4-e2b', 'qwen3.5-2b']
/** Slower than this and nobody wants to talk with it all day, in tokens per second. */
const QUICK = 20

/** What to download on a new computer: one that answers first and is always there, and the best one this computer runs at a good pace, for what is hard. */
export function suggest(catalog: ModelSpec[], hw: Hardware, patience: Patience, measured?: Measured): Suggestion[] {
  const free = Math.max(0, ...hw.disks.filter((d) => !d.removable).map((d) => d.freeBytes))
  const size = (m: ModelSpec): number => m.files.reduce((n, f) => n + f.bytes, 0)
  const options = catalog
    .filter((m) => size(m) < free * 0.7)
    .map((m) => ({ m, fit: fit(m, hw, { contextTokens: Math.min(32_768, m.contextMax) }, measured) }))
    // Experts read from the disk for each word make the speed a gamble. Someone may try that, but the app doesn't propose it.
    .filter((o) => o.fit.placement !== 'none' && o.fit.memory.onDisk - o.m.layout.lookupBytes <= o.m.layout.expertBytes * 0.1)
    // Of the same model at two sizes the larger one is better, as long as it fits the card whole too.
    .sort((a, b) => strength(b.m) - strength(a.m) || Number(b.fit.placement !== 'split') - Number(a.fit.placement !== 'split') || size(b.m) - size(a.m))
  if (options.length === 0) return []
  type Option = (typeof options)[number]
  const quickest = (list: Option[]): Option | undefined => list.reduce<Option | undefined>((a, b) => (!a || b.fit.speed.write > a.fit.speed.write ? b : a), undefined)
  // The one that answers first has to talk about anything, and it lives in one place: shared between card and RAM, the computer has nothing left for the rest.
  const talkers = options.filter((o) => o.m.strengths.includes('chat')), whole = talkers.filter((o) => o.fit.placement !== 'split')
  const known = DEFAULT_ORDER.flatMap((id) => whole.filter((o) => o.m.id === id))
  const first = known.find((o) => o.fit.speed.write >= QUICK) ?? whole.find((o) => o.fit.speed.write >= QUICK) ?? quickest(whole) ?? quickest(talkers) ?? quickest(options)!
  const out: Suggestion[] = [{ specId: first.m.id, role: 'default', preselected: true, fit: first.fit, why: 'Answers first. Quick enough to be there all day.' }]
  // A model that knows nothing but code is no help with a hard question.
  const strong = options.find((o) => (o.m.strengths.includes('reasoning') || o.m.strengths.includes('chat')) && o.fit.speed.write >= PACE[patience] && strength(o.m) > strength(first.m) * 1.2)
  // Both have to fit the disk together.
  if (strong && size(strong.m) + size(first.m) < free * 0.8) out.push({ specId: strong.m.id, role: 'strong', preselected: true, fit: strong.fit, why: patience === 'fast' ? 'For hard tasks: the strongest model that stays fast on this computer.' : 'For hard tasks: the strongest model this computer runs at a good pace.' })
  if (!out.some((s) => catalog.find((m) => m.id === s.specId)!.pictures)) {
    const eyes = options.find((o) => o.m.pictures)
    if (eyes) out.push({ specId: eyes.m.id, role: 'pictures', preselected: false, fit: eyes.fit, why: 'Can look at pictures, which the others cannot.' })
  }
  return out
}
