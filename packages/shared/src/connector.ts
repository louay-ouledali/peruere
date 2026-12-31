import type { Group } from './groups.ts'
import type { Effort } from './models.ts'

/** The kinds of places a model can run at, besides the app's own engine. */
export type ConnectionKind = 'ollama' | 'ollama-cloud' | 'openrouter' | 'anthropic' | 'openai' | 'deepseek' | 'mistral' | 'custom' | 'company'
/** Where the words go: nowhere, to another computer in the same network, or to a company on the internet. */
export type Where = 'here' | 'network' | 'cloud'

export interface Provider {
  kind: ConnectionKind
  name: string
  /** One or two plain sentences: what it is and what it costs. */
  text: string
  address: string
  /** `needed`, or `maybe` when some servers want one. */
  key: 'needed' | 'maybe' | 'none'
  /** The page where the user makes a key. */
  keyPage: string | null
  /** The user can type another address. */
  ownAddress: boolean
  /** What the provider itself says about money. The rest is worked out from its prices. */
  reports: { cost: boolean; balance: boolean }
  /** Only for `custom`: addresses of well-known servers, so that nobody has to look them up. In capital letters: what the user has to put in. */
  known?: { name: string; address: string; keyPage: string }[]
}

/** Day the price lists in the app were read from the price pages of the providers. */
export const PRICES_CHECKED = '2026-12-25'
/** How the sentence begins that says the user's own limit for a month is reached. The window shows the way to it then. */
export const OVER_BUDGET = 'Your budget'
/** US dollars per million tokens. `cached` is input the provider still remembers, `kept` is input it stores for the next time. */
export interface Price { input: number; cached: number; kept?: number; output: number; /** Some providers charge more for a long request, from this many input tokens on. */ long?: { above: number; input: number; cached: number; kept?: number; output: number } }

/** A model of a connection. Its id starts with @ and the connection, so it never meets the id of a downloaded model. */
export interface ConnectedModel {
  id: string
  connectionId: string
  /** As the provider calls it. */
  name: string
  label: string
  where: Where
  /** The largest window, or null when the provider doesn't say. */
  contextMax: number | null
  efforts: Effort[]
  tools: boolean
  /** It can look at pictures. */
  sees: boolean
  price: Price | null
  /** Who says so: the provider itself just now, the list that comes with the app, or the user. */
  priceFrom: 'provider' | 'list' | 'user' | null
  /** Size on this computer. null for a model that runs elsewhere. */
  bytes: number | null
  /** In the list next to the message box. */
  shown: boolean
  /** The account there has nothing left to pay for it. */
  needsCredits?: true
  /** It is a group of this many models, and `connectionId` is 'group'. `where` is then the farthest place, `contextMax` the largest window, `price` the highest price. */
  group?: number
}

/** The account that the Ollama program on this computer is signed in with. Its cloud models need one. */
export interface OllamaAccount { signedIn: boolean; plan?: string; /** Where to sign in, in a browser. */ signIn?: string }
/** A model that Ollama suggests. */
export interface OllamaOffer { name: string; about: string; cloud: boolean; contextMax: number | null; /** Memory it wants, for one that runs here. */ bytes: number | null; /** Already in Ollama. */ here: boolean }

/** What is left at a provider, in its own words. Parts it doesn't tell are null. */
export interface Balance {
  left: { amount: number; currency: string } | null
  /** Credits that come with a plan, and when they are filled up again. */
  plan: { leftUsd: number; ofUsd: number; until: string } | null
  /** Limits counted in percent. */
  limits: { name: string; leftPercent: number; until: string }[]
  /** What the provider itself has counted. */
  used: { usd: number; period: string } | null
  at: string
}
export interface Connection {
  id: string
  kind: ConnectionKind
  name: string
  address: string
  where: Where
  hasKey: boolean
  /** The user says that nothing here costs money, whatever the price list says. */
  free: boolean
  state: 'ok' | 'checking' | 'failed'
  error?: string
  version?: string
  models: number
  shown: number
  balance: Balance | null
  /** What went through this app since the first of the month. */
  month: Spent
  /** Only Ollama on this computer: what is in memory now, and with which window. */
  account?: OllamaAccount
  /** Models that Ollama is fetching for the user. */
  getting?: { name: string; bytes: number; total: number; error?: string }[]
  loaded?: { name: string; contextTokens: number | null; bytes: number; onCard: number }[]
}
/** Money, and how sure it is. */
export interface Spent {
  usd: number
  /** The part of `usd` the providers reported themselves. The rest is worked out from tokens and prices. */
  reportedUsd: number
  calls: number
  /** Calls whose price nobody knows. They are not in `usd`. */
  unpriced: number
}
export interface Cost { usd: number; from: 'provider' | 'estimate' }
export interface SpentOn extends Spent { modelId: string; label: string; connection: string; readTokens: number; writtenTokens: number }

/** Which model a new session starts with. null means the main model. Small jobs have their own setting, `smallModelId`. */
export interface Roles { chat: string | null; work: string | null }

export interface Connected { connections: Connection[]; /** Models in the list next to the message box. */ models: ConnectedModel[]; groups: Group[] }

export interface ConnectorApi {
  'connections.providers': { in: void; out: Provider[] }
  'connections.list': { in: void; out: Connected }
  /** Looks for Ollama on this computer. Nothing leaves it. */
  'connections.look': { in: void; out: { running: boolean; version: string | null } }
  'connections.join': { in: { line: string }; out: Connected }
  /** Tries the connection first, and keeps it only when it works. The same provider can be there several times, with another key each time. */
  'connections.add': { in: { kind: ConnectionKind; name?: string; address?: string; key?: string; free?: boolean }; out: Connected }
  'connections.update': { in: { id: string; name?: string; address?: string; key?: string; free?: boolean }; out: Connected }
  'connections.remove': { in: { id: string }; out: Connected }
  /** Asks again for models, balance and what is loaded. */
  'connections.refresh': { in: { id: string }; out: Connected }
  'connections.models': { in: { id: string }; out: ConnectedModel[] }
  /** Puts a model into the list or takes it out, or gives it the user's own price or window. */
  'connections.choose': { in: { modelId: string; shown?: boolean; price?: { input: number; cached: number; output: number } | null; contextMax?: number | null }; out: ConnectedModel }
  'ollama.offers': { in: { id: string }; out: OllamaOffer[] }
  /** Goes on by itself. How far it is comes with the connection. */
  'ollama.get': { in: { id: string; name: string }; out: Connected }
  'ollama.stop': { in: { id: string; name: string }; out: Connected }
  /** Deletes a model from Ollama. */
  'ollama.drop': { in: { id: string; name: string }; out: Connected }
  'spending.month': { in: void; out: { total: Spent; budgetUsd: number | null; since: string; models: SpentOn[] } }
}
export interface ConnectorPush { connections: Connected }

/** True for a model of a connection. */
export const isConnected = (modelId: string): boolean => modelId.startsWith('@')
/** Dollars the way people read them: small amounts keep the digits that say something. */
export function dollars(usd: number): string {
  if (usd <= 0) return '$0'
  if (usd < 0.0001) return 'under $0.0001'
  if (usd < 0.01) return `$${usd.toFixed(4).replace(/0+$/, '')}`
  if (usd < 0.0995) return `$${usd.toFixed(3).replace(/0$/, '')}`
  return `$${usd.toFixed(2)}`
}
