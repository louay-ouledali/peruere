/** Where the files of the voice are. All of them come with one download, see `parts.ts`. */
export interface SpeakerFiles { model: string; voice: string; letters: string; /** How words sound, the checked list and the larger one. */ words: [string, string]; /** Notices speech. */ ears: string; /** Hears whether somebody is finished. Not everybody has it. */ turn?: string; british?: boolean }

/** Kokoro publisher codes supported by the installed text frontend. */
export const KOKORO_LOCALES = new Map([
  ['a', { language: 'en', accent: 'American English', british: false }],
  ['b', { language: 'en', accent: 'British English', british: true }],
])

/** The voice and the ear. Both run in a program of their own, so a fault there never takes the service with it. */
export interface Speaker {
  /** Loads everything, unless it is there already. About two seconds. */
  start(files: SpeakerFiles, voiceOnly?: boolean): Promise<void>
  /** One sentence as plain words, 16 bit numbers at 24,000 per second. Rejects when `signal` is aborted. Sentences are spoken in the order they were asked for. */
  say(text: string, speed: number, signal?: AbortSignal): Promise<Int16Array>
  /** How sure it is that somebody speaks, 0 to 1, for each 512 numbers of sound at 16,000 per second (32 ms). What is left over waits for the next call. `fresh`: forget what was before. */
  hear(sound: Int16Array, fresh?: boolean): Promise<number[]>
  /** How sure it is, 0 to 1, that somebody who said this is finished. At most the last eight seconds count. Only with the file for it. */
  over?(sound: Int16Array): Promise<number>
  /** Ends the program and gives its memory back. */
  stop(): Promise<void>
}
