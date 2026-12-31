import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { AppEvent, TalkPart, TalkPush, TalkSettings, TalkState, TalkStatus } from '@app/shared'
import { HEART_VOICE, TALK_RATE } from '@app/shared'
import { readState, writeState } from '../store/files.ts'
import { message } from '../util/text.ts'
import { join, type Lent } from '../voice/index.ts'
import { Aloud, CODE, DRAWING, FORMULA, TABLE, type Line } from './aloud.ts'
import { asksFor, saysEnd, saysOff } from './bye.ts'
import { Ears, FRAME, FRAME_MS, Turn } from './ears.ts'
import { unfinished } from './half.ts'
import { NAME, Parts, TURN, type Pack, type PartsOptions } from './parts.ts'
import { spoken } from './tongue.ts'
import type { Listener } from './speaker/index.ts'
import type { Speaker } from './speaker.ts'
import type { VoicePage } from './voice-catalog.ts'
import { VoiceOutput } from './voice-output.ts'
import { VoicePacks } from './voice-packs.ts'
import { PHRASE, soundsOf, Wake } from './wake.ts'
import { BETTER_OPTION } from '../agent/feedback.ts'

const RATE_OUT = 24_000
/** What the voice and the ear take while they run. */
const NEEDS = 1.3e9
/** Pieces that are on their way or being played: the one that is heard, and two ahead of it. */
const AHEAD = 3
/** Speech this long cuts in. A short "mhm" doesn't. */
const CUTS = Math.ceil(300 / FRAME_MS)
/** More sound than this in the queue means that the computer can't keep up. */
const BACKLOG = 60 * 16_000
/** The ear has so long to say whether somebody sounds finished. Nobody waits for it: a turn takes longer to end. */
const GUESS = 1_000
/** Below this it sounds as if more is coming. */
const SOUNDS_DONE = 0.5

export const ASKS = 'I need your yes for the next step. Please look at the screen.', STILL = 'That still waits for your yes on the screen.'
export const BUSY = 'I\'m still busy with something else in this chat.', LOOKING = 'Let me look that up.', WORKING = 'One moment, I\'m working on it.'
/** The last word, and what the window says then. */
export const GOODBYE = 'Goodbye.', ENDED = 'The talk has ended, and the microphone is off.'
/** The same when it goes back to waiting for its name, and when that was turned off along with the microphone. */
export const WAITS = (phrase: string): string => `The talk has ended. Say “${phrase}” to go on.`, OFF = `${ENDED} It no longer waits for its name either, until you turn that on again in the settings.`
/** What it says after it was called by its name, so nobody has to look. */
export const HERE = 'I\'m listening.'
/** The user changed the model during the talk. */
export const LOADS = (name: string): string => `I'm loading ${name} now. That takes a moment.`
const SAMPLE = 'Hello. This is how I sound when we talk.'
/** Somebody who has an answer read to them sits in front of it, so these places are only named. */
const IN_IT: Record<string, string> = { [CODE]: 'Here is some code.', [TABLE]: 'Here is a table.', [DRAWING]: 'Here is a drawing.', [FORMULA]: 'Here is a formula.' }

export interface TalkLimits { /** After half a sentence it waits at most so much longer than the chosen pause. */ half: number; /** Over after this long without a word. */ quiet: number; /** The window is gone when no sound came for so long. */ lost: number; /** The voice goes away so long after a talk. */ rest: number; /** Tools may take so long before the voice says something. */ tools: number; /** The goodbye may take this long to be heard. */ leave: number; /** How often it looks. */ every: number }
const LIMITS: TalkLimits = { half: 1_500, quiet: 10 * 60_000, lost: 20_000, rest: 3 * 60_000, tools: 4_000, leave: 5_000, every: 1_000 }

