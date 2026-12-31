import { readFileSync } from 'node:fs'
import { BRAND } from '@app/shared'
import type { NameFiles } from './speaker/name.ts'
import type { Listener } from './speaker/index.ts'

/** The usual phrase. */
export const PHRASE = `Hey ${BRAND.name}`
/** The name is Latin, so everybody says it a little differently. All of these count. */
const SAID = ['P EH1 R W EH2 R', 'P EH1 R W EH1 R', 'P ER0 W EH1 R', 'P ER0 UW1 ER0', 'P EH2 R UW0 EH1 R', 'P EH2 R UW0 EH1 R EY0', 'P EH2 R UW0 EH1 R EY2', 'P EH1 R UW0 EH1 R EH0', 'P EH1 R UW0 EH2 R IY0', 'P EY1 R UW0 EH1 R EY0', 'P EY1 R UW1 EY1 R EY1', 'P ER0 UW0 EH1 R',
  'P R UW1 ER0', 'P ER0 R UW1 AH0 R', 'P EY1 R UW1 EH1 R', 'P EH1 R UW1 EH1 R', 'P EH1 R UW0 W EH1 R', 'P EY1 R W EH1 R', 'P EH1 R Y UW1 W EH1 R', 'P ER0 UW1 W EH1 R', 'P ER0 R IH0 W EH1 R']
/** Fewer sounds than this are heard by mistake all the time. */
const SHORT = 6

/** How a phrase sounds, in every way it is said. `words`: the list of words with their sounds. Throws a sentence for the user. */
export function soundsOf(phrase: string | null, words: string): string[] {
  if (phrase === null) return SAID.map((s) => `HH EY1 ${s}`)
  const wanted = phrase.toUpperCase().replace(/[’`]/g, "'").split(/[^\p{L}\p{N}']+/u).filter(Boolean)
  if (!wanted.length) throw new Error('Write a phrase of two or three words.')
  const found = wanted.map((w) => { const line = lineOf(words, w); if (!line && w !== BRAND.name.toUpperCase()) throw new Error(`The app doesn't know how “${w.toLowerCase()}” sounds. Try another word.`); return line })
  const ways = found.reduce<string[]>((all, sounds) => all.flatMap((a) => (sounds ? [sounds] : SAID).map((s) => (a ? `${a} ${s}` : s))), [''])
  if (ways[0]!.split(' ').length < SHORT) throw new Error('This is too short. It would be heard by mistake all the time. Take two or three words, such as “Hey” and a name.')
  if (wanted.length > 5) throw new Error('This is too long. Take two or three words.')
  return ways.slice(0, 40)
}
function lineOf(words: string, word: string): string | null {
  const from = words.startsWith(`${word} `) ? 0 : words.indexOf(`\n${word} `) + 1
  return from || words.startsWith(`${word} `) ? words.slice(from + word.length + 1, words.indexOf('\n', from) < 0 ? undefined : words.indexOf('\n', from)).trim() : null
}

/** More sound than this in the queue means that the computer can't keep up. Then the oldest is dropped, and nobody notices. */
const BACKLOG = 3 * 16_000

interface WakeOptions {
  listener: () => Listener
  /** Where the files are, in the order of the pack, or null. */
  files: () => string[] | null
  phrase: () => string | null
  /** Why it can't wait right now, such as a talk that goes on. */
  busy: () => string | null
  called: (id: string) => void
  /** It stopped by itself. */
  gone: (id: string, why: string) => void
}
interface Waiting { id: string; ready: boolean; waiting: number; chain: Promise<void> }
/** Waits for the name. The window opens the microphone and hands the sound over. It goes to a small program that knows this one phrase, is forgotten within a second, and is written nowhere. */
export class Wake {
  #o: WakeOptions
  #listener: Listener | null = null
  #now: Waiting | null = null
  constructor(options: WakeOptions) { this.#o = options }
  get on(): boolean { return this.#now !== null }

  async start({ id }: { id: string }): Promise<void> {
    const busy = this.#o.busy()
    if (busy) throw new Error(busy)
    const at = this.#o.files()
    if (!at) throw new Error('Download what hears the name first.')
    const [encoder, decoder, joiner, sounds, words] = at as [string, string, string, string, string], phrases = soundsOf(this.#o.phrase(), this.#o.phrase() === null ? '' : readFileSync(words, 'utf8').replace(/\r\n/g, '\n'))
    // A window that was loaded anew asks again. The one before is gone then.
    const now: Waiting = { id, ready: false, waiting: 0, chain: Promise.resolve() }
    this.#now = now
    this.#listener ??= this.#o.listener()
    try { await this.#listener.start({ encoder, decoder, joiner, sounds } satisfies NameFiles, phrases); now.ready = true } catch (e) { if (this.#now === now) await this.stop({ id }); throw e }
    if (this.#now !== now) throw new Error('It doesn\'t wait any more.')
  }
  sound({ id, sound }: { id: string; sound: string }): void {
    const now = this.#now
    if (now?.id !== id) throw new Error('It doesn\'t wait any more.')
    if (!now.ready || now.waiting > BACKLOG) return
    const bytes = Buffer.from(sound, 'base64'), piece = new Int16Array(new Uint8Array(bytes.subarray(0, bytes.length - (bytes.length % 2))).buffer)
    now.waiting += piece.length
    now.chain = now.chain.then(async () => {
      now.waiting -= piece.length
      if (this.#now !== now || !await this.#listener!.hear(piece) || this.#now !== now) return
      await this.stop({ id })
      this.#o.called(id)
    }).catch(async (e: unknown) => { if (this.#now !== now) return; await this.stop({ id }); this.#o.gone(id, e instanceof Error ? e.message : String(e)) })
  }
  async stop({ id }: { id?: string } = {}): Promise<void> {
    if (!this.#now || (id !== undefined && this.#now.id !== id)) return
    this.#now = null
    await this.#listener?.stop()
  }
}
