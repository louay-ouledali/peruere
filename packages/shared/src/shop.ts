import type { StoreCardState } from './chat-store.ts'
import type { GgufFacts, InstalledModel, ModelCompatibility, RemoteFile } from './models.ts'
import type { Fit, LockGrid, Placement } from './tuning.ts'

/** A model found on Hugging Face. Unlike the models of the app's own list, nobody checked it for this app. */
export interface ShopModel {
  /** Owner and name, such as someone/Some-Model-GGUF. */
  repo: string
  name: string
  /** Who put the files there. */
  by: string
  /** The app's own list takes files from the same people. Everyone else is unknown, which says nothing bad about them. */
  known: boolean
  downloads: number
  likes: number
  updatedAt: string | null
  license: { name: string; url: string; /** null when the licence doesn't say it clearly. */ commercialUse: boolean | null } | null
  /** The files are only handed out after signing in there, so the app can't fetch them. */
  gated: boolean
  url: string
  useHere?: string
}
/** One size of a model. Smaller files are quicker and need less memory, larger ones keep more of the quality. */
export interface ShopOption {
  id: string
  quant: string
  bytes: number
  files: RemoteFile[]
  /** null when the head of the file can't be read. */
  facts: GgufFacts | null
  compatibility?: ModelCompatibility
  useHere?: string
  /** How it would run on this computer. null when that can't be worked out, with the reason in `problem`. */
  fit: Fit | null
  /** Why it can't be downloaded or judged, in one plain sentence. */
  problem?: string
  installed: boolean
  /** The id its download has, so a download that began before a restart is found again. */
  downloadId: string
}
export interface ShopDetails extends ShopModel {
  /** The exact state of the place it was read from, so a file can't change behind the app's back. */
  revision: string
  pictures: boolean
  options: ShopOption[]
  /** The option the app would take on this computer. null when none runs well. */
  best: string | null
}

/** What the licence means, in plain words: free for everything, with conditions, or not known. */
export type Freedom = 'free' | 'conditions' | 'unknown'
/** Somebody took a model of others and made another one of it. */
export type Changed = 'uncensored' | 'merged' | 'distilled' | 'trained further'
/** Where it would run. `unknown`: nobody can say it before the head of the file was read, or the app doesn't know this kind. */
export type RunsOn = Placement | 'unknown'
/** The numbers of a model for this computer. A null is a number that isn't known, and never a guess. */
export interface ShopNumbers {
  /** What has to be fetched. */
  bytes: number
  /** Seconds for the download, from the measured speed of the line. null before anything was fetched here. */
  downloadS: number | null
  runs: RunsOn
  /** Tokens a second, and seconds to the first word of an answer to a message of about 500 tokens. */
  write: number | null
  firstWordS: number | null
  card: number | null
  ram: number | null
  /** `rough`: only from the size in the name. `estimated`: worked out from the file. `measured`: on this computer. */
  from: 'rough' | 'estimated' | 'measured'
}
/** One model, however many people put its files there. */
export interface ShopCard {
  /** The same for every upload of this model. */
  key: string
  name: string
  /** Who made the model, and who packed the files that would be taken. */
  maker: string
  by: string
  repo: string
  url: string
  /** The files come from the maker or from somebody well known for it. */
  trusted: boolean
  /** How many places have it. */
  places: number
  createdAt: string | null
  updatedAt: string | null
  downloads: number
  likes: number
  paramsB: number | null
  contextMax: number | null
  arch: string | null
  /** Whether the engine of this app can start it. null when that isn't known yet. */
  starts: boolean | null
  compatibility?: ModelCompatibility
  good: ShopWork[]
  languages: string[]
  license: ShopModel['license']
  freedom: Freedom
  gated: boolean
  changed?: Changed
  /** The name says one family and the file another. One sentence for the user. */
  clash?: string
  numbers: ShopNumbers | null
  installed: boolean
  /** Why it stands in a row, in a few words. */
  why?: string
  useHere?: string
}
export type ShopWork = 'talk' | 'code' | 'pictures' | 'tools' | 'small'
export interface ShopRow { id: 'fits' | 'new' | 'used'; title: string; cards: ShopCard[] }
/** A newer one of a model that is here. Nothing is ever exchanged by itself. */
export interface ShopNewer { modelId: string; name: string; what: 'file' | 'model'; card: ShopCard }
export interface ModelNews { id: string; repo: string; name: string; says: string }
export interface ShopFront {
  /** When Hugging Face was asked the last time. null: never. */
  at: string | null
  rows: ShopRow[]
  newer: ShopNewer[]
  looking: boolean
  /** Why the last look brought nothing. The old list stays. */
  problem?: string
}
export type ShopOrder = 'right' | 'new' | 'used' | 'small'
export interface ShopFilters {
  work?: ShopWork
  /** The most bytes to download. */
  most?: number
  card?: boolean
  well?: boolean
  free?: boolean
  maker?: string
  /** Two letters, such as de. */
  language?: string
  /** Not older than so many days. */
  days?: number
  /** Such as Q4_K_M. */
  quant?: string
  /** Show changed copies too. */
  changed?: boolean
  order?: ShopOrder
}
export interface ShopFound { notice?: string; cards: ShopCard[]; /** Hand it back to see more. null at the end. */ next: string | null }
/** Everything about one model. The words of the maker are plain text. */
export interface ShopPage extends ShopDetails {
  card: ShopCard
  numbers: Record<string, ShopNumbers>
  /** What the maker writes, as text only. '' when there is nothing. */
  words: string
  parts: { draft: boolean; eyes: boolean }
  /** What is known from tests, each with its source. */
  tested: { text: string; source: string }[]
}
/** What a precision costs in quality, in words. */
export function lossOf(quant: string): string {
  if (/^(B?F16|F32)$/.test(quant)) return 'Original quality'
  const bits = Number(/Q(\d+)/.exec(quant)?.[1])
  return bits >= 8 ? 'Practically the original' : bits >= 6 ? 'Hardly any loss' : bits === 5 ? 'Very little loss' : bits === 4 ? 'Little loss, the usual choice' : bits === 3 ? 'Some loss' : bits > 0 ? 'Clear loss, for little memory' : /FP4/.test(quant) ? 'Little loss' : ''
}