export interface TalkOptions extends Omit<PartsOptions, 'onChange'> {
  /** The voice and the ear. */
  speaker: () => Speaker
  /** What waits for the name. */
  listener: () => Listener
  /** The speech model, which the recordings use too. */
  ears: { missing(): ('speech' | 'engine')[]; lend(names: string[], sessionId?: string): Lent }
  /** Names that will probably be said. */
  names: () => string[]
  /** Throws when the session can't answer. */
  check: (sessionId: string) => void
  working: (sessionId: string) => boolean
  send: (sessionId: string, text: string, quick: boolean) => Promise<{ messageId: string; finished: Promise<void> }>
  stop: (sessionId: string) => void
  /** What an answer says as it is written. Empty when there is none. */
  answer?: (sessionId: string, messageId: string) => string
  /** Writes down how much of an answer was heard. */
  heard: (sessionId: string, messageId: string, text: string) => void
  /** Loads the model of the session early. */
  warm: (sessionId: string, signal: AbortSignal) => Promise<void>
  /** The model of the session. `here`: it has to be loaded on this computer. */
  model: (sessionId: string) => { id: string; name: string; here: boolean } | null
  /** Others the user could talk with, by name. */
  others?: (sessionId: string) => { id: string; name: string }[]
  /** How fast the voice of this session speaks. null: as set for all. */
  speed?: (sessionId: string) => number | null
  voiceId?: (sessionId: string) => string | null
  voicePage?: VoicePage
  overload: () => boolean
  free: () => Promise<{ ram: number; reservable: number }>
  push: <T extends keyof TalkPush>(topic: T, data: TalkPush[T]) => void
  limits?: Partial<TalkLimits>
  /** For the tests: other files for what comes on top. */
  extras?: { turn?: Pack; name?: Pack }
}
/** An answer the voice reads. */
interface Answer {
  id: string | null
  aloud: Aloud
  /** Which text of the answer is being written. A new one begins after each round of tools. */
  part: number
  /** The last line of this text that was heard to its end. */
  heard: Line | null
  /** The end of all its texts is known. */
  done: boolean
  /** The voice said that it takes a while. */
  filled: boolean
  tools: NodeJS.Timeout | null
  web: boolean
  begun: Promise<unknown>
  finished: Promise<void>
}
/** `of`: the text it belongs to. null for what the app says by itself. */
interface Speech extends Line { of: { answer: Answer; part: number } | null }
interface Now {
  id: string
  sessionId: string
  told: TalkState | null
  ready: boolean
  muted: boolean
  lent: Lent
  gone: AbortController
  /** One piece of sound after the other. */
  chain: Promise<void>
  waiting: number
  rest: Int16Array
  fresh: boolean
  ears: Ears
  turn: Turn | null
  /** The words of one turn after the other. */
  turns: Promise<void>
  open: number
  /** Said, but not sent yet, because the person went on speaking. */
  kept: string
  /** It waited for the rest of this message already. Once is enough. */
  halved: boolean
  /** Ends the wait for the rest of a sentence. */
  goOn: (() => void) | null
  answer: Answer | null
  /** The model has a question that only the screen can answer. */
  asks: Set<string>
  /** The goodbye is on its way. Nothing is heard any more. */
  leaving: boolean
  /** They said that the microphone goes off. */
  off: boolean
  /** Who comes next, because the user asked for them. */
  next: { id: string; name: string } | null
  /** The model it was begun with, or the last one that was loaded for it. */
  model: string | null
  /** What stands before the next message: the answer that was cut off has to end first. */
  before: Promise<void>
  queue: Speech[]
  saying: AbortController | null
  making: Speech | null
  prepared: { line: Speech; sound: Int16Array } | null
  voiceId: string
  voiceChanges: boolean
  sent: { n: number; line: Speech; until: number }[]
  n: number
  lastWord: number
  lastSound: number
}

