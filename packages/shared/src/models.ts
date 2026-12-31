import type { GpuVendor, Os } from './hardware.ts'

export type TaskKind = 'chat' | 'code' | 'reasoning' | 'long-reading' | 'small-jobs' | 'pictures' | 'tools' | 'writing' | 'voice'
/** How much a model may think before it answers. A model lists the ones it really has. `short` is a moment of thought, for work with tools. */
export type Effort = 'off' | 'short' | 'low' | 'high' | 'max'
/** All of them, from the least to the most. */
export const EFFORTS: readonly Effort[] = ['off', 'short', 'low', 'high', 'max']
/** The level a new chat begins with: a little thinking, as far as this model can. */
export const firstEffort = (efforts: readonly Effort[]): Effort => efforts.findLast((e) => EFFORTS.indexOf(e) <= EFFORTS.indexOf('low')) ?? efforts[0] ?? 'off'

/** The kind of helper that guesses words ahead. The engine has to be told which one it is. */
export type DraftKind = 'mtp' | 'dflash' | 'dflash2'
export interface DraftPlan { kind: DraftKind; /** How many tokens it guesses in one go. */ tokens: number; /** It stops guessing when it is less sure than this, from 0 to 1. */ sure?: number }

export type FileRole = 'weights' | 'vision' | 'draft'
export interface RemoteFile {
  /** File name on disk. */
  name: string
  url: string
  bytes: number
  /** Lower case hex. A file without a known sum can't be offered in the store. */
  sha256: string
  role: FileRole
}
export interface Sampling { temperature: number; top_p?: number; top_k?: number; min_p?: number; presence_penalty?: number }

/** One downloadable model at one precision. */
export interface ModelSpec {
  id: string
  name: string
  maker: string
  summary: string
  /** What it is good at, best first. */
  strengths: TaskKind[]
  license: { name: string; url: string; commercialUse: boolean }
  source: { repo: string; revision: string; url: string }
  quant: string
  files: RemoteFile[]
  paramsB: number
  /** Parameters used per token. Smaller than paramsB for a mixture of experts. */
  activeParamsB: number
  /** How the weights split, so the tuner can place them. Bytes add up to the size of the weights file(s). */
  layout: {
    layers: number
    /** Parts a mixture of experts uses in turns: they can live in RAM. 0 for an ordinary model. */
    expertBytes: number
    /** Big lookup tables that are read rarely and can stay on the disk. 0 when there are none. */
    lookupBytes: number
    /** Everything else: read for every token, belongs on the card first. */
    denseBytes: number
    /** The part of `denseBytes` that only looks up words. The engine keeps it in RAM, also when the rest is on the card. Left out when the model uses the same table to write, because then it goes on the card too. */
    wordBytes?: number
  }
  contextMax: number
  /** Context memory per token at full (16-bit) precision, plus a fixed part. */
  kvBytesPerToken: number
  kvFixedBytes: number
  efforts: Effort[]
  defaultEffort: Effort
  /** The most it may think at a level, in tokens, where that differs from the usual. */
  think?: Partial<Record<Effort, number>>
  pictures: boolean
  tools: boolean
  /** Has a built-in or separate draft head, which speeds up writing. */
  drafts: 'built-in' | 'file' | 'none'
  /** Which kind of draft head, and how far it guesses. Left out for the usual one. */
  draft?: DraftPlan
  /** Size of the separate draft file. */
  draftBytes?: number
  sampling: { thinking: Sampling; plain: Sampling }
  /** Day the entry was checked against its source. */
  checkedAt: string
  useHere?: string
}

/** A model file that is on this computer: downloaded by the app or added by the user. */
export interface InstalledModel {
  id: string
  /** The catalogue entry it matches, or null for the user's own file. */
  specId: string | null
  name: string
  files: { path: string; bytes: number; role: FileRole; /** Only for a draft file. */ draft?: DraftKind }[]
  bytes: number
  /** Facts read from the file itself. */
  facts: GgufFacts
  /** The app downloaded the files itself, so it may delete them. Files the user added are never deleted. */
  downloaded: boolean
  addedAt: string
  /** Required before an unfamiliar model can be offered for chats. */
  chatCheck?: { state: 'pending' | 'failed'; engineId?: string; targetEngineId?: string; problem?: string }
  chatVerifiedBy?: string
  useHere?: string
  /** Where the app fetched it, with the sum of each file, so a newer one can be told from the same one. */
  source?: { repo: string; revision: string; sums: Record<string, string> }
}
export interface GgufFacts {
  arch: string
  name: string | null
  quant: string | null
  paramsB: number | null
  layers: number | null
  contextMax: number | null
  expertCount: number
  layout: ModelSpec['layout'] | null
  kvBytesPerToken: number | null
  /** Context memory that doesn't grow with the window. null when unsure. */
  kvFixedBytes: number | null
  hasChatTemplate: boolean
  drafts: boolean
}

/** llama.cpp runs every model. ik_llama.cpp, a relative of it, can be chosen for models that are larger than the card. */
export type EngineName = 'llama.cpp' | 'ik_llama.cpp'
export type EngineBackend = 'cuda' | 'vulkan' | 'metal' | 'rocm' | 'sycl' | 'cpu'
/** One build of an engine that can be downloaded and run as a separate program. */
export interface EngineBuild {
  id: string
  engine: EngineName
  version: string
  os: Os
  arch: 'x64' | 'arm64'
  backend: EngineBackend
  /** Cards this build helps. Empty for the processor-only build. */
  vendors: GpuVendor[]
  files: Omit<RemoteFile, 'role'>[]
  useHere?: string
}
export interface InstalledEngine { id: string; engine: string; version: string; backend: EngineBackend; folder: string; program: string; families?: string[]; staged?: true; bundled?: true }

export interface EngineReleaseFile {
  id: string
  name: string
  bytes: number
  date: string
  publisher: string
  repository: string
  version: string
  url: string
  sha256: string | null
  fit: 'matches' | 'unknown'
}

export type AddEngineResult = InstalledEngine
  | { kind: 'releases'; files: EngineReleaseFile[]; nextPage: number | null; engine?: never }
  | { kind: 'confirm'; token: string; file: EngineReleaseFile; warning: string; engine?: never }

export type ModelCompatibility =
  | { state: 'yes' | 'maybe' | 'no' }
  | { state: 'newer'; engineId: string; version: string; bytes: number }

export type EngineUpdates = 'ask' | 'self' | 'never'
export interface EngineUpdate {
  id: string
  engine: string
  version: string | null
  newest: { id: string; version: string; date: string; bytes: number } | null
  back: { id: string; version: string } | null
  useHere: string
  problem?: string
}
