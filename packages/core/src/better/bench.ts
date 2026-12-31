import type { Compared, EngineRace, NumberKind, Numbers, ProfileValues } from '@app/shared'
import type { Answer, Extras, Turn } from '../engine/engine.ts'
import { bytes } from '../util/text.ts'
import { LINES, longText, tasks } from './tasks.ts'

/** What a measurement needs of the app. */
export interface Rig {
  /** Loads the model anew with these values, whatever is loaded now. The signal ends the loading too. */
  load: (values: ProfileValues, modelId: string, signal: AbortSignal) => Promise<{ readsPerSecond: number }>
  chat: (turns: Turn[], signal: AbortSignal, onDelta: () => void, extras: Extras) => Promise<Answer>
  unload: () => Promise<void>
  free: () => number
  heat: () => number | null
}
/** Set by the first run and the same for the others, or they couldn't be compared. */
export interface Size { lines: number; words: number; tasks: number }

/** Answering takes about this long per run, so that three runs with their loading stay near two minutes. */
const WORK_MS = 25_000
/** A run that takes longer than this is given up. */
const LIMIT_MS = 120_000
const READ_S = 7, WRITE_S = 6, LEAST_TASKS = 3
const LOOK_MS = 250

export async function run(rig: Rig, side: { values: ProfileValues; modelId: string }, size: Size | null, signal: AbortSignal, limits: { workMs?: number; limitMs?: number; short?: boolean } = {}): Promise<{ numbers: Numbers; size: Size }> {
  let lowestRam = Infinity, hottest: number | null = null
  const look = (): void => { lowestRam = Math.min(lowestRam, rig.free()); const h = rig.heat(); if (h !== null) hottest = Math.max(hottest ?? h, h) }
  const eye = setInterval(look, LOOK_MS)
  try {
    signal.throwIfAborted()
    const { readsPerSecond } = await rig.load(side.values, side.modelId, signal)
    signal.throwIfAborted()
    const limit = AbortSignal.timeout(limits.limitMs ?? LIMIT_MS), both = AbortSignal.any([signal, limit]), began = performance.now()
    const ask = async (content: string, extras: Extras, first?: (ms: number) => void): Promise<Answer> => {
      const start = performance.now()
      let told = false
      try { const a = await rig.chat([{ role: 'user', content }], both, () => { if (!told) { told = true; first?.(performance.now() - start) } }, { exact: true, ...extras }); if (a.stats.dark) throw new Error('The screen was off, and then many laptops are much slower. Measure again while it is on.'); return a } catch (e) {
        if (limit.aborted && !signal.aborted) throw new Error('It was too slow to be measured.', { cause: e })
        throw e
      }
    }
    // The first answer after loading reads the model from the disk, so it says little about the next ones.
    const warm = await ask('Write one paragraph about the sea.', { room: 48 })
    const now = size ?? { lines: Math.round(Math.min(LINES, Math.max(40, (readsPerSecond * READ_S) / 16))), words: Math.round(Math.min(200, Math.max(32, warm.stats.writePerSecond * WRITE_S))), tasks: 0 }
    const text = longText(now.lines), all = tasks(now.lines)
    let firstWordMs = 0
    const { stats } = await ask(`${text}\n\nWrite a short story of about 200 words about these boxes.`, { room: now.words }, (ms) => { firstWordMs = ms })
    const wrong: string[] = []
    let done = 0
    for (const t of all.slice(0, limits.short ? 0 : now.tasks || all.length)) {
      if (!size && done >= LEAST_TASKS && performance.now() - began > (limits.workMs ?? WORK_MS)) break
      if (!t.ok(await ask(t.long ? `${text}\n\n${t.ask}` : t.ask, { room: 120, ...(t.tools ? { tools: t.tools } : {}) }))) wrong.push(t.name)
      done++
    }
    look()
    return { numbers: { firstWordMs: Math.round(firstWordMs), read: stats.readPerSecond, write: stats.writePerSecond, lowestRam, hottest, right: done - wrong.length, tasks: done, wrong }, size: { ...now, tasks: done } }
  } finally { clearInterval(eye) }
}

/** The winner for an answer with 3000 input tokens and 500 output tokens. */
export function raceWinner(usual: Pick<EngineRace['usual'], 'read' | 'write'>, other: Pick<EngineRace['other'], 'read' | 'write'>): EngineRace['better'] {
  const seconds = ({ read, write }: typeof usual): number => 3000 / read + 500 / write
  const a = seconds(usual), b = seconds(other)
  if (a <= b * 0.9) return 'llama.cpp'
  if (b <= a * 0.9) return 'ik_llama.cpp'
  return null
}

