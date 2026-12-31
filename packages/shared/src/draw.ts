import type { ChatFile } from './files.ts'

/** Pictures made on this computer, by a program and a model of their own. Nothing of it goes out, except the downloads. */

/** Compatibility with existing windows. New consumers use recipe IDs and sizes from the model. */
export type DrawKind = keyof typeof DRAW_SIZES
export interface DrawOfferFile { id: string; name: string; bytes: number; fits?: 'yes' | 'no' | 'unknown' }
export interface DrawModel {
  files?: DrawOfferFile[]
  id: string; name: string; kind: DrawKind; bytes: number
  /** Recipe ID. Null means the installed program needs a newer recipe. */
  recipe?: string | null
  repo?: string
  page?: string
  sizes?: Record<DrawShape, [number, number]>
  defaults?: { steps: number; guidance: number }
  finer?: { seconds: number | null; card: number | null; ram: number | null; fits: NonNullable<DrawModel['needs']>['fits'] }
  faces?: boolean
  measuredAt?: { width: number; height: number }
  lora?: boolean
  gated?: boolean
  unavailable?: string
  downloads?: number
  recommended?: 'anime' | '12gb'
  parts?: { role: string; name: string; bytes: number; here: boolean; canFetch?: boolean; license?: { name: string; url: string } }[]
  /** One sentence about it. */
  about: string
  /** Who made it, and the name of their logo where the app has one. */
  maker?: { name: string; logo?: string }
  /** What it is good for, in two or three words each. */
  good?: string[]
  /** Pictures made with it, as addresses the window may load. */
  pictures?: string[]
  /** How it likes to be asked: in single words with commas, or in whole sentences. */
  asks?: 'tags' | 'sentences'
  /** What it needs on this computer. Bytes, and seconds for one picture. `measured`: on this computer, else worked out. null: not known. */
  needs?: { disk: number; card: number | null; ram: number | null; seconds: number | null; measured: boolean; fits: 'yes' | 'slow' | 'no' | null }
  /** Where its rules stand, for models the app offers. */
  license?: { name: string; url: string }
  state: 'missing' | 'coming' | 'here'
  /** The user brought it. The app never deletes such a file. */
  own?: true
}
/** A small addition to a model: a style, a person, a thing. */
export interface Lora {
  id: string; name: string; kind: DrawKind | null; recipe?: string | null; bytes: number
  words: string[]
  unavailable?: string; format?: 'gguf' | 'safetensors'
  about?: string; pictures?: string[]; terms?: LoraOffer['terms']; fileName?: string
  from?: { id: string; url: string; license: string }
}
export interface LoraOffer {
  files?: DrawOfferFile[]
  id: string; name: string; by: string; kind: string; bytes: number; words: string[]; downloads: number
  license: { name: string; url: string }; picture: boolean
  fileName?: string; repo?: string; about?: string; pictures?: string[]; gated?: boolean
  terms?: 'free' | 'with rules' | 'not for earning money'
  fits?: 'yes' | 'no' | 'unknown'
  /** Why it can't be got as a LoRA, once it was opened. */
  problem?: string
  /** It is a whole model: the picture model to get instead. */
  model?: string
}
export type LoraSort = 'downloads' | 'createdAt' | 'likes'
export interface DrawPage<T> { offers: T[]; next: string | null; notice?: string }
export interface DrawWish {
  text: string
  /** What shouldn't be in it. */
  not?: string
  modelId: string
  width: number; height: number
  steps: number
  /** How closely it keeps to the words, 1 to 20. */
  guidance: number
  /** Use the installed runtime's high-resolution second pass. */
  finer?: boolean
  /** Preserve the composition and refine one detected face. */
  faces?: boolean
  /** The same number and the same words give the same picture. Missing: by chance. */
  seed?: number
  loras: { id: string; strength: number }[]
  /** A picture it begins with. `change`: how far it may go away from it, 0.1 to 1. */
  from?: { fileId: string; change: number }
}
export interface Drawn { id: string; at: string; file: ChatFile; wish: DrawWish & { seed: number }; model: string; seconds: number; size?: { width: number; height: number }; faceSeconds?: number }
export interface DrawNow { wish: DrawWish; /** What it does right now, in a few words. */ doing: string; step: number; of: number; /** A small first look, as a data address. */ look?: string; /** Pictures that are still to come after this one. */ left: number; /** The chat whose AI asked for it. */ sessionId?: string }
export interface DrawState {
  /** The program that draws. null: there is none for this computer. */
  program: { bytes: number; state: 'missing' | 'coming' | 'here'; version?: string; update?: { version: string; bytes: number }; staged?: string; updateProblem?: string; bundled?: true } | null
  /** What is being fetched, all of it together. */
  coming: { bytes: number; of: number; speed: number; state: 'running' | 'paused' | 'failed'; error?: string } | null
  models: DrawModel[]
  loras: Lora[]
  /** LoRAs of the shop that are on their way, by the id of the offer. */
  fetching: string[]
  now: DrawNow | null
  /** Why the last one didn't come. */
  problem: string | null
  drawn: Drawn[]
}
export type DrawShape = 'square' | 'wide' | 'tall'
/** Sizes for windows that predate drawing recipes. */
const LARGE: Record<DrawShape, [number, number]> = { square: [1_024, 1_024], wide: [1_216, 832], tall: [832, 1_216] }
const SMALL: Record<DrawShape, [number, number]> = { square: [512, 512], wide: [768, 512], tall: [512, 768] }
export const DRAW_SIZES = { sdxl: LARGE, sd1: SMALL, other: LARGE }
/** What gives a good picture without anybody choosing. */
export const DRAW_USUAL = { steps: 24, guidance: 6 } as const
export const DRAW_LIMITS = { text: 2_000, side: [256, 2_048], pixels: 1_600_000, steps: [1, 100], loras: 6, count: 4 } as const

