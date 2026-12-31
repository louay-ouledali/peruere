import type { DraftKind, DraftPlan, Effort, EngineBackend, GgufFacts, InstalledModel, Sampling, Tuning } from '@app/shared'
import { EFFORTS, thinkTokens, type Think } from '@app/shared'
import type { Placed } from '../tuning/place.ts'
import type { ModelSpec } from '@app/shared'

export interface LaunchPlan { /** RAM that is free now, in bytes. */ free?: number; model: InstalledModel; tuning: Tuning; placed: Placed; backend: EngineBackend; experts: boolean; drafts: GgufFacts['drafts']; /** The kind of draft head and how far it guesses. */ draft?: DraftPlan; port: number; /** Size of the part of the memory that can't be cut back, see `copies`. */ fixedBytes: number; pictures?: boolean; /** Where the engine may keep what it has read. */ keepIn?: string }

/** Command line for llama-server. The key travels in the environment, so it never shows in the list of running programs. */
export function launchArgs({ model, tuning: t, placed, backend, experts, drafts, draft: plan, port, fixedBytes, pictures, keepIn, free }: LaunchPlan): string[] {
  const weights = model.files.filter((f) => f.role === 'weights').sort((a, b) => a.path.localeCompare(b.path))[0]
  if (!weights) throw new Error('The model file is missing.')
  const draft = model.files.find((f) => f.role === 'draft')
  const a = ['-m', weights.path, '-c', String(t.contextTokens), '-np', '1', '--jinja', '--host', '127.0.0.1', '--port', String(port), '--no-webui', '--offline', '-cram', String(aside(placed, free)), '-ctxcp', String(copies(fixedBytes)), '-cms', String(APART), '-b', String(t.batchTokens < 512 ? 1_024 : t.batchTokens), '-ub', String(t.batchTokens)]
  if (keepIn) a.push('--slot-save-path', keepIn)
  if (t.threads !== 'auto') a.push('-t', String(t.threads))
  if (t.kvPrecision !== 'f16') a.push('-ctk', `${t.kvPrecision}_0`, '-ctv', `${t.kvPrecision}_0`)
  // Memory-mapped files are the only mode that never locks RAM for good. The other modes ran out of pinned memory in our tests.
  a.push('-lm', 'mmap')
  if (placed.placement === 'processor' || backend === 'cpu') a.push('-ngl', '0')
  else {
    a.push('-fa', 'on')
    if (experts && placed.placement === 'split') {
      if (backend === 'cuda' && t.expertsInRam === 'auto') a.push('--moe-cache-fit', '--moe-cache-cpu-share', '0.9')
      else a.push('-ngl', '99', '-ncmoe', String(placed.expertLayersInRam), '-fit', 'off')
    } else a.push('-ngl', placed.placement === 'card' ? '99' : String(placed.gpuLayers), '-fit', 'off')
  }
  if (t.drafts && (draft || drafts)) {
    const { kind, tokens, sure } = plan ?? DRAFTS[draft?.draft ?? 'mtp']
    a.push(...(draft ? ['-md', draft.path] : []), '--spec-type', `draft-${kind}`, '--spec-draft-n-max', String(tokens), ...(draft && kind !== 'mtp' && placed.placement === 'card' ? ['-ngld', '99'] : []), ...(sure === undefined ? [] : ['--spec-draft-p-min', String(sure)]))
  }
  const eyes = pictures && model.files.find((f) => f.role === 'vision')
  if (eyes) a.push('--mmproj', eyes.path, ...(roomToSee(placed, eyes.bytes, backend) ? [] : ['--no-mmproj-offload']))
  return a
}

/** How far each kind guesses when the model says nothing about it. */
const DRAFTS: Record<DraftKind, DraftPlan> = { mtp: { kind: 'mtp', tokens: 2 }, dflash: { kind: 'dflash', tokens: 4 }, dflash2: { kind: 'dflash2', tokens: 4 } }

/** Whether and how deep a small model guesses ahead, as one word. Speeds measured one way say nothing about the other. */
export function guessedBy(args: string[]): string {
  const at = args.indexOf('--spec-type'), deep = args.indexOf('--spec-draft-n-max'), other = /^(\w+):n_max=(\d+)/.exec(args[at + 1] ?? '')
  return at < 0 ? 'none' : other ? `${other[1]}-${other[2]}` : `${args[at + 1]!.replace(/^draft-/, '')}-${args[deep + 1]}`
}
/** The same for a model that is not loaded: how it would be started with these settings. */
export function guessOf(m: { drafts: ModelSpec['drafts']; draft?: DraftPlan | undefined }, t: Pick<Tuning, 'drafts'>): string {
  if (!t.drafts || m.drafts === 'none') return 'none'
  const { kind, tokens } = m.draft ?? DRAFTS.mtp
  return `${kind}-${tokens}`
}

