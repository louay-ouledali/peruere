import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { catalog } from '../src/store/catalog.ts'
import { Library } from '../src/store/library.ts'
import { dataFolder } from '../src/util/paths.ts'
import { join, Voice } from '../src/voice/index.ts'
import { Pieces, RATE, silent } from '../src/voice/sound.ts'
import { Speech } from '../src/voice/speech.ts'

/** Read ordinary RIFF WAV files, averaging channels before converting to the model's sample rate. */
function wavSamples(file: Buffer): Int16Array {
  if (file.length < 12 || file.toString('ascii', 0, 4) !== 'RIFF' || file.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Expected a RIFF WAV file.')
  }
  let format: Buffer | undefined, audio: Buffer | undefined
  for (let at = 12; at + 8 <= file.length;) {
    const tag = file.toString('ascii', at, at + 4)
    const length = file.readUInt32LE(at + 4)
    at += 8
    if (at + length > file.length) throw new Error('The WAV file is incomplete.')
    if (tag === 'fmt ') format = file.subarray(at, at + length)
    if (tag === 'data') audio = file.subarray(at, at + length)
    at += length + (length % 2)
  }
  if (!format || format.length < 16 || !audio?.length) throw new Error('The WAV file has no audio or format.')
  const type = format.readUInt16LE(0)
  const encoding = type === 65534 && format.length >= 40 ? format.readUInt16LE(24) : type
  const channels = format.readUInt16LE(2), rate = format.readUInt32LE(4), stride = format.readUInt16LE(12)
  const bits = format.readUInt16LE(14), width = bits / 8
  if (!channels || rate < 1000 || rate > 384_000 || stride !== channels * width || audio.length % stride ||
    !(encoding === 1 && [8, 16, 24, 32].includes(bits) || encoding === 3 && [32, 64].includes(bits))) {
    throw new Error('Expected PCM or floating-point WAV audio.')
  }
  const mono = new Float32Array(audio.length / stride)
  for (let frame = 0; frame < mono.length; frame++) {
    let sum = 0
    for (let ch = 0; ch < channels; ch++) {
      const at = frame * stride + ch * width
      const value = encoding === 3 ? (width === 4 ? audio.readFloatLE(at) : audio.readDoubleLE(at))
        : width === 1 ? (audio[at]! - 128) / 128 : audio.readIntLE(at, width) / 2 ** (bits - 1)
      sum += Number.isFinite(value) ? value : 0
    }
    mono[frame] = sum / channels
  }
  const pcm = (x: number): number => Math.round(Math.max(-1, Math.min(1, x)) * 32767)
  if (rate === RATE) return Int16Array.from(mono, pcm)
  const ratio = rate / RATE, cutoff = 0.45 * Math.min(1, 1 / ratio)
  const half = Math.max(32, Math.ceil(24 * ratio))
  const kernels = Array.from({ length: 65 }, (_, phase) => {
    const coefficients = Float64Array.from({ length: 2 * half + 1 }, (_, i) => {
      const distance = i - half - phase / 64
      const angle = 2 * Math.PI * cutoff * distance
      return 2 * cutoff * (angle ? Math.sin(angle) / angle : 1) * (0.5 + 0.5 * Math.cos(Math.PI * (i - half) / half))
    })
    const sum = coefficients.reduce((a, b) => a + b, 0)
    return coefficients.map((coefficient) => coefficient / sum)
  })
  return Int16Array.from({ length: Math.floor(mono.length / ratio) }, (_, i) => {
    const source = i * ratio, base = Math.floor(source)
    const kernel = kernels[Math.round((source - base) * 64)]!
    let value = 0
    for (let k = 0; k < kernel.length; k++) value += kernel[k]! * (mono[base + k - half] ?? 0)
    return pcm(value)
  })
}