export interface DrawApi {
  'draw.get': { in: void; out: DrawState }
  /** Fetches the model, and the program when it isn't there. */
  'draw.fetch': { in: { modelId: string; fileId?: string }; out: DrawState }
  'draw.pause': { in: { on: boolean }; out: DrawState }
  /** Gets the newer program for pictures that the last look found. */
  'draw.update': { in: void; out: DrawState }
  /** Ends the download and removes what had arrived. */
  'draw.cancel': { in: void; out: DrawState }
  /** Begins. The pictures come with the news. */
  'draw.make': { in: { wish: DrawWish; count: number }; out: DrawState }
  'draw.stop': { in: void; out: DrawState }
  /** What was described in the message box of a chat: the words and then the pictures stand in that chat. */
  'draw.say': { in: { sessionId: string; wish: DrawWish; count: number }; out: void }
  'draw.remove': { in: { id: string }; out: DrawState }
  /** The same picture as a file of a chat, so it can be sent there. */
  'draw.give': { in: { fileId: string; sessionId: string }; out: ChatFile }
  /** Copies a LoRA from this computer into the app. */
  'draw.lora': { in: { path: string }; out: Lora }
  /** Looks for LoRAs on the internet. Without words it shows the ones used most. */
  'draw.loras.find': { in: { kind: string; text: string }; out: LoraOffer[] }
  'draw.loras.page': { in: { modelId: string; text: string; sort?: LoraSort; next?: string }; out: DrawPage<LoraOffer> & { unlicensed: number } }
  'draw.models.page': { in: { text: string; next?: string }; out: DrawPage<DrawModel> }
  'draw.model.needs': { in: { id: string; width: number; height: number }; out: NonNullable<DrawModel['needs']> | null }
  'draw.program.update': { in: void; out: DrawState }
  'draw.model.wording': { in: { id: string; asks: 'tags' | 'sentences' | null }; out: DrawModel }
  /** The picture of an offer, as a data address. */
  'draw.loras.open': { in: { id: string; fileId?: string }; out: LoraOffer }
  'draw.models.open': { in: { id: string; fileId?: string }; out: DrawModel }
  'draw.models.look': { in: { id: string }; out: string | null }
  'draw.loras.look': { in: { id: string }; out: string | null }
  /** Fetches one that was found. */
  'draw.loras.get': { in: { id: string; fileId?: string }; out: DrawState }
  'draw.lora.remove': { in: { id: string }; out: DrawState }
  /** Uses a model file where it lies. */
  'draw.model': { in: { path: string }; out: DrawModel }
  /** Takes a model away. A file the app fetched is deleted, one of the user's own only leaves the list. */
  'draw.model.part': { in: { id: string; role: string; path: string }; out: DrawModel }
  'draw.model.remove': { in: { id: string }; out: DrawState }
}
export interface DrawPush { draw: DrawState }

/** What is said of picture weights that no recipe of the installed program knows. */
export const NEWER_PROGRAM = 'Needs a newer picture program.'