/** Options whose value is a word that a version of the engine has to know as well. */
const WORDS = new Set(['-lm', '--spec-type', '-fa'])
/** What of a command line this version of the engine doesn't know, by its own help text. A newer one may have renamed or dropped something. */
export function lacking(args: string[], help: string, words: ReadonlySet<string> = WORDS): string[] {
  const has = (word: string): boolean => new RegExp(`(?<![\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(help)
  return [...new Set(args.flatMap((a, i) => (/^--?[a-z]/.test(a) && !has(a) ? [a] : words.has(args[i - 1] ?? '') && !has(a) ? [`${args[i - 1]} ${a}`] : [])))]
}

/**
 * Many models can't forget the end of a conversation, so the engine keeps copies of an earlier state in RAM to go back to.
 * It would keep 32, which grew to 10 GB with one of our models. Three do the same work in a conversation that only grows, and more are kept while they stay below about 1 GB.
 */
export function copies(fixedBytes: number): number { return Math.max(3, Math.min(16, Math.round(1e9 / Math.max(1, fixedBytes)))) }

/**
 * So many tokens lie between two copies at least. By itself the engine keeps 8,192 between them, so a small change in what was said before made a model with a sliding window read
 * everything anew: 7,000 to 16,000 tokens at a time, seen in real chats. It can go back about this far without a copy.
 */
export const APART = 2_048
/** Room in RAM for chats that are put aside while another one is open, in MiB. A chat of 16,000 tokens with a 12B model needs a little over one GB. A model that lives in RAM itself gets less. */
export function aside({ placement, ramRoom }: Pick<Placed, 'placement' | 'ramRoom'>, free = Infinity): number {
  const most = placement === 'card' && ramRoom >= 12e9 ? 3_072 : placement === 'card' && ramRoom >= 8e9 ? 2_048 : 1_024
  // Never more than a quarter of what is free when it starts: the other programs need the rest.
  return Math.max(256, Math.min(most, Math.floor(free / 4 / 2 ** 20 / 256) * 256))
}

/**
 * The part that sees works much faster on the card. It goes there only when the model is there too and about twice its size and 1 GB more stay free:
 * the plan for the memory doesn't know of it, and a full card is slower than none.
 */
export function roomToSee({ placement, cardRoom, memory: m }: Placed, bytes: number, backend: EngineBackend): boolean {
  return backend !== 'cpu' && placement === 'card' && cardRoom - m.modelOnCard - m.contextOnCard - m.workOnCard > bytes * 2 + 1e9
}

/** The level a model really has: the one asked for, or the nearest below it. */
export const levelFor = (effort: Effort, efforts: readonly Effort[]): Effort => (efforts.includes(effort) ? effort : efforts.findLast((e) => EFFORTS.indexOf(e) <= EFFORTS.indexOf(effort)) ?? efforts[0] ?? 'off')
export const TIME_TO_ANSWER = '\n\nTime to answer now.\n', ENOUGH_TO_ACT = '\n\nI have enough to act now.\n'

/**
 * The part of a request that sets how much the model thinks. The budget is a hard stop, so the waits shown to the user hold.
 * With tools, words that were used before are no longer punished: a call has to repeat names and paths exactly.
 */
export function effortBody(effort: Effort, { efforts, think }: { efforts: Effort[]; think?: Think }, sampling: { thinking: Sampling; plain: Sampling }, { most, tools }: { /** The most it may think, in tokens. */ most?: number; tools?: boolean } = {}): Record<string, unknown> {
  const level = levelFor(effort, efforts), calm = (s: Sampling): Sampling => (tools && s.presence_penalty ? { ...s, presence_penalty: 0 } : s)
  if (level === 'off') return { chat_template_kwargs: { enable_thinking: false }, reasoning_effort: 'none', ...calm(sampling.plain) }
  const graded = efforts.filter((e) => e !== 'off' && e !== 'short').length > 1
  return {
    chat_template_kwargs: { enable_thinking: true }, thinking_budget_tokens: most ?? thinkTokens(level, think), reasoning_budget_message: level === 'short' ? ENOUGH_TO_ACT : TIME_TO_ANSWER,
    ...(graded ? { reasoning_effort: level === 'max' ? 'xhigh' : level === 'short' ? 'low' : level } : {}), ...calm(sampling.thinking),
  }
}

/** Upper limit of an answer: the thinking allowed plus a long answer, inside what is left of the window. */
export function answerLimit(thinking: number, left: number, room = 8_192): number {
  return Math.max(256, Math.min(left - 64, thinking + room))
}