const words = (text: string): string[] => text.normalize('NFKC').toLowerCase().replaceAll('\u2019', "'").match(/[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*/gu) ?? []

/** Word substitutions, insertions and deletions, with one rolling row. */
function edits(reference: string[], heard: string[]): number {
  const row = Int32Array.from({ length: heard.length + 1 }, (_, i) => i)
  for (const [i, word] of reference.entries()) {
    let diagonal = row[0]!
    row[0] = i + 1
    for (let j = 1; j < row.length; j++) {
      const above = row[j]!
      row[j] = Math.min(row[j - 1]! + 1, above + 1, diagonal + Number(word !== heard[j - 1]))
      diagonal = above
    }
  }
  return row[heard.length]!
}

async function main(): Promise<void> {
  const [folder, ...extra] = process.argv.slice(2)
  if (!folder || (extra.length && (extra.length !== 3 || extra[0] !== '--compare'))) {
    throw new Error('Usage: node packages/core/dev/hearing.ts <folder of WAV and TXT pairs> [--compare decoder.gguf mmproj.gguf]')
  }
  const entries = await readdir(folder, { withFileTypes: true })
  const names = new Map(entries.filter((entry) => entry.isFile()).map(({ name }) => [name.toLowerCase(), name]))
  const corpus = await Promise.all([...names.values()].filter((name) => /\.wav$/i.test(name)).sort().map(async (name) => {
    const reference = names.get(name.slice(0, -4).toLowerCase() + '.txt')
    if (!reference) throw new Error(`Missing reference text for ${name}.`)
    return { name, reference: words(await readFile(path.join(folder, reference), 'utf8')) }
  }))
  const totalWords = corpus.reduce((sum, clip) => sum + clip.reference.length, 0)
  if (!totalWords) throw new Error('The corpus needs WAV and TXT pairs with reference words.')

  const data = dataFolder()
  const library = new Library(path.join(data, 'store', 'library.json'), catalog)
  const engines = library.engines().filter((engine) => engine.engine !== 'ik_llama.cpp')
  const voice = new Voice({
    folder: path.join(data, 'voice'),
    engines: () => engines,
    modelsFolder: () => { throw new Error('The hearing check only uses local files.') },
    getEngine: async () => { throw new Error('Install a speech engine before running the hearing check.') },
    write: () => { throw new Error('The hearing check only transcribes audio.') },
  })
  const plans = voice.installedPlans()
  if (extra.length) {
    const engine = engines.find((entry) => entry.backend === 'cpu') ?? engines[0]
    if (!engine) throw new Error('No speech engine is installed.')
    const files: [string, string] = [path.resolve(extra[1]!), path.resolve(extra[2]!)]
    const infos = await Promise.all(files.map((file) => stat(file)))
    if (infos.some((info) => !info.isFile() || !info.size)) throw new Error('The comparison needs a decoder and an audio encoder file.')
    plans.push({ id: path.basename(files[0]), plan: { engine, files, bytes: infos[0]!.size + infos[1]!.size, where: 'processor' } })
  }
  if (!plans.length) throw new Error('No installed speech model was found.')

  console.log(`${corpus.length} WAV files, ${totalWords} reference words, English, CPU`)
  for (const { id, plan } of plans) {
    const speech = new Speech(undefined, 60 * 60_000)
    try {
      const start = performance.now()
      await speech.start(plan)
      const load = (performance.now() - start) / 1_000
      let errors = 0, seconds = 0, audioSeconds = 0
      for (const clip of corpus) {
        const sound = wavSamples(await readFile(path.join(folder, clip.name)))
        const pieces = new Pieces(25, plan.maxSeconds)
        const chunks = [...pieces.add(sound), pieces.rest()]
        const out: string[] = []
        const start = performance.now()
        for (const chunk of chunks) {
          if (!silent(chunk)) out.push(await speech.words(chunk, 'en', '', AbortSignal.timeout(300_000)))
        }
        seconds += (performance.now() - start) / 1_000
        audioSeconds += sound.length / RATE
        errors += edits(clip.reference, words(join(out)))
      }
      console.log(`${id}\tWER ${(100 * errors / totalWords).toFixed(2)}% (${errors}/${totalWords})\t${seconds.toFixed(2)} s inference / ${audioSeconds.toFixed(2)} s audio\t${load.toFixed(2)} s load`)
    } catch (error) {
      console.error(`${id}: ${error instanceof Error ? error.message : String(error)}`)
      process.exitCode = 1
    } finally { await speech.stop() }
  }
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
