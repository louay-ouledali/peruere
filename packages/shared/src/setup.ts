import type { Level } from './api.ts'
import type { Hardware } from './hardware.ts'
import type { Patience } from './tuning.ts'
import type { VoicePack } from './voice-shop.ts'

export const SETUP_STEPS = ['hello', 'name', 'look', 'computer', 'models', 'voice', 'wake', 'ready'] as const
export type SetupStep = typeof SETUP_STEPS[number]
/** The four voices that come with the app, and what each says to introduce itself. */
export const SETUP_PEOPLE: readonly { id: string; name: string; from: string; says: (name: string) => string }[] = [
  { id: 'af_heart', name: 'Heart', from: 'American, warm', says: (name) => `Hello${name}, I'm Heart. Tell me what's on your mind.` },
  { id: 'am_michael', name: 'Michael', from: 'American, calm', says: (name) => `Hey${name}, Michael here. Where do we start?` },
  { id: 'bf_emma', name: 'Emma', from: 'British, clear', says: (name) => `Hello${name}, I'm Emma. Shall we begin?` },
  { id: 'bm_george', name: 'George', from: 'British, steady', says: (name) => `Good day${name}, George speaking. How may I help?` },
]
export const lineOf = (id: string, name: string): string | undefined => SETUP_PEOPLE.find((p) => p.id === id)?.says(name.trim() ? ` ${name.trim()}` : '')
export interface SetupProgress {
  active: boolean
  step: SetupStep
  name: string
  level: Level
  patience: Patience
  selected: string[] | null
  microphone: 'unchecked' | 'heard' | 'quiet'
}
export interface SetupModel {
  key: string
  kind: 'chat' | 'pictures' | 'speech' | 'voice'
  id: string
  name: string
  bytes: number
  why: string
  fits: 'yes' | 'slow' | 'no' | 'unknown'
  ready: boolean
  bundled?: true
  preselected?: boolean
  /** The setup offers it. The others wait in the store. */
  first?: true
}
export interface SetupPlan {
  bytes: number
  disks: { folder: string; required: number; free: number | null }[]
  canDownload: boolean
}
export interface SetupDetails {
  hardware: Hardware
  models: SetupModel[]
  plan: SetupPlan
  voices: VoicePack[]
  wake: { enabled: boolean; phrase: string | null; available: boolean }
}
export interface SetupApi {
  'setup.get': { in: void; out: SetupProgress }
  'setup.restart': { in: void; out: SetupProgress }
  'setup.save': { in: Partial<Omit<SetupProgress, 'active'>>; out: SetupProgress }
  'setup.details': { in: void; out: SetupDetails }
  'setup.download': { in: { selected: string[] }; out: SetupPlan }
  'setup.finish': { in: void; out: SetupProgress }
  'setup.wake': { in: { enabled: boolean; phrase: string | null }; out: void }
  'setup.wake.try': { in: { phrase: string | null; sound: string }; out: { heard: boolean } }
  'setup.voice.try': { in: { id: string; name?: string }; out: { sound: string; sampleRate: number } }
}