/** Live talk. Sound comes in, words go to the model, and its answer comes back as sound, sentence by sentence. One talk at a time. */
export class Talk {
  #o: TalkOptions
  #limits: TalkLimits
  #parts: Parts
  readonly voices: VoicePacks
  #output: VoiceOutput
  #turnFile: Parts
  #nameFiles: Parts
  /** Waits for the name while no talk goes on. */
  readonly wake: Wake
  #file: string
  #settings: TalkSettings
  #now: Now | null = null
  /** Somebody is talking with it. */
  get on(): boolean { return this.#now !== null }
  #speaker: Speaker | null = null
  /** The answer that is being read out, in sentences. */
  #reads: { text: string; lines: string[] } | null = null
  /** The speaker is loaded, or being loaded. */
  #up = false
  #rest: NodeJS.Timeout | null = null
  #tick: NodeJS.Timeout | null = null

  constructor(options: TalkOptions) {
    this.#o = options
    this.#limits = { ...LIMITS, ...options.limits }
    this.#file = path.join(options.folder, 'talk.json')
    const kept = readState(this.#file) as Partial<TalkSettings> | null
    this.#settings = { speed: within(kept?.speed, 0.7, 1.4, 1), cutIn: kept?.cutIn !== false, patience: within(kept?.patience, 400, 2_000, 800), quick: kept?.quick !== false, byName: kept?.byName === true, phrase: typeof kept?.phrase === 'string' ? kept.phrase : null }
    this.#parts = new Parts({ folder: options.folder, modelsFolder: options.modelsFolder, files: options.files, downloads: options.downloads, bundled: options.bundled, onChange: () => { this.#tell(); this.#voiceList() } })
    this.voices = new VoicePacks({ ...options, heart: this.#parts, page: options.voicePage, changed: () => this.#voiceList() })
    this.#output = new VoiceOutput({
      speaker: options.speaker, files: (id) => this.voices.files(id), problem: (problem) => this.voices.problem(problem),
      heart: async () => {
        if (this.#now && this.#up && this.#speaker) return this.#speaker
        return this.#wake(this.voices.require(HEART_VOICE))
      },
    })
    const extra = (pack: typeof TURN): Parts => new Parts({ folder: options.folder, modelsFolder: options.modelsFolder, downloads: options.downloads, bundled: options.bundled, onChange: () => this.#tell(), pack })
    this.#turnFile = extra(options.extras?.turn ?? TURN)
    this.#nameFiles = extra(options.extras?.name ?? NAME)
    this.wake = new Wake({
      listener: options.listener, files: () => this.#nameFiles.paths(), phrase: () => this.#settings.phrase, busy: () => (this.#now ? 'A talk is going on already.' : this.#settings.byName ? null : 'It is not turned on.'),
      called: (id) => options.push('talk.called', { id }), gone: (id, why) => options.push('talk.called', { id, problem: why }),
    })
  }

  status(): TalkStatus {
    const now = this.#now
    return { voice: this.#parts.status(), turn: this.#turnFile.status(), name: this.#nameFiles.status(), phrase: this.#settings.phrase ?? PHRASE, settings: { ...this.#settings }, missing: [...(this.#parts.files() ? [] : ['voice' as const]), ...this.#o.ears.missing()], now: now && { id: now.id, sessionId: now.sessionId, state: this.#state(now) } }
  }
  set(change: Partial<TalkSettings>): TalkStatus {
    if (typeof change.phrase === 'string') {
      const words = this.#nameFiles.paths()?.[4]
      if (!words) throw new Error('Download what hears the name first.')
      soundsOf(change.phrase, readFileSync(words, 'utf8').replace(/\r\n/g, '\n')) // says so when it can't be heard
    }
    if (change.byName === false || change.phrase !== undefined) void this.wake.stop()
    Object.assign(this.#settings, Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined)))
    writeState(this.#file, this.#settings)
    this.#tell()
    return this.status()
  }
  #of(what: TalkPart = 'voice'): Parts { return what === 'turn' ? this.#turnFile : what === 'name' ? this.#nameFiles : this.#parts }
  /** With the voice comes what hears when somebody is finished: it is small, and everybody wants it. */
  async download({ what }: { what?: TalkPart } = {}): Promise<void> { await this.#of(what).download(); if ((what ?? 'voice') === 'voice' && this.#turnFile.status().state === 'missing') await this.#turnFile.download() }
  pause({ what }: { what?: TalkPart } = {}): void { this.#of(what).pause() }
  async remove({ what }: { what?: TalkPart } = {}): Promise<void> {
    if (this.#of(what).status().bundled) throw new Error('This part comes with Peruere.')
    if (this.#now) throw new Error('End the talk first.')
    if ((what ?? 'voice') === 'voice' && this.voices.status().installed.some((pack) => pack.id !== HEART_VOICE)) {
      throw new Error('Other installed Kokoro voices use these files. Delete those voices first.')
    }
    if (what === 'name') { if (this.#settings.byName) this.set({ byName: false }); await this.wake.stop() } else await this.#stopSpeaker()
    await this.#of(what).remove()
  }
  #tell(): void { this.#o.push('talk', this.status()) }
  /** Something it needs came or went elsewhere: the speech model, or the engine that runs it. */
  changed(): void { this.#tell() }
  #voiceList(): void { this.#o.push('voice.shop', this.voices.status()) }

  addVoice({ path: from, ...said }: { path: string; name?: string | undefined; language?: 'en-US' | 'en-GB' | undefined; gender?: 'woman' | 'man' | undefined }) {
    const result = this.voices.add(from, said)
    return 'ask' in result ? result : { added: result.added, status: this.voices.status() }
  }
  async getVoice(id: string) {
    if (id !== HEART_VOICE) await this.voices.get(id)
    if (!this.#parts.files()) {
      const state = this.#parts.status().state
      if (state === 'missing' || state === 'paused' || state === 'failed') await this.#parts.download()
    }
    return this.voices.status()
  }
  stopVoice(id: string) {
    if (id === HEART_VOICE) {
      if (['waiting', 'running', 'checking'].includes(this.#parts.status().state)) this.#parts.pause()
    } else this.voices.stop(id)
    return this.voices.status()
  }
  async deleteVoice(id: string) {
    if (id === HEART_VOICE) {
      await this.remove()
    } else {
      await this.voices.delete(id, () => this.#output.release(id))
      this.voiceChanged()
    }
    return this.voices.status()
  }
  chooseVoice(id: string) {
    this.voices.choose(id)
    this.voiceChanged()
    return this.voices.status()
  }
  async tryVoice(id: string, line = 'Hello, it is lovely to meet you.'): Promise<{ sound: string; sampleRate: number }> {
    this.voices.require(id)
    await this.#room()
    try {
      const sound = await this.#output.preview(id, line, this.#settings.speed)
      if (!sound.length) throw new Error('This voice returned no sound.')
      return { sound: base64(sound), sampleRate: TALK_RATE.out }
    } finally { if (!this.#now) this.#restSoon() }
  }

  async tryName(phrase: string | null, sound: string): Promise<{ heard: boolean }> {
    const files = this.#nameFiles.paths()
    if (!files) throw new Error('Download what hears the name first.')
    const [encoder, decoder, joiner, sounds, words] = files as [string, string, string, string, string]
    const phrases = soundsOf(phrase, phrase === null ? '' : readFileSync(words, 'utf8').replace(/\r\n/g, '\n'))
    const bytes = Buffer.from(sound, 'base64')
    if (bytes.length < 2 || bytes.length % 2 !== 0) throw new Error('The microphone returned an incomplete recording.')
    const samples = new Int16Array(new Uint8Array(bytes).buffer)
    const listener = this.#o.listener()
    try {
      await listener.start({ encoder, decoder, joiner, sounds }, phrases)
      return { heard: await listener.hear(samples) }
    } finally { await listener.stop() }
  }

  #voiceFor(sessionId?: string): string {
    const ofBot = sessionId === undefined ? null : this.#o.voiceId?.(sessionId)
    return ofBot && this.voices.files(ofBot) ? ofBot : this.voices.chosen
  }
  voiceChanged(): void {
    this.#output.retry()
    const now = this.#now
    if (!now) return
    const id = this.#voiceFor(now.sessionId)
    if (now.voiceId === id) return
    now.voiceId = id
    if (now.making) {
      now.queue.unshift(now.making)
      now.making = null
      now.saying?.abort(new Error('The voice changed.'))
    }
    if (now.prepared) {
      now.queue.unshift(now.prepared.line)
      now.prepared = null
    }
    void this.#pump(now)
  }

  /** A talk that uses this id. */
  is(id: string): boolean { return this.#now?.id === id }
  #own(id: string): Now {
    if (this.#now?.id !== id) throw new Error('This talk is over.')
    return this.#now
  }

  async start({ id, sessionId, called = false, voiceChanges = false, hints = [] }: { id: string; sessionId: string; called?: boolean; voiceChanges?: boolean; hints?: string[] }): Promise<void> {
    if (this.#now) throw new Error('A talk is going on already. End it first.')
    const files = this.#parts.files(), missing = this.#o.ears.missing()
    if (!files) throw new Error('Download the voice first.')
    if (missing.includes('speech')) throw new Error('Download a speech model first. It writes down what you say.')
    if (missing.length) throw new Error('No engine is installed yet. Download one in the store: it is the program that runs the models.')
    this.#o.check(sessionId)
    if (this.#o.working(sessionId)) throw new Error('This chat is still answering. Stop it first, or wait.')
    const now: Now = {
      id, sessionId, told: null, ready: false, muted: false, lent: this.#o.ears.lend([...hints, ...this.#o.names()], sessionId), gone: new AbortController(), chain: Promise.resolve(), waiting: 0, rest: new Int16Array(0), fresh: true, ears: new Ears(), turn: null, turns: Promise.resolve(), open: 0, kept: '', halved: false, goOn: null,
      answer: null, asks: new Set(), leaving: false, off: false, next: null, model: this.#o.model(sessionId)?.id ?? null, before: Promise.resolve(), queue: [], saying: null, making: null,
      voiceId: this.#voiceFor(sessionId), voiceChanges, prepared: null, sent: [], n: 0, lastWord: Date.now(), lastSound: Date.now(),
    }
    this.#now = now
    void this.wake.stop()
    try { await this.#room() } catch (e) { this.#end(now); throw e }
    if (now.gone.signal.aborted) throw new Error('This talk is over.')
    this.#look(now)
    this.#tick = setInterval(() => this.#watch(now), this.#limits.every)
    this.#tick.unref()
    now.chain = (async () => {
      // One after the other, so each sees how much memory is left.
      await this.#wake(files)
      if (now.gone.signal.aborted) return
      await now.lent.start()
      if (now.gone.signal.aborted) return
      now.ready = true
      now.lastWord = Date.now()
      if (called) this.#tellThem(now, HERE)
      this.#look(now)
      // Nobody has to wait for this one. If it fails, the first answer says why.
      this.#o.warm(sessionId, now.gone.signal).catch((e: unknown) => { if (!now.gone.signal.aborted) console.error('talk:', message(e)) })
    })()
    now.chain.catch((e: unknown) => this.#over(now, message(e)))
  }

  /** The voice needs room. A computer that is short of it would only get slow. */
  async #room(): Promise<void> {
    if (this.#up || this.#o.overload()) return
    const { ram, reservable } = await this.#o.free()
    if (ram < NEEDS || reservable < NEEDS) throw new Error('There is not enough free memory for the voice right now. It needs about 1.3 GB. Close other programs, or use a smaller model.')
  }
  async #wake(files: Parameters<Speaker['start']>[0]): Promise<Speaker> {
    if (this.#rest) clearTimeout(this.#rest)
    this.#rest = null
    this.#speaker ??= this.#o.speaker()
    this.#up = true
    const turn = this.#turnFile.paths()?.[0]
    try { await this.#speaker.start({ ...files, ...(turn ? { turn } : {}) }) } catch (e) { this.#up = false; throw e }
    return this.#speaker
  }
  #restSoon(): void {
    if (this.#rest) clearTimeout(this.#rest)
    this.#rest = null
    this.#rest = setTimeout(() => { if (!this.#now) this.#stopSpeaker().catch((e: unknown) => console.error('talk:', message(e))) }, this.#limits.rest)
    this.#rest.unref()
  }
  async #stopSpeaker(): Promise<void> {
    if (this.#rest) clearTimeout(this.#rest)
    this.#rest = null
    this.#up = false
    await this.#output.release()
    await this.#speaker?.stop()
  }
  /** What is missing to speak, or null. */
  needs(): string | null { return this.#parts.files() ? null : 'Download the voice first, under Settings, Talk.' }
  /** One line for something that is listened to later. Not while a talk is going on. */
  async speak(line: string, speed: number, signal?: AbortSignal, sessionId?: string, heart = false): Promise<Int16Array> {
    if (this.#now) throw new Error('A talk is going on. End it first.')
    this.voices.require(HEART_VOICE)
    await this.#room()
    try { return await this.#output.say(heart ? HEART_VOICE : this.#voiceFor(sessionId), line, speed, signal, heart) } finally { if (!this.#now) this.#restSoon() }
  }
  /** A short sentence, to try the speed. */
  async sample({ speed }: { speed: number }): Promise<{ sound: string }> {
    this.voices.require(HEART_VOICE)
    await this.#room()
    try { return { sound: base64(await this.#output.say(this.#voiceFor(), SAMPLE, speed)) } } finally { if (!this.#now) this.#restSoon() }
  }

  /** One sentence of a written answer. The voice stays awake between two of them, because the next question comes soon. */
  async read({ sessionId, messageId, n }: { sessionId: string; messageId: string; n: number }): Promise<{ sound: string } | null> {
    if (this.#now) throw new Error('A talk is going on. End it first.')
    this.voices.require(HEART_VOICE)
    const text = this.#o.answer?.(sessionId, messageId) ?? ''
    if (this.#reads?.text !== text) { const a = new Aloud(); this.#reads = { text, lines: [...a.add(text), ...a.finish()].map((l) => IN_IT[l.text] ?? l.text) } }
    const line = this.#reads.lines[n]
    if (line === undefined) { this.#reads = null; return null }
    await this.#room()
    try { return { sound: base64(await this.#output.say(this.#voiceFor(sessionId), line, this.#o.speed?.(sessionId) ?? this.#settings.speed)) } } finally { if (!this.#now) this.#restSoon() }
  }

  // Hearing

  sound({ id, sound }: { id: string; sound: string }): void {
    const now = this.#own(id)
    now.lastSound = Date.now()
    if (now.muted || now.leaving || !now.told) return
    const bytes = Buffer.from(sound, 'base64')
    // A copy, because numbers of 16 bits must start at an even place.
    const piece = new Int16Array(new Uint8Array(bytes.subarray(0, bytes.length - (bytes.length % 2))).buffer)
    if (now.waiting + piece.length > BACKLOG) { if (now.ready) this.#over(now, 'The computer is too busy to listen right now. Try again when less is going on.'); return }
    now.waiting += piece.length
    now.chain = now.chain.then(async () => { now.waiting -= piece.length; if (!now.gone.signal.aborted && !now.muted && !now.leaving) await this.#hear(now, piece) })
    now.chain.catch((e: unknown) => this.#over(now, message(e)))
  }
  async #hear(now: Now, sound: Int16Array): Promise<void> {
    // Without cutting in, what the microphone hears while the voice speaks is the voice.
    if (!this.#settings.cutIn && now.sent.length) { this.#deaf(now); return }
    const all = new Int16Array(now.rest.length + sound.length)
    all.set(now.rest); all.set(sound, now.rest.length)
    const { fresh } = now
    now.fresh = false
    const sure = await this.#speaker!.hear(sound, fresh)
    if (now.gone.signal.aborted || now.muted || now.fresh) return
    now.rest = all.slice(sure.length * FRAME)
    for (const [i, s] of sure.entries()) this.#frame(now, all.slice(i * FRAME, (i + 1) * FRAME), s)
    this.#look(now)
  }
  /** Forgets what was just heard, and begins anew. */
  #deaf(now: Now): void { now.turn?.drop(); now.turn = null; now.ears.reset(); now.rest = new Int16Array(0); now.fresh = true }

  #frame(now: Now, frame: Int16Array, sure: number): void {
    const { voiced } = now.ears, heard = now.ears.add(frame, sure, this.#settings.patience)
    if (heard?.is === 'begin') { now.turn = new Turn((s, signal) => now.lent.words(s, signal), now.lent.maxSeconds); for (const s of heard.sound) now.turn.add(s); now.goOn?.() } else now.turn?.add(frame)
    if (now.ears.open) now.lastWord = Date.now()
    if (heard?.is === 'pause') now.turn!.over = this.#sounds(now.turn!)
    else if (heard?.is === 'end') { const turn = now.turn!; now.turn = null; this.#said(now, turn, voiced) }
    // A question on the screen is not answered by speaking, whatever is said. So nothing is stopped either.
    if (now.turn && now.ears.voiced >= CUTS && !now.asks.size && this.#talking(now)) this.#cut(now)
  }
  /** How finished it sounds. Without an answer it counts as finished, so nobody ever waits because of a fault. */
  async #sounds(turn: Turn): Promise<number> {
    if (!this.#speaker?.over || !this.#turnFile.paths()) return 1
    let timer: NodeJS.Timeout | undefined
    return Promise.race([this.#speaker.over(turn.last()).catch(() => 1), new Promise<number>((r) => { timer = setTimeout(r, GUESS, 1) })]).finally(() => { clearTimeout(timer) })
  }
  /** The voice speaks, or an answer is on its way. */
  #talking(now: Now): boolean { return !!now.answer || now.sent.length > 0 || now.queue.length > 0 || !!now.saying }

  #said(now: Now, turn: Turn, voiced: number): void {
    if (now.asks.size) { if (voiced >= CUTS) this.#waits(now, turn); else turn.drop(); return }
    if (this.#talking(now)) { turn.drop(); return } // a short sound in between
    this.#write(now, turn)
  }
  /** A card waits, and no spoken word answers it. But whoever wants to end the talk can always do that. The card stays on the screen. */
  #waits(now: Now, turn: Turn): void {
    const still = (): void => { if (!now.gone.signal.aborted && !now.leaving && now.asks.size && !this.#speaking(now)) this.#tellThem(now, STILL) }
    turn.end(join).then((text) => { if (!now.gone.signal.aborted && saysEnd(text)) { now.off = saysOff(text); this.#leave(now) } else still() }, still)
  }
  #write(now: Now, turn: Turn): void {
    const words = turn.end(join), until = Date.now() + this.#limits.half
    words.catch(() => {}) // told below
    now.open++
    now.turns = now.turns.then(async () => {
      const text = await words
      if (now.gone.signal.aborted || now.leaving) return
      if (text) { now.lastWord = Date.now(); this.#o.push('talk.heard', { id: now.id, text }); now.kept = [now.kept, text].filter(Boolean).join(' ') }
      await this.#half(now, until, await turn.over)
      if (now.gone.signal.aborted || now.leaving) return
      // They went on speaking: then it is one message.
      if (!now.turn && now.open === 1) await this.#send(now)
    }).finally(() => { now.open--; this.#look(now) })
    now.turns.catch((e: unknown) => this.#over(now, message(e)))
  }
  /** Somebody stopped in the middle of a sentence. Speaking on, muting and hanging up end the wait. */
  async #half(now: Now, until: number, over: number): Promise<void> {
    // One word alone, such as yes or stop, wants its answer at once, however it sounds.
    const left = until - Date.now(), more = unfinished(now.kept) || (over < SOUNDS_DONE && /\S\s+\S/.test(now.kept))
    if (now.halved || now.turn || now.muted || now.open > 1 || left <= 0 || !more || saysEnd(now.kept)) return
    now.halved = true
    await new Promise<void>((done) => {
      const timer = setTimeout(done, left)
      now.goOn = () => { clearTimeout(timer); done() }
      this.#look(now)
    })
    now.goOn = null
    this.#look(now)
  }
  async #send(now: Now): Promise<void> {
    const text = now.kept
    if (!text || now.leaving) return
    now.kept = ''
    now.halved = false
    if (saysEnd(text)) { now.off = saysOff(text); this.#leave(now); return }
    const others = this.#o.others?.(now.sessionId) ?? [], wish = asksFor(text, others.map((o) => o.name)), next = others.find((o) => o.name === wish)
    if (next) { this.#leave(now, next); return }
    await now.before
    if (now.gone.signal.aborted) return
    // Something else runs here, such as a research or a message that was typed.
    if (this.#o.working(now.sessionId)) { this.#tellThem(now, BUSY); return }
    const answer: Answer = { id: null, aloud: new Aloud(), part: 0, heard: null, done: false, filled: false, tools: null, web: false, begun: Promise.resolve(), finished: Promise.resolve() }
    now.answer = answer
    const begun = this.#o.send(now.sessionId, text, this.#settings.quick)
    answer.begun = begun.catch(() => {})
    answer.finished = begun.then((b) => b.finished).catch(() => {})
    const { messageId } = await begun
    answer.id ??= messageId
  }

  // What happens in the session

  onEvent(e: AppEvent): void {
    const now = this.#now
    if (!now || e.sessionId !== now.sessionId) return
    if (e.type === 'session.deleted') { this.#over(now, 'This chat was deleted.'); return }
    const { answer } = now
    if (!answer) return
    if (e.type === 'answer.started') { answer.id ??= e.messageId; return }
    if (e.type === 'tool.answered' || e.type === 'tool.done') { if (now.asks.delete(e.callId)) { this.#slow(now, answer); this.#look(now) } return }
    if (!('messageId' in e) || e.messageId !== answer.id) return
    if (e.type === 'answer.step') {
      // The steps of a helper have no words of their own.
      if (e.piece) return
      this.#add(now, answer, answer.aloud.finish())
      this.#next(answer)
      answer.web = e.calls.some((c) => /web|search|page/.test(c.tool))
      this.#slow(now, answer)
    } else if (e.type === 'answer.mixed') {
      this.#afresh(now, answer)
    } else if (e.type === 'tool.asked') {
      if (!e.needsYou) return
      now.asks.add(e.callId)
      this.#fast(answer)
      this.#tellThem(now, ASKS)
    } else if (e.type === 'answer.done') {
      const spokenExtra = !answer.aloud.written.trim() ? e.text
        : e.betterOption && !answer.aloud.written.includes(BETTER_OPTION) ? ` ${BETTER_OPTION}` : ''
      this.#add(now, answer, [...(spokenExtra ? answer.aloud.add(spoken(spokenExtra)) : []), ...answer.aloud.finish()])
      this.#other(now, answer)
      this.#close(now, answer)
    } else if (e.type === 'answer.stopped') { this.#hold(now); this.#close(now, answer) } else if (e.type === 'answer.failed') this.#over(now, e.error)
    this.#look(now)
  }
  onDelta(d: { sessionId: string; messageId: string; text?: string; again?: true; held?: string }): void {
    const now = this.#now, answer = now?.answer
    if (!now || !answer || d.sessionId !== now.sessionId || d.messageId !== answer.id) return
    // What is checked or written anew is not said any more. The new answer is said when it is whole.
    if (d.again || d.held) this.#afresh(now, answer)
    if (!d.text) return
    this.#add(now, answer, answer.aloud.add(d.text))
  }
  /** The user agreed to another model in this answer. It is loaded as soon as the answer is written, and not only with the next question. */
  #other(now: Now, answer: Answer): void {
    const model = this.#o.model(now.sessionId)
    if (!model || model.id === now.model) return
    now.model = model.id
    if (!model.here) return
    now.queue.push({ text: LOADS(model.name), end: 0, of: null })
    void this.#pump(now)
    void answer.finished.then(() => (now.gone.signal.aborted ? undefined : this.#o.warm(now.sessionId, now.gone.signal))).catch((e: unknown) => { if (!now.gone.signal.aborted) console.error('talk:', message(e)) })
  }
  /** The words so far are gone. What was not said yet isn't said any more. */
  #afresh(now: Now, answer: Answer): void { now.queue = now.queue.filter((l) => l.of?.answer !== answer); this.#next(answer) }
  #next(answer: Answer): void { answer.aloud.next(); answer.part++; answer.heard = null }
  #close(now: Now, answer: Answer): void { answer.done = true; this.#fast(answer); now.asks.clear(); this.#settled(now) }
  /** The answer is over when all of it was heard. */
  #settled(now: Now): void {
    if (this.#speaking(now) || now.queue.length) return
    if (now.leaving) this.#over(now, this.#endedFor(now))
    else if (now.answer?.done) now.answer = null
  }

  #slow(now: Now, answer: Answer): void {
    if (answer.filled || answer.tools || answer.done || now.asks.size) return
    answer.tools = setTimeout(() => {
      answer.tools = null
      if (now.answer !== answer || answer.done || answer.filled || this.#speaking(now) || now.queue.length || now.asks.size) return
      answer.filled = true
      this.#tellThem(now, answer.web ? LOOKING : WORKING)
    }, this.#limits.tools)
    answer.tools.unref()
  }
  #fast(answer: Answer): void { if (answer.tools) clearTimeout(answer.tools); answer.tools = null }

  // Speaking

  #add(now: Now, answer: Answer, lines: Line[]): void {
    if (!lines.length) return
    this.#fast(answer)
    // The same objects, because what is not read out is counted to them later.
    for (const l of lines) now.queue.push(Object.assign(l, { of: { answer, part: answer.part } }))
    void this.#pump(now)
  }
  /** Something the app says by itself. It comes next. */
  #tellThem(now: Now, text: string): void {
    if (now.queue.some((l) => l.text === text)) return
    now.queue.unshift({ text, end: 0, of: null })
    void this.#pump(now)
  }
  #speaking(now: Now): boolean { return now.sent.length > 0 || !!now.saying }
  async #pump(now: Now): Promise<void> {
    if (now.saying) return
    if (now.prepared && !now.sent.length && !now.gone.signal.aborted) {
      const { line, sound } = now.prepared
      now.prepared = null
      this.#sendPiece(now, line, sound)
    }
    while (!now.gone.signal.aborted && now.queue.length && (now.voiceChanges ? !now.prepared : now.sent.length < AHEAD)) {
      const line = now.queue.shift()!, stop = new AbortController()
      now.saying = stop
      now.making = line
      let sound: Int16Array
      try { sound = await this.#output.say(now.voiceId, line.text, this.#o.speed?.(now.sessionId) ?? this.#settings.speed, stop.signal) } catch (e) {
        if (now.gone.signal.aborted) return
        // Cut off: whoever did it has cleared the way, and maybe there are new lines already.
        if (stop.signal.aborted) { if (now.saying && now.saying !== stop) return; now.saying = null; continue }
        this.#over(now, message(e))
        return
      }
      if (now.gone.signal.aborted) return
      if (now.saying !== stop && now.saying) return
      now.saying = null
      now.making = null
      if (stop.signal.aborted) continue
      // There was nothing in it to say.
      if (!sound.length) { if (line.of && line.of.answer === now.answer && line.of.part === line.of.answer.part && !now.sent.length) line.of.answer.heard = line; continue }
      if (now.voiceChanges && now.sent.length) now.prepared = { line, sound }
      else this.#sendPiece(now, line, sound)
    }
    this.#settled(now)
    this.#look(now)
  }
  #sendPiece(now: Now, line: Speech, sound: Int16Array): void {
    const n = now.n++, from = Math.max(Date.now(), now.sent.at(-1)?.until ?? 0)
    now.sent.push({ n, line, until: from + (sound.length / RATE_OUT) * 1_000 })
    this.#o.push('talk.piece', { id: now.id, n, sound: base64(sound), text: line.text })
    this.#look(now)
  }
  played({ id, n }: { id: string; n: number }): void { this.#heard(this.#own(id), n) }
  #heard(now: Now, n: number): void {
    // Only what was handed out and still counts.
    if (!now.sent.some((s) => s.n === n)) return
    for (const { line } of now.sent.filter((s) => s.n <= n)) { const { of } = line; if (of && of.answer === now.answer && of.part === of.answer.part) of.answer.heard = line }
    now.sent = now.sent.filter((s) => s.n > n)
    now.lastWord = Date.now()
    void this.#pump(now)
  }
  /** Nothing more is said, now. */
  #hold(now: Now): void {
    if (now.sent.length) this.#o.push('talk.quiet', { id: now.id, upTo: now.n - 1 })
    now.queue = []
    now.sent = []
    now.saying?.abort(new Error('Stopped.'))
    now.saying = null
    now.making = null
    now.prepared = null
  }
  /** The person cut in: the voice stops, the answer too, and the model remembers only what was heard. */
  #cut(now: Now): void {
    this.#hold(now)
    const { answer } = now
    now.answer = null
    now.asks.clear()
    if (!answer) return
    this.#fast(answer)
    const text = answer.aloud.written, told = text.slice(0, answer.heard?.end ?? 0).trimEnd()
    const last = now.before
    now.before = (async () => {
      await last
      await answer.begun
      if (!answer.done) this.#o.stop(now.sessionId)
      await answer.finished
      if (answer.id && told.length < text.trimEnd().length) this.#o.heard(now.sessionId, answer.id, told)
    })()
    now.before.catch((e: unknown) => this.#over(now, message(e)))
  }
  hush({ id }: { id: string }): void { const now = this.#own(id); now.lastWord = Date.now(); this.#cut(now); this.#look(now) }
  mute({ id, muted }: { id: string; muted: boolean }): void {
    const now = this.#own(id)
    if (now.muted === muted) return
    now.muted = muted
    now.goOn?.()
    now.lastSound = now.lastWord = Date.now()
    // What was said to its end still counts. Half a sentence doesn't.
    const turn = now.ears.pausing && !this.#talking(now) && !now.asks.size ? now.turn : null
    if (turn) now.turn = null
    this.#deaf(now)
    if (turn) this.#write(now, turn)
    else if (now.kept && !now.open) { now.open++; now.turns = now.turns.then(() => this.#send(now)).finally(() => { now.open--; this.#look(now) }); now.turns.catch((e: unknown) => this.#over(now, message(e))) }
    this.#look(now)
  }

  // The end

  /** The model ends it, because the user asked for that in other words. False when no talk is going on in this session. */
  leave(sessionId: string): boolean { const now = this.#now; if (now?.sessionId !== sessionId) return false; this.#leave(now); return true }
  in(sessionId: string): boolean { return this.#now?.sessionId === sessionId }
  /** What the window says at the end. Whoever wanted the microphone off gets that, also from what waits for the name. */
  #endedFor(now: Now): string {
    if (now.next) return `${ENDED} The next one is with ${now.next.name}.`
    if (!this.#settings.byName) return ENDED
    if (!now.off) return WAITS(this.#settings.phrase ?? PHRASE)
    this.set({ byName: false })
    return OFF
  }
  /** One word of goodbye, then the microphone goes off. An answer that is being written goes on in the chat, unheard. */
  #leave(now: Now, next: Now['next'] = null): void {
    if (now.leaving || this.#now !== now) return
    now.leaving = true
    now.next = next
    now.goOn?.()
    if (now.answer) this.#fast(now.answer)
    now.answer = null
    now.kept = ''
    now.asks.clear()
    this.#deaf(now)
    this.#hold(now)
    this.#tellThem(now, next ? `${GOODBYE} Next is ${next.name}.` : GOODBYE)
    // Also when the voice or the window doesn't get to it.
    setTimeout(() => this.#over(now, this.#endedFor(now)), this.#limits.leave).unref()
  }
  /** The person hangs up. The answer goes on in the chat, where it can be read. */
  end({ id }: { id: string }): void { if (this.#now?.id === id) this.#end(this.#now) }
  #over(now: Now, why: string): void { if (this.#now !== now) return; this.#end(now); this.#o.push('talk.over', { id: now.id, why, ...(now.leaving && now.next ? { botId: now.next.id } : {}) }) }
  #end(now: Now): void {
    if (this.#now !== now) return
    this.#now = null
    if (this.#tick) clearInterval(this.#tick)
    this.#tick = null
    now.gone.abort(new Error('This talk is over.'))
    now.goOn?.()
    now.turn?.drop()
    now.saying?.abort(new Error('Stopped.'))
    if (now.answer) this.#fast(now.answer)
    now.queue = []
    now.sent = []
    now.prepared = null
    now.lent.end()
    this.#restSoon()
    this.#tell()
  }
  #watch(now: Now): void {
    const at = Date.now()
    // A window that forgot to say that it played something. Otherwise nobody would be heard any more.
    const late = now.sent.findLast((s) => s.until + 5_000 < at)
    if (late) this.#heard(now, late.n)
    if (!now.ready || now.open || (this.#talking(now) && !now.asks.size)) now.lastWord = at
    if (!now.muted && at - now.lastSound > this.#limits.lost) this.#over(now, 'No more sound came from the microphone, so the talk ended.')
    else if (at - now.lastWord > this.#limits.quiet) this.#over(now, 'Nobody said anything for a while, so the talk ended.')
  }

  #state(now: Now): TalkState {
    if (!now.ready) return 'waking'
    // The moment until the next piece is ready belongs to speaking, as when somebody breathes in.
    if (now.sent.length || (now.saying && now.answer?.heard)) return 'speaking'
    if (now.turn) return 'hearing'
    // It waits for the rest of a sentence.
    if (now.goOn && !now.saying && !now.queue.length) return 'listening'
    if (now.answer || now.open || now.saying || now.queue.length) return 'thinking'
    return now.muted ? 'muted' : 'listening'
  }
  /** Tells everybody when the state is another one. */
  #look(now: Now): void {
    if (this.#now !== now) return
    const state = this.#state(now)
    if (state === now.told) return
    now.told = state
    this.#tell()
  }
  async close(): Promise<void> {
    if (this.#now) this.#end(this.#now)
    await Promise.all([this.#parts.close(), this.voices.close(), this.#turnFile.close(), this.#nameFiles.close(), this.wake.stop(), this.#stopSpeaker()])
  }
}

const within = (v: unknown, least: number, most: number, usual: number): number => (typeof v === 'number' && v >= least && v <= most ? v : usual)
const base64 = (s: Int16Array): string => Buffer.from(s.buffer, s.byteOffset, s.byteLength).toString('base64')
