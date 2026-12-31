import type { Effort, EngineBackend, EngineName } from './models.ts'

/** What matters to the user. It sets the longest wait they accept for a first answer. */
export type Patience = 'fast' | 'balanced' | 'patient'
export const WAIT_LIMIT_S: Record<Patience, number> = { fast: 120, balanced: 600, patient: Number.POSITIVE_INFINITY }
/** Tokens a model may spend thinking at each level, unless the model says otherwise. */
export const THINK_TOKENS: Record<Effort, number> = { off: 0, short: 512, low: 2_000, high: 16_000, max: 48_000 }
export type Think = Partial<Record<Effort, number>>
export const thinkTokens = (effort: Effort, own?: Think): number => own?.[effort] ?? THINK_TOKENS[effort]
/** The user's own limit for a thought: seconds, null for none, or `usual`, which nobody chose. That one is five minutes, and leaves alone who picks the longest level by hand. */
export type ThinkSeconds = number | null | 'usual'
export const USUAL_SECONDS = 300
export const secondsFor = (effort: Effort, set: ThinkSeconds | undefined): number | null => (set === 'usual' ? (effort === 'max' ? null : USUAL_SECONDS) : set ?? null)
/** The same with the user's own limit in seconds: half as much again as this computer writes in that time, so a thought that is nearly done can end. */
export const thinkRoom = (effort: Effort, o: { think?: Think; seconds?: number | null; write?: number | null }): number => {
  const most = thinkTokens(effort, o.think)
  return o.seconds && o.write ? Math.min(most, Math.max(64, Math.round(o.seconds * o.write * 1.5))) : most
}
export const ANSWER_TOKENS = 1_000
export const CONTEXT_STEPS = [8_192, 16_384, 32_768, 65_536, 131_072, 262_144] as const

/** Every switch the user can flip. The tuner proposes values, the user has the last word. */
export interface Tuning {
  contextTokens: number
  /** Layers on the card: a number, or 'auto'. */
  gpuLayers: number | 'auto'
  /** Expert parts kept in RAM: number of layers, or 'auto'. Only for a mixture of experts. */
  expertsInRam: number | 'auto'
  /** Hard limit on the engine's share of RAM, so other programs keep working. null = no limit. */
  ramLimitBytes: number | null
  kvPrecision: 'f16' | 'q8' | 'q4'
  drafts: boolean
  batchTokens: number
  threads: number | 'auto'
  backend: EngineBackend | 'auto'
  /** Which engine runs the model. auto is llama.cpp. */
  engine: 'auto' | EngineName
}

/** Where the bytes go, for the memory bars. */
export interface MemoryUse { modelOnCard: number; contextOnCard: number; workOnCard: number; modelInRam: number; contextInRam: number; onDisk: number }
export interface Speed {
  /** Tokens per second. */
  read: number
  write: number
  /** 'measured' only after a test on this very computer. */
  from: 'measured' | 'estimated'
}
/** The same model with both engines on this computer, one after the other. Speeds are tokens per second. */
export interface EngineRace {
  modelId: string
  at: string
  usual: { version: string; engineId?: string; read: number; write: number }
  other: { version: string; engineId?: string; read: number; write: number }
  /** null means about the same. */
  better: EngineName | null
  /** The user saw the hint under the chat and wants no more of it. */
  told?: true
}

export type Placement = 'card' | 'split' | 'processor' | 'none'

export interface Fit {
  modelId: string
  placement: Placement
  tuning: Tuning
  memory: MemoryUse
  speed: Speed
  /** Plain sentence for the user: how it will run and what they give up. */
  summary: string
}

export type LockState = 'open' | 'slow' | 'no-memory' | 'no-room'
export interface LockCell {
  effort: Effort
  contextTokens: number
  /** open: usable. slow: over the accepted wait. no-memory: doesn't fit the computer. no-room: the thinking alone fills the window. */
  state: LockState
  /** Longest wait for a first answer with a full window, in seconds. null when it can't run. */
  seconds: number | null
  /** For a paid model: the most a first answer can cost with a full window, in dollars. */
  usd?: number | null
  /** Why it's locked and the way out, in one or two plain sentences. '' when open. */
  reason: string
}
export interface LockGrid { /** The most this model may think at a level, where that differs from the usual. */ think?: Think; /** What the cells show instead of the longest wait: money, or nothing when neither is known. */ measure?: 'cost' | 'none'; modelId: string; patience: Patience; overload: boolean; efforts: Effort[]; contexts: number[]; cells: LockCell[]; /** Only for a group: how many of its models can take over at each window. */ holds?: { contextTokens: number; members: number }[] }

export interface Suggestion { specId: string; /** `default` answers first, `strong` takes what is hard. */ role: 'default' | 'strong' | 'pictures'; preselected: boolean; fit: Fit; why: string }