/** Programs whose models can be used here too. */
export type OtherProgram = 'ollama' | 'lmstudio' | 'jan' | 'gpt4all' | 'huggingface' | 'llamacpp'
export interface FoundModel {
  id: string
  program: OtherProgram
  name: string
  bytes: number
  arch: string | null
  quant: string | null
  contextMax: number | null
  pictures: boolean
  /** Why it can't be used, or what to know before. */
  problem?: string
  warning?: string
  /** A second name for the same file is possible: it lies on the same disk. */
  canLink: boolean
  here: boolean
}
/** `there`: used where it is. `link`: a second name for the same file, which takes no room. `copy`: a file of its own. */
export type BringWay = 'there' | 'link' | 'copy'
export interface ShopApi {
  'shop.card': { in: { sessionId: string; callId: string; id: string }; out: StoreCardState }
  'shop.card.open': { in: { sessionId: string; callId: string; id: string }; out: void }
  'shop.card.get': { in: { sessionId: string; callId: string; id: string }; out: void }
  'shop.card.draw': { in: { sessionId: string; callId: string; id: string }; out: void }
  'shop.search': { in: { text: string; sort?: 'popular' | 'new' }; out: ShopModel[] }
  'shop.look': { in: { repo: string }; out: ShopDetails }
  /** Which efforts and windows this computer could open for this size. */
  'shop.locks': { in: { repo: string; option: string }; out: LockGrid }
  /** What was there last time, at once. A look at Hugging Face begins when the last one is older than 15 minutes. */
  'shop.front': { in: { again?: boolean }; out: ShopFront }
  /** New models worth telling about. Looked at once a day at most, and empty while the web is off. */
  'shop.news': { in: void; out: ModelNews[] }
  'shop.find': { in: { text: string; filters?: ShopFilters; next?: string }; out: ShopFound }
  'shop.page': { in: { repo: string }; out: ShopPage }
  /** Looks for models of one other program in its known places. Only after a click. */
  'bring.look': { in: { program: OtherProgram }; out: FoundModel[] }
  'bring.take': { in: { id: string; way: BringWay }; out: InstalledModel }
}
export interface ShopPush { 'shop.front': ShopFront; 'shop.cards': { what: 'pictures' | 'voices' } }
