import { statSync } from 'node:fs'
import { rm, rmdir } from 'node:fs/promises'
import path from 'node:path'
import { HEART_VOICE, TALK_RATE, type Download, type VoiceModel, type VoicePack, type VoicePackFile } from '@app/shared'
import { Downloads, officialHost, type DownloadFile, type DownloadOptions } from '../store/downloads.ts'
import { readState, writeState } from '../store/files.ts'
import { bundledFiles, type BundledPart } from '../store/bundled.ts'
import type { SpeakerFiles } from './speaker.ts'

/** The six files the voice needs, in the order of `SpeakerFiles`: the model, the voice, its letters, how words sound (checked, then larger), and what notices speech. */
export type PartFiles = [model: DownloadFile, voice: DownloadFile, letters: DownloadFile, gold: DownloadFile, silver: DownloadFile, ears: DownloadFile]

export const KOKORO_REPO = 'onnx-community/Kokoro-82M-v1.0-ONNX'
export const MISAKI_REV = 'fba1236595f2d2bf21d414ba6e57d25256afada3'
const KOKORO = `https://huggingface.co/${KOKORO_REPO}/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231`
export const MISAKI = `https://raw.githubusercontent.com/hexgrad/misaki/${MISAKI_REV}/misaki/data`
const SILERO = 'https://raw.githubusercontent.com/snakers4/silero-vad/446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4/src/silero_vad/data'
const file = (at: string, name: string, bytes: number, sha256: string): DownloadFile => ({ name: name.split('/').at(-1)!, url: `${at}/${name}`, bytes, sha256 })
/** Each address names one fixed version, and each file is checked by its sum. Written down on 2026-12-26. */
export const PARTS: PartFiles = [
  file(KOKORO, 'onnx/model_fp16.onnx', 163234740, 'ba4527a874b42b21e35f468c10d326fdff3c7fc8cac1f85e9eb6c0dfc35c334a'),
  file(KOKORO, 'voices/af_heart.bin', 522240, 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'),
  file(KOKORO, 'tokenizer.json', 3497, '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34'),
  file(MISAKI, 'us_gold.json', 3000469, 'dc414872a49a28ae6c141463d502fd945f3b2fde040484fdc47d00cc4612686f'),
  file(MISAKI, 'us_silver.json', 3099517, 'de8f67be911bb6c659187b4a65fd966b6a30e56350e0f790d763210b053ac475'),
  file(SILERO, 'silero_vad_16k_op15.onnx', 1250932, '59892301a48e373121ff29ef512598b4e5ff7ebba1a461e05d490fb3c21b354b'),
]
/** Anybody can put a file on raw.githubusercontent.com. So only the addresses in the list above are open there, letter by letter. */
const EXACT = new Set(PARTS.map((f) => f.url))
const BRITISH = new Set(['gb_gold.json', 'gb_silver.json'].map((name) => `${MISAKI}/${name}`))
export const partAllowed = (url: URL): boolean => officialHost(url) || EXACT.has(url.href) || BRITISH.has(url.href)

/** One thing to download, with what the user reads about it. */
export interface Pack extends Pick<VoiceModel, 'id' | 'name' | 'summary' | 'license' | 'source'> { label: string; /** Before the names of its lists in the app's folder. */ lists: string; files: DownloadFile[] }
export const APACHE = { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' }
export const KOKORO_ENGINE = { id: 'onnxruntime', license: { name: 'MIT', url: 'https://github.com/microsoft/onnxruntime/blob/main/LICENSE' } }
const kokoroFiles = (['model', 'style', 'tokenizer', 'dictionary-gold', 'dictionary-silver'] as const).map((role, i): VoicePackFile => {
  const { sha256, ...file } = PARTS[i]!
  return { ...file, role, sum: { kind: 'sha256', value: sha256 } }
})
export const HEART_PACK: VoicePack = {
  id: HEART_VOICE, name: 'Heart', frontend: 'kokoro', language: 'en', accent: 'American English', gender: 'woman',
  sampleRate: TALK_RATE.out, license: APACHE, source: `https://huggingface.co/${KOKORO_REPO}`, engine: KOKORO_ENGINE, files: kokoroFiles,
}
const VOICE: Omit<Pack, 'files'> = {
  id: 'kokoro-82m', label: 'Voice for live talk', lists: '', name: 'Heart', summary: 'A warm English voice, Kokoro 82M. It speaks on the processor and leaves the card to your model.', license: { ...APACHE, name: 'Apache 2.0, one part MIT' },
  source: 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX',
}
/** Hears from the voice whether somebody is finished. Written down on 2026-12-28. */
export const TURN: Pack = {
  id: 'smart-turn-3', label: 'Hearing when you are finished', lists: 'turn-', name: 'Hears when you are finished', summary: 'It listens to how you say something, so a pause for thinking is no longer taken for the end.', license: { name: 'BSD 2-clause', url: 'https://github.com/pipecat-ai/smart-turn/blob/main/LICENSE' }, source: 'https://huggingface.co/pipecat-ai/smart-turn-v3',
  files: [file('https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/f766f81d3cfdf7737ac64aad813d91bbfd56bf93', 'smart-turn-v3.2-cpu.onnx', 8679182, '2bb026316b14a660486a75b1733cd3fbab8c2fd0314dc9af7be49f8cca967e4f')],
}
const KWS = 'https://huggingface.co/openEuler/sherpa-kws/resolve/b73da3087e40072f6251351acd5f54a8c563bd11/assets'
/** Notices a phrase. The same files as in the archive of its makers (k2-fsa/sherpa-onnx, kws-models), here one by one. Written down on 2026-12-28. */
export const NAME: Pack = {
  id: 'name-zipformer-3m', label: 'Hearing its name', lists: 'name-', name: 'Hears its name', summary: 'It knows one phrase and nothing else. What it hears stays in the memory for less than a second.', license: APACHE, source: 'https://huggingface.co/openEuler/sherpa-kws',
  files: [
    file(KWS, 'onnx/encoder.onnx', 11976272, '540ff509ed89bd22afe04bf7049a54bb1c95c6d8a18742ea9691910cdb5f859e'), file(KWS, 'onnx/decoder.onnx', 759829, '63a22dd60f40fff082ac3e09afa507f6787da36df76ded2fbe145fa233e22c21'),
    file(KWS, 'onnx/joiner.onnx', 338154, '76f7a24ed0c08633af14b2ee377f747af880d3b65eeba2cd3f31f3380fb73e8d'), file(KWS, 'tokens.txt', 1928, '2d3f32311f9b692b964da3c90e830258d3e78e013cb0c992dbfb15cd5a1a71b0'),
    file(KWS, 'en.phone', 3330061, 'f7000ec3a90544c0c7c16090d8951779c2b322e14dad5006290f498567d439ea'),
  ],
}
export interface PartsOptions {
  bundled?: BundledPart[]
  /** The app's folder for the lists of this module. */
  folder: string
  modelsFolder: () => string
  onChange: () => void
  /** What the tests replace. */
  files?: PartFiles
  /** Something else than the voice. */
  pack?: Pack
  downloads?: Partial<Pick<DownloadOptions, 'allowed' | 'freeSpace' | 'stallMs' | 'retryMs'>>
}

/** The voice, or something small that comes on top, as one download. */
export class Parts {
  #o: PartsOptions
  #file: string
  #pack: Pack
  #files: DownloadFile[]
  #kept: { folder: string; /** Files the app downloaded itself. Only these may be deleted. */ own: string[] } | null
  #downloads: Downloads

  constructor(options: PartsOptions) {
    this.#o = options
    this.#pack = options.pack ?? { ...VOICE, files: options.files ?? PARTS }
    this.#files = this.#pack.files
    this.#file = path.join(options.folder, `${this.#pack.lists}parts.json`)
    const kept = readState(this.#file) as { folder?: unknown; own?: unknown } | null
    this.#kept = typeof kept?.folder === 'string' ? { folder: kept.folder, own: Array.isArray(kept.own) ? kept.own.filter((n) => typeof n === 'string') : [] } : null
    this.#downloads = new Downloads({
      allowed: partAllowed, ...options.downloads, stateFile: path.join(options.folder, `${this.#pack.lists}downloads.json`), isDone: () => this.paths() !== null,
      finish: async (_, folder, written) => { this.#kept = { folder, own: written }; writeState(this.#file, this.#kept) },
      onChange: () => options.onChange(),
    })
  }

  /** The folder with all files, or null when one is missing. */
  #there(): string | null {
    const folder = this.#kept?.folder
    return folder && this.#files.every((f) => statSync(path.join(folder, f.name), { throwIfNoEntry: false })?.size === f.bytes) ? folder : null
  }
  /** Where the files are, in the order of the pack, or null when one isn't there. */
  #bundled(): string[] | null {
    return bundledFiles(this.#o.bundled?.find((part) => part.id === this.#pack.id && (part.kind === 'voice' || part.kind === 'hearing')), this.#files)
  }
  paths(): string[] | null { const folder = this.#there(); return this.#bundled() ?? (folder === null ? null : this.#files.map((f) => path.join(folder, f.name))) }
  /** The same for the voice. */
  files(): SpeakerFiles | null {
    const at = this.paths()
    if (!at) return null
    const [model, voice, letters, gold, silver, ears] = at as [string, string, string, string, string, string]
    return { model, voice, letters, words: [gold, silver], ears }
  }
  job(): Download | undefined { return this.#downloads.list().find((d) => d.id === this.#pack.id) }
  status(): VoiceModel {
    const { id, name, summary, license, source } = this.#pack, bundled = this.#bundled(), ready = !!bundled || this.#there() !== null, job = this.job()
    const state = ready ? 'ready' : !job || job.state === 'done' || job.state === 'cancelled' ? 'missing' : job.state
    return {
      id, name, summary, license, source, bytes: this.#files.reduce((n, f) => n + f.bytes, 0), state, arrived: ready ? 0 : job?.bytes ?? 0, ...(bundled ? { bundled: true } : {}), ...(state === 'failed' && job?.error ? { error: job.error } : {}),
    }
  }
  async download(): Promise<void> {
    const { id, label } = this.#pack
    if (this.paths()) throw new Error('This is already on this computer.')
    await this.#downloads.start({ id, label, kind: 'model', files: this.#files }, path.join(this.#o.modelsFolder(), id))
  }
  pause(): void { this.#downloads.pause(this.#pack.id) }
  /** Stops the download, or deletes the files the app downloaded. Whoever uses them has to let go first. */
  async remove(): Promise<void> {
    if (this.#bundled()) throw new Error('This part comes with Peruere.')
    const folder = this.#there(), { id } = this.#pack
    if (!folder) { if (this.#downloads.list().some((d) => d.id === id)) this.#downloads.cancel(id); this.#o.onChange(); return }
    // The sizes were just compared, so these are still the files that were downloaded.
    for (const f of this.#files) if (this.#kept!.own.includes(f.name)) await rm(path.join(folder, f.name), { force: true }).catch((e: unknown) => { throw new Error('The files could not be deleted. Close programs that use them, then try again.', { cause: e }) })
    await rmdir(folder).catch(() => {}) // only works when it is empty
    this.#kept = null
    writeState(this.#file, null)
    this.#o.onChange()
  }
  close(): Promise<void> { return this.#downloads.close() }
}