/** What counts as nothing even when two runs of the same thing agree by luck: a share of the number, or a fixed amount. */
const LEAST: Record<NumberKind, (n: number) => number> = { firstWordMs: (n) => Math.max(n * 0.07, 40), read: (n) => n * 0.05, write: (n) => n * 0.05, lowestRam: () => 0.4e9, hottest: () => 2, right: () => 0 }
const MORE_IS_BETTER: Record<NumberKind, boolean> = { firstWordMs: false, read: true, write: true, lowestRam: true, hottest: false, right: true }

/** Compares b with the two runs of a around it. The second run of a finds a warm disk and a warm card, as b did, so what a does by itself is the noise. */
export function compare([a, b, again]: [Numbers, Numbers, Numbers]): Compared[] {
  return (Object.keys(LEAST) as NumberKind[]).map((kind): Compared => {
    const x = a[kind], y = again[kind], after = b[kind]
    // A number that couldn't be read is no number.
    const there = (n: number | null): n is number => n !== null && Number.isFinite(n) && (kind === 'right' || n > 0)
    if (!there(x) || !there(y) || !there(after)) return { kind, before: there(x) && there(y) ? (x + y) / 2 : null, after: there(after) ? after : null, verdict: 'unknown', noise: 0 }
    const before = (x + y) / 2, noise = Math.max(Math.abs(x - y), LEAST[kind](before)), far = after - before
    // Inside what a itself did it is always the same, also when one of its runs was an accident.
    const same = kind === 'right' ? after >= Math.min(x, y) && after <= Math.max(x, y) : Math.abs(far) <= noise
    return { kind, before, after, noise, verdict: same ? 'same' : far > 0 === MORE_IS_BETTER[kind] ? 'better' : 'worse' }
  })
}

const speed = (n: number): string => (n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toFixed(1).replace(/\.0$/, ''))
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} seconds`
const said = (kind: NumberKind, n: number): string => (kind === 'lowestRam' ? bytes(n) : kind === 'hottest' ? `${Math.round(n)} °C` : kind === 'firstWordMs' ? seconds(n) : kind === 'right' ? String(n) : speed(n))
/** In words, for the user: first what is better, then what is worse, and always whether the answers got worse. */
export function tell(all: Compared[], tasks: number): string {
  const line = ({ kind, before, after, verdict }: Compared): string => {
    const good = verdict === 'better', x = said(kind, before!), y = said(kind, after!), share = before ? Math.round(Math.abs(after! / before - 1) * 100) : 0
    switch (kind) {
      case 'write': return `Writes ${share}% ${good ? 'faster' : 'slower'}: ${y} tokens per second instead of ${x}.`
      case 'read': return `Reads ${share}% ${good ? 'faster' : 'slower'}: ${y} tokens per second instead of ${x}.`
      case 'firstWordMs': return `The first word comes ${good ? 'sooner' : 'later'}: after ${y} instead of ${x}.`
      case 'lowestRam': return `${good ? 'More' : 'Less'} RAM stays free: ${y} instead of ${x}.`
      case 'hottest': return `The card stays ${good ? 'cooler' : 'hotter'}: ${y} instead of ${x}.`
      case 'right': return `${good ? 'More' : 'Fewer'} of the ${tasks} small tasks were right: ${y} instead of ${x}.`
    }
  }
  const told = [...all.filter((c) => c.verdict === 'better'), ...all.filter((c) => c.verdict === 'worse')].map(line)
  const wide = all.some((c) => (c.kind === 'read' || c.kind === 'write') && c.before && c.noise / c.before > 0.25)
  if (!told.length) told.push('No difference that is larger than the noise.')
  else if (all.some((c) => c.verdict === 'same')) told.push('Everything else is the same within the noise.')
  if (wide) told.push('Two runs with the same settings lay far apart, so other programs may have been busy. Measure again to be sure.')
  return told.join(' ')
}
export const alone = (n: Numbers): string => `Writes ${speed(n.write)} and reads ${speed(n.read)} tokens per second. The first word came after ${seconds(n.firstWordMs)}, and ${n.right} of ${n.tasks} small tasks were right.`
