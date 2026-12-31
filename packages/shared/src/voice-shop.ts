import type { Download } from './api.ts'
import type { VoiceModel } from './voice.ts'

export type VoicePackFile = {
  role: string
  name: string
  url: string
  bytes: number
  sum: { kind: 'sha256' | 'git-blob-sha1'; value: string }
}

export interface VoicePack {
  id: string
  name: string
  frontend: string
  language: string
  accent?: string
  gender?: 'woman' | 'man'
  sampleRate: number
  files: VoicePackFile[]
  license: VoiceModel['license']
  source: string
  engine: { id: string; version?: string; license: VoiceModel['license'] }
  /** The publisher's fixed speaker ID, if the engine accepts one. */
  speaker?: string
  recommendation?: string
  /** The person added it from a file of their own. */
  own?: true
  bundled?: true
}

/** What the app still has to ask about a voice somebody adds: the file doesn't say it all. */
export interface VoiceAsk { name: string; language?: 'en-US' | 'en-GB'; gender?: 'woman' | 'man' }

export type VoiceOffer = { pack: VoicePack; state: 'runs-now' } | { pack: VoicePack; state: 'needs-newer'; missing: string }
export interface VoiceSearch {
  offers: VoiceOffer[]
  notices: string[]
  incomplete?: boolean
}

export interface VoiceShopStatus {
  chosen: string
  installed: VoicePack[]
  downloads: { pack: VoicePack; job: Download }[]
  problem?: string
}

export const HEART_VOICE = 'af_heart'
