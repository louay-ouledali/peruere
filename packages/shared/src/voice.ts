/** A model that writes down speech. Its files come from the official source, with their checksums. */
export interface VoiceModel {
  id: string
  name: string
  summary: string
  bytes: number
  /** Estimated free memory needed to load on the processor. */
  memoryBytes?: number
  license: { name: string; url: string }
  source: string
  state: 'missing' | 'waiting' | 'running' | 'paused' | 'checking' | 'failed' | 'ready'
  /** Arrived so far, while it is being downloaded. */
  arrived: number
  error?: string
  bundled?: true
}
export interface VoiceSettings {
  model: string
  /** A code such as `fr`, or `auto`. */
  language: string
  /** The id the window knows it by. null: the one the system uses. */
  microphone: string | null
  /** The processor leaves the card to the language model. */
  where: 'processor' | 'card'
  /** Names and rare words it should expect. */
  words: string
  sounds?: boolean
}
export interface VoiceStatus {
  models: VoiceModel[]
  settings: VoiceSettings
  /** The program that runs the models is there. */
  engine: boolean
}
/** `clean`: the same words without the slips. `prompt`: a clear request to a model. */
export type RewriteWay = 'clean' | 'prompt'

/** What the window can ask of the voice module. It lives in `core/src/voice`. The window chooses the ids. */
export interface VoiceApi {
  'voice.status': { in: void; out: VoiceStatus }
  'voice.sounds': { in: { on: boolean }; out: VoiceStatus }
  'voice.set': { in: Partial<VoiceSettings>; out: VoiceStatus }
  /** Starts a download, or goes on with one. */
  'voice.download': { in: { model: string }; out: void }
  'voice.pause': { in: { model: string }; out: void }
  /** Stops a download, or deletes the files the app downloaded. */
  'voice.remove': { in: { model: string }; out: void }
  /** Gets ready to listen. */
  'voice.start': { in: { id: string; sessionId?: string; hints?: string[] }; out: void }
  /** The next piece of sound: base64 of 16 bit numbers, one channel, 16,000 per second. */
  'voice.sound': { in: { id: string; sound: string }; out: void }
  /** Everything was said. Comes back with the words, or with nothing when nobody spoke. */
  'voice.finish': { in: { id: string }; out: { text: string } }
  'voice.rewrite': { in: { id: string; sessionId: string; way: RewriteWay; text: string }; out: { text: string } }
  /** Ends a recording or a rewrite. */
  'voice.stop': { in: { id: string }; out: void }
}
/** What the voice module tells without being asked. */
export interface VoicePush { voice: VoiceStatus }

/** The languages both models know, by the maker's list. */
export const VOICE_LANGUAGES: Record<string, string> = {
  ar: 'Arabic', yue: 'Cantonese', zh: 'Chinese', cs: 'Czech', da: 'Danish', nl: 'Dutch', en: 'English', fil: 'Filipino', fi: 'Finnish', fr: 'French', de: 'German', el: 'Greek', hi: 'Hindi', hu: 'Hungarian', id: 'Indonesian',
  it: 'Italian', ja: 'Japanese', ko: 'Korean', mk: 'Macedonian', ms: 'Malay', fa: 'Persian', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian', es: 'Spanish', sv: 'Swedish', th: 'Thai', tr: 'Turkish', vi: 'Vietnamese',
}
