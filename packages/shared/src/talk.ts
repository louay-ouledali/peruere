import type { VoiceModel } from './voice.ts'
import type { VoiceAsk, VoiceOffer, VoiceSearch, VoiceShopStatus } from './voice-shop.ts'

/**
 * Live talk: the person speaks, the model answers aloud. It lives in `core/src/talk`.
 * The window only holds the microphone and the speakers. Hearing, writing down, answering and speaking all happen in the service, on this computer.
 */

/** `waking`: the models are being loaded. `hearing`: the person is speaking right now. `thinking`: their words are with the model and nothing was said yet. */
export type TalkState = 'waking' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'muted'

export interface TalkSettings {
  /** 0.7 to 1.4. 1 is how the voice was made. */
  speed: number
  /** The person may cut in while the voice speaks. Without it they have to press the button, which helps with loud speakers. */
  cutIn: boolean
  /** How long the person may pause before it is their turn no more, in ms, 400 to 2,000. */
  patience: number
  /** Answers with the least thinking, so that the voice comes sooner. The setting of the session stays as it is. */
  quick: boolean
  /** It waits for its name and opens a talk then. Off until somebody turns it on, because the microphone is open all the time. */
  byName: boolean
  /** Another phrase than the usual one. */
  phrase: string | null
}
/** What can be downloaded for a talk: the voice, what hears that somebody is finished, and what hears the name. */
export type TalkPart = 'voice' | 'turn' | 'name'
export interface TalkStatus {
  /** The voice with all it needs: how words sound, and what notices speech. One download. */
  voice: VoiceModel
  /** Two small ones on top. */
  turn: VoiceModel
  name: VoiceModel
  /** What somebody says to open a talk. */
  phrase: string
  settings: TalkSettings
  /** What is still missing before a talk can start: the voice, a speech model, a program that runs it. Empty when all is there. */
  missing: ('voice' | 'speech' | 'engine')[]
  /** The talk that is going on. There is one at a time. */
  now: { id: string; sessionId: string; state: TalkState } | null
}

export interface TalkApi {
  'talk.voices.list': { in: void; out: VoiceShopStatus }
  'talk.voices.open': { in: { id: string }; out: VoiceOffer }
  'talk.voices.search': { in: { text: string }; out: VoiceSearch }
  'talk.voices.get': { in: { id: string }; out: VoiceShopStatus }
  /** Pauses the download. Get resumes it. */
  'talk.voices.stop': { in: { id: string }; out: VoiceShopStatus }
  'talk.voices.delete': { in: { id: string }; out: VoiceShopStatus }
  'talk.voices.choose': { in: { id: string }; out: VoiceShopStatus }
  'talk.voices.try': { in: { id: string }; out: { sound: string; sampleRate: number } }
  /** A voice from a file or folder of the person. It is added once nothing is left to ask. */
  'talk.voices.add': { in: { path: string; name?: string; language?: 'en-US' | 'en-GB'; gender?: 'woman' | 'man' }; out: { ask: VoiceAsk } | { added: string; status: VoiceShopStatus } }
  'talk.status': { in: void; out: TalkStatus }
  'talk.set': { in: Partial<TalkSettings>; out: TalkStatus }
  /** Starts the download of the voice, or goes on with it. */
  'talk.download': { in: { what?: TalkPart } | void; out: void }
  'talk.pause': { in: { what?: TalkPart } | void; out: void }
  /** Stops the download, or deletes the files the app downloaded. */
  'talk.remove': { in: { what?: TalkPart } | void; out: void }
  /** The window chooses the id. What is said and answered goes into this session like any other message. */
  'talk.start': { in: { id: string; sessionId: string; /** It was opened by its name, so it says that it listens. */ called?: boolean; /** Hold the next sentence on the server until the current one is acknowledged with talk.played. */ voiceChanges?: boolean; hints?: string[] }; out: void }
  /** The microphone is open and waits for the name. The window chooses the id. Only on this computer. */
  'talk.wait': { in: { id: string }; out: void }
  'talk.wait.sound': { in: { id: string; sound: string }; out: void }
  'talk.wait.end': { in: { id: string }; out: void }
  /** The next piece of sound: base64 of 16 bit numbers, one channel, 16,000 per second. */
  'talk.sound': { in: { id: string; sound: string }; out: void }
  /** The piece with this number was played to its end. So the service knows when it is quiet again. */
  'talk.played': { in: { id: string; n: number }; out: void }
  /** The person pressed the button: the voice stops at once, and so does the answer. */
  'talk.hush': { in: { id: string }; out: void }
  /** The microphone is off, or on again. The voice goes on speaking. */
  'talk.mute': { in: { id: string; muted: boolean }; out: void }
  'talk.end': { in: { id: string }; out: void }
  /** Lets the voice say a short sentence, to try the speed. */
  'talk.sample': { in: { speed: number }; out: { sound: string } }
  /** Reads a written answer out, sentence by sentence. The window asks for the next one while this one plays. `n` counts from 0, null: there is no more. */
  'talk.read': { in: { sessionId: string; messageId: string; n: number }; out: { sound: string } | null }
}

/** A sentence of the answer, ready to be played. Base64 of 16 bit numbers, one channel, 24,000 per second. `n` counts from 0 in each talk. */
export interface TalkPiece { id: string; n: number; sound: string; text: string }
export interface TalkPush {
  'voice.shop': VoiceShopStatus
  talk: TalkStatus
  'talk.piece': TalkPiece
  /** Throw away what is not played yet: the person cut in or pressed the button. Pieces up to and with `upTo` are over. */
  'talk.quiet': { id: string; upTo: number }
  /** What was understood, as soon as it is written down. */
  'talk.heard': { id: string; text: string }
  /** The talk ended without the window asking for it. `why` is a sentence for the person. */
  /** The name was heard, and the microphone's sound is no longer listened to. `problem`: it stopped by itself. */
  'talk.called': { id: string; problem?: string }
  'talk.over': { id: string; why: string; /** The user wants to talk with this one next. */ botId?: string }
}
export const TALK_RATE = { in: 16_000, out: 24_000 } as const
